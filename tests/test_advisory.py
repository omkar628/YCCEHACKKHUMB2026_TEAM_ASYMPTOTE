"""Exercise the real indexed pixels without calling an external service."""

import json
from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx
import pytest
from fastapi.testclient import TestClient
from groq import RateLimitError

from backend import advisory
from backend.main import app, REGIONS
from pipeline.science import NAMES

client = TestClient(app)
url = "/api/spectral/farmer-advice"
farm = dict(lat=21.0159, lon=78.9903, region="nagpur_same_orbit")
bare = dict(lat=21.1, lon=79, region=farm["region"])
indexed = pytest.mark.skipif(
    farm["region"] not in REGIONS, reason="Nagpur pair not indexed"
)


@pytest.fixture(autouse=True)
def provider(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test-only")
    sdk = MagicMock()
    monkeypatch.setattr(advisory, "Groq", sdk)
    return sdk.return_value.__enter__.return_value.chat.completions.create


def reply(
    summary="The later image showed less green cover at this spot than the earlier one.",
):
    result = dict(
        summary=summary,
        signals="The plants looked less green and the leaves may have held less water. This can happen as crops mature or after part of a field is harvested. The images alone cannot tell how much water is in the soil or whether the crop needs extra nutrients.",
        next_step="Compare soil moisture near the roots and leaf colour with a healthy patch nearby. Look under the leaves for damage and check whether the plants are near harvest. Ask a local adviser to check the plants before deciding on any inputs.",
    )
    return SimpleNamespace(
        choices=[
            SimpleNamespace(
                finish_reason="stop",
                message=SimpleNamespace(content=json.dumps(result)),
            )
        ]
    )


@indexed
def test_payload_matches_real_pixel(provider):
    p = client.get("/api/spectral/pixel", params=farm).json()
    provider.assert_not_called()
    provider.return_value = reply()
    response = client.post(url, json=farm)
    assert response.status_code == 200
    provider.assert_called_once()
    system, user = provider.call_args.kwargs["messages"]
    assert "is_valid_farmland" in system["content"]
    meta = REGIONS[farm["region"]]
    assert json.loads(user["content"]) == dict(
        lat=p["lat"],
        lon=p["lon"],
        region=meta["name"],
        t1_date=meta["dates"][0]["time"][:10],
        t2_date=meta["dates"][1]["time"][:10],
        scl_class={"t1": 4, "t2": 4},
        is_valid_farmland=True,
        rejection_reason=None,
        stress_class="Severe Stress",
        indices={
            k: {
                "t1": p["dates"][0]["indices"][k],
                "t2": p["dates"][1]["indices"][k],
                "delta": p["delta"][k],
            }
            for k in NAMES
        },
    )
    assert response.json()["source"] == "groq"


@indexed
@pytest.mark.parametrize("language", ["en", "mr"])
def test_suppressed_even_without_key(provider, monkeypatch, language):
    monkeypatch.delenv("GROQ_API_KEY")
    data = client.post(url, json={**bare, "language": language}).json()
    assert data["source"] == "local"
    assert data["stress_class"] == "Suppressed Confounder"
    assert not data["is_valid_farmland"]
    assert ("bare" if language == "en" else "उघडी जमीन") in data["rejection_reason"]
    assert client.post(url, json=farm).status_code == 503
    provider.assert_not_called()


@indexed
@pytest.mark.parametrize(
    "reason", ["cloud", "crop", "missing", "incomplete", "invalid", "gap"]
)
def test_confounders(provider, reason):
    p = client.get("/api/spectral/pixel", params=farm).json()
    if reason == "cloud":
        p["dates"][1].update(scl=9, mask="Dense cloud")
    if reason == "crop":
        p["crop"] = False
    if reason == "missing":
        p["crop"] = None
    if reason == "incomplete":
        p["delta"]["NDRE"] = None
    if reason == "invalid":
        p["dates"][0]["valid"] = False
    if reason == "gap":
        p["level"] = 4
    result = advisory.advise(REGIONS[farm["region"]], p, "en")
    assert result["source"] == "local" and result["rejection_reason"]
    provider.assert_not_called()


@pytest.mark.parametrize(
    "extra",
    [
        {"indices": {}},
        {"language": "fr"},
        {"lat": 91},
        {"is_valid_farmland": True},
        {"stress_class": "Healthy"},
    ],
)
def test_forbid_client_supplied_facts_and_invalid_inputs(provider, extra):
    assert client.post(url, json={**farm, **extra}).status_code == 422
    provider.assert_not_called()


def test_quota_no_retry_or_leak(provider):
    provider.side_effect = RateLimitError(
        "test-only",
        response=httpx.Response(
            429, request=httpx.Request("POST", "https://example.invalid")
        ),
        body=None,
    )
    with pytest.raises(advisory.HTTPException) as err:
        advisory.generate({}, "en")
    assert err.value.status_code == 429 and "test-only" not in err.value.detail
    provider.assert_called_once()


def test_reject_bad_output_and_retry_once(provider):
    provider.side_effect = [reply("NDRE fell."), reply("Spray pesticide.")]
    with pytest.raises(advisory.HTTPException) as err:
        advisory.generate({}, "en")
    assert err.value.status_code == 502
    assert provider.call_count == 2
    assert (
        provider.call_args_list[0].kwargs["messages"]
        == provider.call_args_list[1].kwargs["messages"]
    )


@pytest.mark.parametrize(
    "summary", ["The temperature increased.", "उष्मा प्रतिबिंब वाढला."]
)
def test_unmeasured_heat_is_rejected(summary):
    with pytest.raises(ValueError):
        advisory.parse_reply(reply(summary), "en")


def test_malformed_json_falls_back(provider):
    broken = reply()
    broken.choices[0].message.content = "{"
    provider.side_effect = [broken, reply()]
    assert advisory.generate({}, "en").next_step.startswith("Compare soil")
    assert provider.call_args.kwargs["model"] == "llama-3.3-70b-versatile"
