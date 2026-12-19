import { useEffect, useState } from "react";
import { Sprout } from "lucide-react";
import { day, type Sample, type Workspace } from "./data";

type Language = "en" | "mr";
type Advice = {
  source: "local" | "groq";
  summary: string;
  signals: string;
  next_step: string;
};
const labels = {
  en: {
    title: "Farmer Agronomic Advisory",
    sections: [
      "Field Status Summary",
      "What the Satellite Signals Mean",
      "Recommended Next Step for the Farmer",
    ],
    request: "Get farmer advice",
    retry: "Try again",
    loading: "Checking this spot…",
    notice:
      "For eligible fields, Groq receives the pixel location, dates and crop readings.",
    disabled:
      "AI advice is off. Configure Groq on the server and restart it. Pixel readings are still available.",
    limited: "Groq’s request limit was reached. Try again later.",
    failed:
      "Advice is temporarily unavailable. You can still inspect the readings above.",
    local: "Local check · No data sent",
    ai: "Groq AI · Verify in the field",
  },
  mr: {
    title: "शेतकऱ्यांसाठी कृषी सल्ला",
    sections: [
      "पिकाची स्थिती",
      "उपग्रहाच्या निरीक्षणांचा अर्थ",
      "शेतात पुढे काय तपासावे",
    ],
    request: "कृषी सल्ला मिळवा",
    retry: "पुन्हा प्रयत्न करा",
    loading: "निवडलेली जागा तपासत आहोत…",
    notice:
      "पात्र शेतांसाठी निवडलेल्या जागेचे स्थान, तारखा आणि पिकाची निरीक्षणे Groq कडे पाठवली जातात.",
    disabled: "सल्ला सेवा बंद आहे. सर्व्हरवर Groq सुरू करा. वरील निरीक्षणे उपलब्ध आहेत.",
    limited: "Groq ची विनंती मर्यादा संपली आहे. थोड्या वेळाने पुन्हा प्रयत्न करा.",
    failed: "सध्या सल्ला उपलब्ध नाही. वरील निरीक्षणे पाहता येतील.",
    local: "स्थानिक तपासणी · माहिती पाठवली नाही",
    ai: "Groq AI · शेतात प्रत्यक्ष खात्री करा",
  },
};

// Preserve a completed answer when switching between the map and spectrum.
// Nothing is persisted, and a fresh pixel lookup gets a new cache entry.
const answers = new WeakMap<Sample, Partial<Record<Language, Advice>>>();

function Result({
  pixel,
  region,
  language,
}: {
  pixel: Sample;
  region: string;
  language: Language;
}) {
  const text = labels[language];
  const [result, setResult] = useState<Advice | undefined>(
    () => answers.get(pixel)?.[language],
  );
  const [failure, setFailure] = useState<number>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (result) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/spectral/farmer-advice", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal,
          body: JSON.stringify({
            lat: pixel.lat,
            lon: pixel.lon,
            region,
            language,
          }),
        });
        if (!response.ok) {
          if (!signal.aborted) setFailure(response.status);
          return;
        }
        const data: Advice = await response.json();
        if (signal.aborted) return;
        answers.set(pixel, { ...answers.get(pixel), [language]: data });
        setResult(data);
      } catch {
        if (!signal.aborted) setFailure(500);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [pixel, region, language, attempt, result]);
  if (failure)
    return (
      <div role="alert">
        <p>
          {failure === 429
            ? text.limited
            : failure === 503
              ? text.disabled
              : text.failed}
        </p>
        <button
          className="wide"
          onClick={() => {
            setFailure(undefined);
            retry((n) => n + 1);
          }}
        >
          {text.retry}
        </button>
      </div>
    );
  if (!result)
    return (
      <div role="status" aria-busy="true">
        <p>{text.loading}</p>
        <div className="advice-loading" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <small>{text.notice}</small>
      </div>
    );
  return (
    <div data-source={result.source}>
      <small>{result.source === "groq" ? text.ai : text.local}</small>
      {[result.summary, result.signals, result.next_step].map((body, i) => (
        <div className="advice-part" key={i}>
          <h4>{text.sections[i]}</h4>
          <p>{body}</p>
        </div>
      ))}
    </div>
  );
}

export function FarmerAdvice({ ws }: { ws: Workspace }) {
  const { adviceLanguage: language, setAdviceLanguage: select } = ws;
  const [requested, request] = useState(false);
  const text = labels[language];
  const { m, p, waiting, explicitSelection } = ws;
  if (!p) return null;
  return (
    <section className="advice" lang={language} aria-label={text.title}>
      <h3>
        <Sprout size={18} />
        {text.title}
      </h3>
      <div className="advice-lang" role="group" aria-label="Advisory language">
        {(["en", "mr"] as const).map((lang) => (
          <button
            lang={lang}
            key={lang}
            aria-pressed={lang === language}
            onClick={() => select(lang)}
          >
            {lang === "en" ? "English" : "मराठी"}
          </button>
        ))}
      </div>
      <small>
        {day(m.dates[0].time)} → {day(m.dates[1].time)}
      </small>
      <div aria-live="polite">
        {waiting ? (
          <p>{text.loading}</p>
        ) : requested || explicitSelection || answers.has(p) ? (
          <Result
            key={[p.lat, p.lon, language].join("/")}
            region={m.key}
            pixel={p}
            language={language}
          />
        ) : (
          <>
            <p>{text.notice}</p>
            <button className="wide" onClick={() => request(true)}>
              {text.request}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
