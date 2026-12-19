import { lazy, Suspense, useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  Database,
  Download,
  FileText,
  FlaskConical,
  Layers,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Orbit,
  Workflow,
  PanelLeft,
  Satellite,
  ScanLine,
  Signal,
  TriangleAlert,
  Wheat,
  X,
} from "lucide-react";
import "@fontsource-variable/manrope";
import "./styles.css";
import { FarmerAdvice } from "./FarmerAdvice";
import { Pipeline } from "./Pipeline";
import {
  api,
  coord,
  day,
  img,
  num,
  type Coord,
  type Meta,
  type Region,
  type Report,
  type Sample,
  type Workspace,
} from "./data";
const MapPanel = lazy(() =>
  import("./MapPanel").then((m) => ({ default: m.MapPanel })),
);
const Spectrum = lazy(() =>
  import("./Charts").then((m) => ({ default: m.Spectrum })),
);
const TemporalGraph = lazy(() =>
  import("./Charts").then((m) => ({ default: m.TemporalGraph })),
);
const pages = [
  "Mission Control",
  "Map Explorer",
  "Spectral Lab",
  "Temporal Intelligence",
  "Field Reports",
  "Data Observatory",
  "Result Pipeline",
];
const icons = [
  Orbit,
  MapIcon,
  FlaskConical,
  Activity,
  FileText,
  Database,
  Workflow,
];
function Pending() {
  return (
    <div className="pending" role="status">
      Loading local observations…
    </div>
  );
}
function Failure({ error }: { error: string }) {
  return (
    <section role="alert" className="panel pad">
      <h3>Data unavailable</h3>
      <p>{error}</p>
      <button onClick={() => location.reload()}>Retry</button>
    </section>
  );
}
function Bar({ m }: { m: Meta }) {
  return (
    <div className="distribution">
      <div className="bar">
        {m.ha.slice(0, 4).map((v, i) => (
          <i
            key={i}
            style={{
              width: (100 * v) / (m.area || 1) + "%",
              background: m.colors[i],
            }}
          />
        ))}
      </div>
      {m.ha.slice(0, 4).map((v, i) => (
        <div key={i} className="row">
          <span>
            <i style={{ background: m.colors[i] }} />
            {m.labels[i]}
          </span>
          <small>{num(v, 1)} ha</small>
          <b>{m.area ? num((v * 100) / m.area, 1) + "%" : "—"}</b>
        </div>
      ))}
      <p>
        {num(m.ha[4], 1)} ha excluded · insufficient data or outside crop
        screen.
      </p>
    </div>
  );
}
function Overview({ ws }: { ws: Workspace }) {
  const { m, pick, go, setLayer, setT } = ws;
  const last = m.dates[1];
  const open = (layer: string, pt?: Coord) => {
    setT(1);
    setLayer(layer);
    if (pt) pick(pt);
    go(1);
  };
  return (
    <>
      <section className="hero">
        <img src={img(m, 1)} alt={m.name + " Sentinel-2 natural color"} />
        <div className="shade" />
        <div className="heroText">
          <span className="eyebrow">
            <ScanLine size={15} /> AGRICULTURAL MONITORING
          </span>
          <h1>{m.name}</h1>
          <div className="flex items-center gap-3 flex-wrap">
            <span>
              <Satellite size={16} /> Sentinel-2{last.satellite.slice(-1)} · L2A
            </span>
            <span>
              <CalendarDays size={15} />
              {day(last.time)}
            </span>
          </div>
          <button className="primary" onClick={() => open("rgb")}>
            Explore satellite map <ArrowUpRight size={17} />
          </button>
        </div>
        <div className="frame">
          <div />
          <div />
          <div />
          <div />
        </div>
        <small className="stamp">
          TRUE COLOR &nbsp; / &nbsp; B04 · B03 · B02
        </small>
      </section>
      <div className="stats panel">
        {[
          [
            "Paired crop area",
            num(m.area, 1),
            "ha",
            num(m.total, 1) + " ha study window",
          ],
          ["Mean NDVI", num(last.means.NDVI, 3), "", "Latest eligible pixels"],
          [
            "Moderate + severe",
            m.area ? num((100 * (m.ha[2] + m.ha[3])) / m.area, 1) : "—",
            "%",
            num(m.ha[2] + m.ha[3], 1) + " ha to review",
          ],
          ["Observation gap", String(m.gap), "days", m.quality],
        ].map(([k, v, u, n], i) => {
          const Icon = [Layers, Wheat, TriangleAlert, CalendarDays][i];
          return (
            <div key={k}>
              <span>
                <Icon size={16} />
                {k}
              </span>
              <strong>
                {v} <em>{u}</em>
              </strong>
              <small>{n}</small>
            </div>
          );
        })}
      </div>
      <div className="grid2">
        <section className="panel pad">
          <div className="row">
            <h3>Crop condition</h3>
            <button className="link" onClick={() => open("stress")}>
              View layer <ArrowRight size={14} />
            </button>
          </div>
          <Bar m={m} />
        </section>
        <section className="panel pad">
          <div className="row">
            <h3>Scouting priorities</h3>
            <span className="tiny">SCORE / 100</span>
          </div>
          {m.points.slice(0, 4).map((p, j) => (
            <button key={j} className="site" onClick={() => open("stress", p)}>
              <b>0{j + 1}</b>
              <span>{coord(p)}</span>
              <small style={{ color: m.colors[p.level] }}>
                {m.labels[p.level]}
              </small>
              <strong>{num(p.score, 1)}</strong>
              <ChevronRight size={15} />
            </button>
          ))}
          {!m.points.length && (
            <p>
              {m.area
                ? "No pixels above the alert threshold."
                : "Insufficient paired vegetation coverage."}
            </p>
          )}
          <p>
            One alert per block. Harvest and seasonal changes can also raise
            scores. Verify in the field.
          </p>
        </section>
      </div>
      <section className="panel pad">
        <div className="row">
          <h3>Observation timeline</h3>
          <button className="link" onClick={() => go(5)}>
            Data quality <ArrowRight size={14} />
          </button>
        </div>
        <div className="grid2">
          {m.dates.map((d, i) => (
            <button
              className="acq"
              key={i}
              onClick={() => {
                setT(i);
                setLayer("rgb");
                go(1);
              }}
            >
              <img src={img(m, i)} alt="" />
              <div>
                {day(d.time)}
                <small>
                  {d.satellite} · {d.orbit} · {num(d.cloud, 2)}% cloud
                </small>
              </div>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
        <p>EMIT · {m.emit.status}</p>
      </section>
    </>
  );
}
function Inspector({ ws }: { ws: Workspace }) {
  const { m, p, t, layer, setLayer, go } = ws;
  if (!p) return <div className="panel pad">Select a location on the map.</div>;
  const d = p.dates[t];
  const k = layer.replace("delta", "");
  return (
    <section className="panel pad inspector">
      <div className="row">
        <h3>Pixel inspection</h3>
        <LocateFixed size={17} />
      </div>
      <div className="mono">{coord(p)}</div>
      <p>
        {m.dates[t].satellite} · {day(m.dates[t].time)} · SCL {d.scl} {d.mask} ·{" "}
        {p.crop === null
          ? "No crop mask"
          : p.crop
            ? "Mapped cropland"
            : "Outside crop mask"}
      </p>
      <div className="score" style={{ borderColor: m.colors[p.level] }}>
        <b>{p.label}</b>
        <strong>{num(p.score, 1)}</strong>
        <small>Paired score / 100 · {p.quality}</small>
      </div>
      {p.angle != null && (
        <p>Latest spectral angle to reference · {num(p.angle, 2)}°</p>
      )}
      <div className="row">
        <small>Index</small>
        <small>Selected</small>
        <small>Δ latest</small>
      </div>
      {Object.keys(m.definitions).map((n) => (
        <button
          key={n}
          className={"indexRow " + (k === n ? "active" : "")}
          title={m.definitions[n].join(" · ")}
          onClick={() => setLayer(n)}
        >
          <b>{n}</b>
          <span>{num(d.indices[n], 3)}</span>
          <span>{num(p.delta[n], 3)}</span>
        </button>
      ))}
      {m.definitions[k] && (
        <p>
          <b>{m.definitions[k][0]}</b>
          <br />
          {m.definitions[k][1]}
        </p>
      )}
      {p.level !== 4 ? (
        <>
          <p>Evidence strength · 0 to 1</p>
          {Object.entries(p.evidence).map(([name, v]) => (
            <div key={name} className="signal">
              <small>{name}</small>
              <progress value={v || 0} max="1" />
              <small>{num(v)}</small>
            </div>
          ))}
          <p>
            {p.persistent ? "Low vigor on both dates. " : ""}
            {p.level
              ? "Inspect crop stage, moisture and recent harvest before treatment."
              : "No strong paired signal. Continue routine scouting."}
          </p>
        </>
      ) : (
        <p>
          Scoring requires two valid crop samples outside cloud buffers. No
          diagnosis available.
        </p>
      )}
      <button className="link wide" onClick={() => go(6)}>
        <Workflow size={15} />
        How was this calculated?
      </button>
      <button className="wide" onClick={() => go(2)}>
        Inspect spectrum <ArrowRight size={15} />
      </button>
      <FarmerAdvice ws={ws} />
    </section>
  );
}
function Temporal({ ws }: { ws: Workspace }) {
  const { m, setLayer, go, setT } = ws;
  return (
    <>
      <div className="grid2">
        {m.dates.map((a, i) => (
          <button
            key={i}
            className="scene"
            onClick={() => {
              setLayer("NDVI");
              setT(i);
              go(1);
            }}
          >
            <img src={img(m, i)} alt="" />
            <b>
              {day(a.time)} · NDVI {num(a.means.NDVI, 3)}{" "}
              <ArrowUpRight size={15} />
            </b>
          </button>
        ))}
      </div>
      <TemporalGraph ws={ws} />
      <section className="panel pad">
        <h3>Low vigor on paired cropland</h3>
        <p>
          {m.dates
            .map((d) => day(d.time) + " · " + num(d.lowHa, 1) + " ha")
            .join(" → ")}
          . Persistent on both dates · {num(m.persistent, 1)} ha. This absolute
          screen is separate from the change score.
        </p>
      </section>
      <section className="panel pad">
        <h3>Matched pixels · {num(m.area, 1)} ha</h3>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Index</th>
                <th>Mean Δ</th>
                <th>Improved</th>
                <th>Declined</th>
                <th>Map</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(m.change).map(([k, a]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>{num(a.mean, 3)}</td>
                  <td>{num(a.up, 1)} ha</td>
                  <td>{num(a.down, 1)} ha</td>
                  <td>
                    <button
                      onClick={() => {
                        setLayer("delta" + k);
                        go(1);
                      }}
                    >
                      Δ {k} <ArrowUpRight size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Changes over ±0.05, reversed for MSI. {m.quality} · {m.gap} days.
          Check phenology, harvest and viewing angle. Low vigor means NDVI below
          0.50 and NDRE below 0.30 on both dates.
        </p>
        <button
          onClick={() => {
            setLayer("persistent");
            go(1);
          }}
        >
          Persistent low vigor · {num(m.persistent)} ha{" "}
          <ArrowUpRight size={14} />
        </button>
      </section>
    </>
  );
}
function Reports({ ws }: { ws: Workspace }) {
  const { m, t, setT } = ws;
  const [files, set] = useState<Report[]>([]),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    api<Report[]>("reports?region=" + m.key)
      .then(set)
      .catch((e) => fail(e.message));
  }, []);
  async function create() {
    wait(true);
    fail("");
    try {
      const f = await api<Report>("reports/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ region: m.key, t }),
      });
      set((prev) => [f, ...prev]);
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="grid2">
      <section className="panel pad">
        <h3>{m.name} · field report</h3>
        <img className="reportImg" src={img(m, t)} alt="Selected observation" />
        <p>
          PDF with two observations, six indices, paired anomaly maps, spectral
          evidence, quality limits and a prioritized field checklist.
        </p>
        <div className="tools">
          <select
            aria-label="Report date"
            value={t}
            onChange={(e) => setT(+e.target.value)}
          >
            {m.dates.map((a, i) => (
              <option key={i} value={i}>
                {day(a.time)}
              </option>
            ))}
          </select>
          <button className="primary" disabled={busy} onClick={create}>
            {busy ? "Generating…" : "Generate PDF"}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </section>
      <section className="panel pad">
        <h3>Report history</h3>
        {!files.length && <p>No reports generated for this region yet.</p>}
        {files.map((f) => (
          <a
            className="file"
            key={f.id}
            href={"/api/reports/" + m.key + "/" + f.id}
            download
          >
            <FileText size={20} />
            <div>
              {day(f.focus)}
              <small>Generated {new Date(f.created).toLocaleString()}</small>
            </div>
            <Download size={17} />
          </a>
        ))}
      </section>
    </div>
  );
}
function Observatory({ m }: { m: Meta }) {
  return (
    <>
      <div className="grid2">
        {m.dates.map((d, i) => (
          <section key={i} className="panel pad">
            <div className="row">
              <h3>
                {d.satellite} · {day(d.time)}
              </h3>
              <span className="tag">Indexed</span>
            </div>
            <p className="mono">{d.id}</p>
            <p>
              {num(d.ha)} eligible ha · {num(d.cloud)}% cloud ·{" "}
              {num(d.masked, 0)} excluded pixels
            </p>
            <p>
              {d.legacy
                ? "Existing cube · nominal wavelengths · original reflectance clipped to 0–1."
                : "Planetary Computer STAC · scaled surface reflectance · metadata band centers."}
            </p>
          </section>
        ))}
      </div>
      <section className="panel pad">
        <h3>Sentinel-2 L2A · surface reflectance</h3>
        <p>
          {m.shape.join(" × ")} pixels · EPSG:4326 ·{" "}
          {num(((m.bounds[3] - m.bounds[1]) * 111195) / m.shape[0], 1)} m
          north–south sampling · SCL 20 m nearest neighbor
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Band</th>
                {m.bands.map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {m.dates.map((d, i) => (
                <tr key={i}>
                  <td>{d.satellite} nm</td>
                  {d.nm.map((v, j) => (
                    <td key={j}>{Math.round(v)}</td>
                  ))}
                </tr>
              ))}
              <tr>
                <td>Native m</td>
                {m.native.map((v, i) => (
                  <td key={i}>{v}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          Prepared locally in {m.prepare_s}s · index computation {m.index_ms} ms
          ·{" "}
          {m.ingestion
            ? "catalog " +
              num(m.ingestion.query_s) +
              "s · ingestion " +
              num(m.ingestion.ingest_s) +
              "s"
            : "previously cached inputs"}
        </p>
      </section>
      <section className="panel pad">
        <h3>NASA EMIT · EMITL2ARFL V001</h3>
        <p>{m.emit.status}</p>
        <p>
          {m.emit.candidates?.length ?? "Unknown"} catalog candidates. Catalog
          overlap alone does not establish a usable spectrum. 60 m samples can
          include multiple fields.
        </p>
        {m.emit.id && <small>{m.emit.id}</small>}
      </section>
      <section className="panel pad">
        <h3>Screening methodology</h3>
        <p>
          {m.cover
            ? "ESA WorldCover 2021 class 40 restricts analysis to historically mapped cropland."
            : "No land cover mask. Vegetation proxy only."}{" "}
          Both dates require SCL 4, NDVI above 0.20, finite bands between 0 and
          1 and clearance from clouds and shadows. Sampling differs from native
          resolution.
        </p>
        <p>
          NDVI and NDRE declines contribute 25 points each, NDMI decline 20, NIR
          loss, SWIR increase and reference deficit 10 each. Mild starts at 15,
          moderate at 35 and severe at 60. Healthy indicates a low change score.
          These screening thresholds have no field validation.
        </p>
        {Object.entries(m.definitions).map(([k, [formula, note]]) => (
          <p key={k}>
            <b>
              {k} · {formula}
            </b>{" "}
            &nbsp; {note}
          </p>
        ))}
      </section>
    </>
  );
}
function WorkspaceView({
  region,
  page,
  go,
}: {
  region: string;
  page: number;
  go: (n: number) => void;
}) {
  const [m, set] = useState<Meta>(),
    [t, setT] = useState(1),
    [p, pixel] = useState<Sample | null>(null),
    [refPoint, reference] = useState<Sample | null>(null),
    [waiting, wait] = useState(false),
    [explicitSelection, setExplicitSelection] = useState(false),
    [adviceLanguage, setAdviceLanguage] = useState<"en" | "mr">("en"),
    [error, fail] = useState(""),
    [layer, setLayer] = useState("stress");
  const req = useRef(0);
  async function pick(pt: Coord, explicit = true) {
    const n = ++req.current;
    wait(true);
    fail("");
    try {
      const data = await api<Sample>(
        "spectral/pixel?region=" + region + "&lat=" + pt.lat + "&lon=" + pt.lon,
      );
      if (req.current === n) {
        pixel(data);
        setExplicitSelection(explicit);
      }
    } catch (e) {
      if (req.current === n) fail(String(e));
    } finally {
      if (req.current === n) wait(false);
    }
  }
  useEffect(() => {
    api<Meta>("data/status?region=" + region)
      .then((data) => {
        set(data);
        const [w, s, e, n] = data.bounds;
        pick(
          data.points[0] ??
            data.reference ?? { lon: (w + e) / 2, lat: (n + s) / 2 },
          false,
        );
      })
      .catch((e) => fail(e.message));
    api<Sample | null>("spectral/reference?region=" + region)
      .then(reference)
      .catch(() => reference(null));
  }, [region]);
  if (error) return <Failure error={error} />;
  if (!m) return <Pending />;
  const ws = {
    m,
    p,
    t,
    refPoint,
    waiting,
    explicitSelection,
    adviceLanguage,
    setAdviceLanguage,
    pick,
    setT,
    layer,
    setLayer: (name: string) => {
      setLayer(name);
      if (
        name.startsWith("delta") ||
        name === "persistent" ||
        name === "stress"
      )
        setT(1);
    },
    go,
  };
  return (
    <div className="views" key={page}>
      {(!m.area || !m.cover) && (
        <div className="warning">
          {!m.area
            ? "No common crop pixels. Paired changes are unavailable."
            : "No cropland mask. Vegetation proxy only."}
        </div>
      )}
      <Suspense fallback={<Pending />}>
        {page === 0 ? (
          <Overview ws={ws} />
        ) : page === 1 ? (
          <div className="explore">
            <MapPanel ws={ws} />
            <Inspector ws={ws} />
          </div>
        ) : page === 2 ? (
          <>
            <Spectrum ws={ws} />
            <div className="explore lab">
              <MapPanel ws={ws} />
              <Inspector ws={ws} />
            </div>
          </>
        ) : page === 3 ? (
          <Temporal ws={ws} />
        ) : page === 4 ? (
          <Reports ws={ws} />
        ) : page === 6 ? (
          <Pipeline ws={ws} />
        ) : (
          <Observatory m={m} />
        )}
      </Suspense>
    </div>
  );
}
function App() {
  const [regions, list] = useState<Region[]>([]),
    [region, choose] = useState(""),
    [page, change] = useState(location.hash === "#pipeline" ? 6 : 0),
    [open, menu] = useState(false),
    [error, fail] = useState("");
  useEffect(() => {
    const onHash = () => change(location.hash === "#pipeline" ? 6 : 0);
    window.addEventListener("hashchange", onHash);
    api<Region[]>("regions")
      .then((r) => {
        if (!r.length)
          throw Error(
            "Run python -m pipeline.prepare to index a local Sentinel-2 pair.",
          );
        list(r);
        choose(
          r.find((a) => a.key === "nagpur_same_orbit")?.key ??
            r.find((a) => a.key === "kalmeshwar")?.key ??
            r[0].key,
        );
      })
      .catch((e) => fail(e.message));
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const go = (i: number) => {
    menu(false);
    change(i);
    history.replaceState(
      null,
      "",
      location.pathname + location.search + (i === 6 ? "#pipeline" : ""),
    );
    window.scrollTo(0, 0);
  };
  return (
    <div
      className="app"
      onKeyDown={(e) => {
        if (e.key === "Escape") menu(false);
      }}
    >
      {open && (
        <button
          aria-label="Close navigation"
          className="veil"
          onClick={() => menu(false)}
        />
      )}
      <aside className={open ? "open" : ""}>
        <div className="brand">
          <Orbit size={36} strokeWidth={1.65} />
          <div>
            ORBITAL<small>AGRI INTELLIGENCE</small>
          </div>
          {open && (
            <button onClick={() => menu(false)}>
              <X size={15} />
            </button>
          )}
        </div>
        <small className="section">WORKSPACE</small>
        <nav>
          {pages.map((v, i) => {
            const Icon = icons[i];
            return (
              <button
                key={i}
                onClick={() => go(i)}
                aria-current={i === page ? "page" : undefined}
              >
                <Icon size={18} />
                {v}
              </button>
            );
          })}
        </nav>
        <div className="bottom">
          <div className="planet" />
          <p>
            Seeing Beyond the Visible.
            <br />
            Protecting Every Harvest.
          </p>
          <div className="status">
            <Signal size={16} />
            {region ? "Local data indexed" : "Local workspace"}
          </div>
        </div>
      </aside>
      <main>
        <header>
          <button
            className="menu"
            aria-label="Navigation"
            onClick={() => menu(true)}
          >
            <PanelLeft size={18} />
          </button>
          <h2>{pages[page]}</h2>
          <span className="local">
            <i />
            LOCAL
          </span>
          <label>
            <MapPin size={16} />
            <select
              aria-label="Region"
              value={region}
              onChange={(e) => choose(e.target.value)}
            >
              {regions.map((r) => (
                <option value={r.key} key={r.key}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
        </header>
        <div className="content">
          {error ? (
            <Failure error={error} />
          ) : region ? (
            <WorkspaceView key={region} region={region} page={page} go={go} />
          ) : (
            <Pending />
          )}
        </div>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
