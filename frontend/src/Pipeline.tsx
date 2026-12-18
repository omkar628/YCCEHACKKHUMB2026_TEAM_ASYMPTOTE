import { useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Satellite,
  Grid2X2,
  ShieldCheck,
  ChartNoAxesCombined,
  HardDrive,
  MousePointer2,
  MapPinned,
  Layers,
  FileText,
  type LucideIcon,
} from "lucide-react";
import { coord, day, num, type Workspace } from "./data";
import "./pipeline.css";

type Action = {
  title: string;
  icon: LucideIcon;
  path: string;
  steps: string[];
  target: number;
  open: string;
};

export function Pipeline({ ws }: { ws: Workspace }) {
  const { m, p, go, waiting } = ws;
  const [action, setAction] = useState(0);
  const [metric, choose] = useState("NDVI");
  if (waiting || !p)
    return (
      <div className="pending" role="status">
        Looking up the selected location…
      </div>
    );
  const [before, after] = p.dates;
  const [first, last] = m.dates;
  const [w, s, e, n] = m.bounds;
  const [height, width] = m.shape;
  const row = Math.floor(((n - p.lat) * height) / (n - s)),
    col = Math.floor(((p.lon - w) * width) / (e - w));
  const stages: [LucideIcon, string, string][] = [
    [
      Satellite,
      "Collect two scenes",
      first.satellite + " + " + last.satellite + " · " + m.gap + " days apart",
    ],
    [
      Grid2X2,
      "Align the pixels",
      num(height, 0) + " × " + num(width, 0) + " grid · NetCDF",
    ],
    [ShieldCheck, "Check both dates", num(m.area, 2) + " ha pass the filters"],
    [ChartNoAxesCombined, "Calculate change", "6 indices · 6 score inputs"],
    [HardDrive, "Save local results", "Arrays, dates and map data"],
  ];
  const actions: Action[] = [
    {
      title: "Click a pixel",
      icon: MousePointer2,
      path: "GET /api/spectral/pixel",
      steps: [
        coord(p),
        "Find grid row " + row + ", column " + col + " (zero-based).",
        "Read both spectra, masks, indices and the saved score.",
        "Update the pixel inspector and the spectral chart.",
      ],
      target: 1,
      open: "Choose a pixel",
    },
    {
      title: "Select a region",
      icon: MapPinned,
      path: "GET /api/data/status",
      steps: [
        m.name,
        "Open the prepared region and its observation dates.",
        "Read the area totals and find the highest-ranked alert, if available.",
        "Refresh the overview, reference spectrum and selection.",
      ],
      target: 0,
      open: "View overview",
    },
    {
      title: "Switch layers",
      icon: Layers,
      path: "GET /api/tiles/{region}/{layer}/{t}/{z}/{x}/{y}.png",
      steps: [
        "Choose a layer and observation date.",
        "MapLibre requests tiles for the current zoom and extent.",
        "FastAPI colors the measured values and makes excluded cells transparent.",
        "Overlay the tiles on the satellite image. Paired layers use both dates.",
      ],
      target: 1,
      open: "Explore layers",
    },
    {
      title: "Generate a PDF",
      icon: FileText,
      path: "POST /api/reports/generate",
      steps: [
        "Choose a region and focus date.",
        "Load regional statistics and the ranked scouting queue.",
        "Draw maps and summarize evidence from the highest-ranked alert, if present.",
        "Save a two-page regional report and add it to report history.",
      ],
      target: 4,
      open: "Open reports",
    },
  ];
  const a = actions[action];
  const value = (date: typeof before, band: string) =>
    num(date.values[m.bands.indexOf(band)], 4);
  const equation = (date: typeof before) =>
    m.definitions[metric][0].replace(/B(?:0[1-9]|8A|1[12])/g, (band) =>
      value(date, band),
    );
  const scored = p.score !== null;
  const at = (obs: typeof before) =>
    obs.valid
      ? "Passed"
      : obs.scl !== 4
        ? "Excluded · " + obs.mask
        : p.crop === false
          ? "Outside cropland"
          : "Failed quality screen";
  const limits = [0, ...m.thresholds];
  return (
    <article className="trace">
      <section className="panel pad">
        <div className="row">
          <h3>From satellite observations to saved results</h3>
          <small className="eyebrow">01 &nbsp; BEFORE YOU CLICK</small>
        </div>
        <ol className="flow">
          {stages.map(([Icon, title, note], i) => (
            <li key={title}>
              <div>
                <Icon size={19} />
                {i !== stages.length - 1 && <ArrowRight size={16} />}
              </div>
              <strong>{title}</strong>
              <small>{note}</small>
            </li>
          ))}
        </ol>
        <p>
          Sentinel-2 supplies the crop scores.{" "}
          {m.emit.available
            ? "NASA EMIT adds a separate spectrum wherever its own quality checks pass."
            : "No NASA EMIT spectrum is indexed for this region."}{" "}
          Browsing the map uses local files.
        </p>
      </section>
      <section className="panel pad">
        <div className="row">
          <h3>What happens when you…</h3>
          <small className="eyebrow">02 &nbsp; ON DEMAND</small>
        </div>
        <div className="traceActions">
          {actions.map(({ title, icon: Icon }, i) => (
            <button
              key={title}
              aria-pressed={action === i}
              onClick={() => setAction(i)}
            >
              <Icon size={15} />
              {title}
            </button>
          ))}
        </div>
        <div aria-live="polite">
          <ol className="flow liveFlow">
            {a.steps.map((step, i) => (
              <li key={step}>
                <div>
                  {["Your input", "Local API", "Processing", "On screen"][i]}
                  {i !== 3 && <ArrowRight size={16} />}
                </div>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <div className="row tracePath">
            <code>{a.path}</code>
            <button className="link" onClick={() => go(a.target)}>
              {a.open}
              <ArrowUpRight size={15} />
            </button>
          </div>
        </div>
      </section>
      <section className="panel pad">
        <div className="row">
          <h3>
            {m.name} · {coord(p)}
          </h3>
          <small className="eyebrow">03 &nbsp; SELECTED PIXEL</small>
        </div>
        <div className="calcs">
          <div>
            <div className="row">
              <b>How the index changes</b>
              <select
                aria-label="Explain index"
                value={metric}
                onChange={(e) => choose(e.target.value)}
              >
                {Object.keys(m.definitions).map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </div>
            <p>
              {p.crop === null
                ? "Vegetation proxy only"
                : p.crop
                  ? "Inside mapped cropland"
                  : "Outside mapped cropland"}{" "}
              · {m.quality}
            </p>
            <div className="equation">
              <code>
                {metric} = {m.definitions[metric][0]}
              </code>
              <small>{m.definitions[metric][1]}</small>
            </div>
            {p.dates.map((d, i) => (
              <div className="measure" key={i}>
                <div className="row">
                  <b>{day(m.dates[i].time)}</b>
                  <small>
                    SCL {d.scl} · {at(d)}
                  </small>
                </div>
                <div className="row">
                  <code>
                    {d.valid ? equation(d) : "Excluded from this index"}
                  </code>
                  <strong>{num(d.indices[metric], 4)}</strong>
                </div>
              </div>
            ))}
            <div className="row sum">
              <b>Later minus earlier</b>
              <strong>{num(p.delta[metric], 4)}</strong>
            </div>
          </div>
          <div>
            <div className="row">
              <b>How the score adds up</b>
              <small>Points earned / possible</small>
            </div>
            {scored ? (
              <>
                {Object.entries(m.weights).map(([k, weight]) => {
                  const pts = (p.evidence[k] ?? 0) * weight;
                  return (
                    <div className="contribution" key={k}>
                      <span>{k}</span>
                      <div>
                        <div
                          style={{
                            width:
                              (pts * 100) /
                                Math.max(...Object.values(m.weights)) +
                              "%",
                          }}
                        />
                      </div>
                      <b>
                        {num(pts, 2)} <small>/ {weight}</small>
                      </b>
                    </div>
                  );
                })}
                <div className="row sum">
                  <strong style={{ color: m.colors[p.level] }}>
                    {p.label}
                  </strong>
                  <strong>{num(p.score, 2)} / 100</strong>
                </div>
                <p>
                  {m.labels
                    .slice(0, 4)
                    .map((v, i) => v + " ≥ " + limits[i])
                    .join(" · ")}
                  . The score uses unrounded values. Switching the index only
                  changes the calculation shown here.
                </p>
              </>
            ) : (
              <div className="warning">
                <b>Insufficient data</b>
                <p>
                  Both dates must pass the screening rules. A missing score is
                  different from a score of zero. Select a colored pixel in the
                  stress layer to see its breakdown.
                </p>
              </div>
            )}
          </div>
        </div>
        <div className="row tracePath">
          <small>
            {scored
              ? "Use this signal to prioritize scouting. Check harvest timing and growing stage before acting."
              : "Clouds, shadows, bare ground and invalid measurements can prevent scoring."}
          </small>
          <button className="link" onClick={() => go(2)}>
            Compare spectra <ArrowUpRight size={15} />
          </button>
        </div>
        <details>
          <summary>Source scenes and quality rules</summary>
          <p>
            {first.id}
            <br />
            {last.id}
          </p>
          <p>
            Require vegetation (SCL 4), clearance from cloud and shadow buffers,
            NDVI above 0.20, valid reflectance and finite indices. Where
            available, the 2021 ESA WorldCover crop mask applies. The reference
            is a high-vigor pixel selected from the later observation.
          </p>
          <p>
            NDVI, NDRE and NDMI declines, lower near-infrared reflectance,
            higher shortwave infrared reflectance and a gap from the reference
            contribute points. Each strength is clipped to the range 0–1 before
            weighting. EVI, SAVI and MSI are shown for context.
          </p>
        </details>
      </section>
    </article>
  );
}
