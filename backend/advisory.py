"""Generate field checks from a server-sampled Sentinel-2 pair."""

import json
import math
import os
import re
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from fastapi import HTTPException
from groq import Groq, RateLimitError, APITimeoutError, BadRequestError
from pydantic import BaseModel, ConfigDict

from pipeline.science import NAMES

load_dotenv(Path(__file__).resolve().parents[1] / ".env", interpolate=False)
Language = Literal["en", "mr"]
STRESS = (
    "Healthy",
    "Early / Moderate Stress",
    "Early / Moderate Stress",
    "Severe Stress",
)
MASK_MR = (
    "माहिती नाही",
    "अतिप्रकाश",
    "अंधार",
    "सावली",
    "वनस्पती",
    "उघडी जमीन किंवा बांधकाम",
    "पाणी",
    "अस्पष्ट भाग",
    "ढग",
    "दाट ढग",
    "पातळ ढग",
    "बर्फ",
)

SYSTEM = """You help farmers check one satellite pixel. Use only the supplied observations.
First check is_valid_farmland. If false, explain the rejection_reason as obscured or
unverified crop land, ask for a clear crop pixel, and give NO crop, irrigation or fertilizer advice.
Otherwise write three short plain-text paragraphs, 120 to 160 words total.
summary: Field Status Summary. In one or two sentences describe the stress class at
the second observation and change since the first. This is a screening flag for one
spot, never a diagnosis of the field or a live measurement.
signals: What the Satellite Signals Mean. Compare moisture with leaf greenness
and growth. Each delta is t2 minus t1. Falling NDMI with rising MSI can mean
less water in leaves. They are related signals, not independent proof of dry soil.
NDRE reflects leaf greenness, not a nitrogen test. NDVI, EVI and SAVI indicate
green cover, thick canopy vigor and growth adjusted for soil background.
Explain only supported trends in everyday farming words. Mention uncertainty,
including crop stage or recent harvest where relevant. Do not invent weather,
crop type, cause or deficiency. Never name or guess a pest, disease, fungus,
chemical or brand. No input prescriptions, doses or watering schedules.
next_step: Recommended Next Step for the Farmer. Give a practical check before
any action, such as comparing soil near roots and leaf undersides with a nearby
healthy patch, or checking nitrogen status with a local adviser. Match it to the signals.
Return JSON only. Speak directly to the farmer as "you". Do not say pixel, indices,
canopy, chlorophyll, ratios, or other technical words. Use phrases like "leaves
look less green", "less ground is covered by plants", "the leaves may hold less
water". Never repeat the input keys, even in parentheses. No headings, markdown,
abbreviations, index names, dates, numbers or math. Begin the summary with the
equivalent of "In the later image, this spot..." in the requested language. Use
past tense. Never say "now" or extend the finding to the whole field. Do not
infer nutrient shortage from colour alone. Compare only the two observations
of the same spot. No claims about surrounding areas or individual shoots or
leaves. Comparisons with other spots are field checks only. Keep the summary
to two sentences at most. No measures of heat, temperature, rainfall, plant
height or yield are available. Check every sentence before replying."""

MARATHI_GUIDANCE = """
सोपी, नैसर्गिक मराठी वापरा. पहिल्या वाक्यात ‘नंतरच्या छायाचित्रात या ठिकाणी’
असा उल्लेख करा. पिकाचा हिरवेपणा, जमिनीवर पिकाचे आच्छादन आणि पानांतील ओलावा
यांतील बदल समजावून सांगा. तापमान, उष्णता, हवामान, झाडांची उंची किंवा उत्पन्न यांचा
उल्लेख करू नका. मातीतील ओलावा प्रत्यक्ष तपासावा लागतो. कारण निश्चित सांगू नका.
शेतात काय तपासावे हे शेवटी थोडक्यात सांगा. एकूण सुमारे १३० शब्द वापरा."""


class AdviceText(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    summary: str
    signals: str
    next_step: str


def rejection(sample, language):
    """Both dates must support crop screening, even when a vegetation proxy exists."""
    mr = language == "mr"
    for i, d in enumerate(sample["dates"], 1):
        if d["scl"] != 4:
            if mr:
                code = d["scl"]
                label = MASK_MR[code] if 0 <= code < len(MASK_MR) else "अस्पष्ट भाग"
                return f"प्रतिमा {i} मध्ये {label} अशी नोंद आहे."
            return f"Observation {i} is classified as {d['mask'].lower()}."
    if sample["crop"] is None:
        return (
            "शेतजमिनीचा नकाशा उपलब्ध नाही."
            if mr
            else "No cropland map is available here."
        )
    if not sample["crop"]:
        return (
            "हा भाग नकाशातील शेतजमिनीबाहेर आहे."
            if mr
            else "This spot is outside mapped cropland."
        )
    readings = [d["indices"] for d in sample["dates"]] + [sample["delta"]]
    if (
        sample["level"] not in range(len(STRESS))
        or not all(d["valid"] for d in sample["dates"])
        or not all(
            row.get(k) is not None and math.isfinite(row[k])
            for row in readings
            for k in NAMES
        )
    ):
        return (
            "दोन्ही तारखांची स्पष्ट आणि तुलनायोग्य माहिती उपलब्ध नाही."
            if mr
            else "The two images do not provide a reliable crop comparison."
        )
    return None


def observations(meta, sample, language):
    first, last = sample["dates"]
    reason = rejection(sample, language)
    return dict(
        lat=sample["lat"],
        lon=sample["lon"],
        region=meta["name"],
        t1_date=meta["dates"][0]["time"][:10],
        t2_date=meta["dates"][1]["time"][:10],
        scl_class={"t1": first["scl"], "t2": last["scl"]},
        is_valid_farmland=reason is None,
        rejection_reason=reason,
        stress_class="Suppressed Confounder" if reason else STRESS[sample["level"]],
        indices={
            k: {
                "t1": first["indices"][k],
                "t2": last["indices"][k],
                "delta": sample["delta"][k],
            }
            for k in NAMES
        },
    )


def suppressed(reason, language):
    if language == "mr":
        return AdviceText(
            summary=f"येथे पिकाची खात्री करता येत नाही. {reason}",
            signals="या जागेवरून पिकाच्या स्थितीचा विश्वासार्ह अंदाज घेता येत नाही.",
            next_step="दोन्ही प्रतिमांमध्ये पीक स्पष्ट दिसते अशी शेताच्या आतील जागा निवडा.",
        )
    return AdviceText(
        summary=f"Crop cover cannot be confirmed here. {reason}",
        signals="This spot cannot reliably show how a crop has changed.",
        next_step="Select a spot inside a mapped field where the crop is clearly visible on both dates.",
    )


def parse_reply(response, language):
    if not response.choices or response.choices[0].finish_reason != "stop":
        raise ValueError("Incomplete reply")
    result = AdviceText.model_validate_json(
        response.choices[0].message.content or "", strict=True
    )
    parts = list(result.model_dump().values())
    prose = " ".join(parts)
    if (
        not all(parts)
        or not 85 <= len(prose.split()) <= 190
        or re.search(r"\b(NDVI|NDRE|EVI|SAVI|NDMI|MSI)\b|\d|https?://", prose, re.I)
        or re.search(
            r"\b(pesticides?|fungicides?|herbicides?|insecticides?|spray|urea|blight|aphids?)\b|कीटकनाशक|बुरशीनाशक|फवारणी|युरिया",
            prose,
            re.I,
        )
        or re.search(
            r"\b(heat|temperature|thermal|rainfall)\b|उष्म|उष्ण|तापमान|पर्जन्य",
            prose,
            re.I,
        )
        or (
            language == "mr"
            and not all(re.search(r"[\u0900-\u097f]", p) for p in parts)
        )
    ):
        raise ValueError("Unusable advisory")
    return result


def generate(facts, language):
    key = (os.getenv("GROQ_API_KEY") or "").strip()
    if not key:
        raise HTTPException(503, "Groq is not configured on this server.")
    output_language = "Marathi in Devanagari script" if language == "mr" else "English"
    messages = [
        {
            "role": "system",
            "content": SYSTEM
            + "\nWrite all values in "
            + output_language
            + '. Use exactly three JSON string fields named "summary", "signals" and "next_step".'
            + (MARATHI_GUIDANCE if language == "mr" else ""),
        },
        {
            "role": "user",
            "content": json.dumps(facts, allow_nan=False, ensure_ascii=False),
        },
    ]
    try:
        with Groq(
            api_key=key, base_url="https://api.groq.com", timeout=18, max_retries=0
        ) as client:
            complete = client.chat.completions.create
            try:
                response = complete(
                    model="openai/gpt-oss-120b",
                    messages=messages,
                    reasoning_effort="medium",
                    max_completion_tokens=3072,
                    response_format={
                        "type": "json_schema",
                        "json_schema": {
                            "name": "farmer_advice",
                            "strict": True,
                            "schema": AdviceText.model_json_schema(),
                        },
                    },
                )
                return parse_reply(response, language)
            except BadRequestError as error:
                detail = str(error.body)
                if (
                    "json_validate_failed" not in detail
                    and "Failed to validate JSON" not in detail
                ):
                    raise
            except ValueError:
                pass
            # Retry malformed text once using the same observations. Never retry a quota error.
            response = complete(
                model="llama-3.3-70b-versatile",
                messages=messages,
                max_completion_tokens=1536,
                temperature=0.2,
                response_format={"type": "json_object"},
            )
            return parse_reply(response, language)
    except RateLimitError:
        raise HTTPException(
            429, "Groq request limit reached. Try again later."
        ) from None
    except APITimeoutError:
        raise HTTPException(504, "Groq timed out. Try again later.") from None
    except Exception:
        # SDK errors can include request or provider diagnostics. Never forward them.
        raise HTTPException(
            502, "No usable advisory was returned. Try again later."
        ) from None


def advise(meta, sample, language):
    facts = observations(meta, sample, language)
    reason = facts["rejection_reason"]
    # Fail closed before reading credentials or contacting the model.
    message = suppressed(reason, language) if reason else generate(facts, language)
    return dict(
        source="local" if reason else "groq",
        language=language,
        **facts,
        **message.model_dump(),
    )
