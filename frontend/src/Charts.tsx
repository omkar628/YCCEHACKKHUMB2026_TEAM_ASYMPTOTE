import { memo, useLayoutEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import * as ec from "echarts/core";
import { LineChart, BarChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
  LegendComponent,
  MarkLineComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { coord, day, num, type Workspace, type Value } from "./data";
ec.use([
  LineChart,
  BarChart,
  GridComponent,
  TooltipComponent,
  DataZoomComponent,
  LegendComponent,
  MarkLineComponent,
  CanvasRenderer,
]);
const axis = {
  axisLine: { lineStyle: { color: "#334558" } },
  axisLabel: { color: "#a7bbc8" },
  splitLine: { lineStyle: { color: "#213341" } },
  nameTextStyle: { color: "#98afc3" },
};
function Graph({
  options,
  id,
  seriesKey,
}: {
  options: ec.EChartsCoreOption;
  id: string;
  seriesKey?: string;
}) {
  const previousSeries = useRef<string | undefined>(undefined);
  const div = useRef<HTMLDivElement>(null),
    chart = useRef<ec.ECharts | null>(null);
  useLayoutEffect(() => {
    const el = div.current!;
    const g = ec.init(el);
    chart.current = g;
    const obs = new ResizeObserver(() => g.resize());
    obs.observe(el);
    return () => {
      previousSeries.current = undefined;
      obs.disconnect();
      g.dispose();
    };
  }, []);
  useLayoutEffect(() => {
    const start = performance.now();
    // Keep the axes and zoom while moving between pixels with the same curves.
    if (seriesKey && previousSeries.current === seriesKey) {
      chart.current?.setOption({ series: options.series });
    } else {
      previousSeries.current = seriesKey;
      chart.current?.setOption(
        {
          animation: false,
          color: ["#43e0ae", "#64c6ff", "#e6ba67", "#cf98f5"],
          textStyle: { fontFamily: "Manrope Variable, sans-serif" },
          tooltip: {
            trigger: "axis",
            backgroundColor: "#081522",
            textStyle: { color: "#e0eefa" },
            borderColor: "#405563",
          },
          legend: { top: 4, textStyle: { color: "#acc1cd" } },
          ...options,
        },
        true,
      );
    }
    if (div.current)
      div.current.dataset.draw = String(performance.now() - start);
  }, [options, seriesKey]);
  return <div className="graph" id={id} ref={div} />;
}
type Series = {
  name: string;
  nm: number[];
  values: Value[];
  unc?: Value[];
  location: string;
  id: string;
};
function SpectrumView({ ws }: { ws: Workspace }) {
  const { m, p, t, refPoint } = ws;
  const [showRef, toggle] = useState(true),
    [previous, compare] = useState(true),
    [wave, select] = useState(4);
  if (!p)
    return (
      <div className="panel pad">Select a pixel inside the study area.</div>
    );
  const series: Series[] = [];
  function add(label: string, px: typeof p, i: number) {
    if (!px) return;
    series.push({
      name: label + " · " + day(m.dates[i].time),
      nm: m.dates[i].nm,
      values: px.dates[i].values,
      location: px.lat + "," + px.lon,
      id: m.dates[i].id,
    });
  }
  add("Selected", p, t);
  if (previous) add("Other", p, 1 - t);
  if (showRef) add("Reference", refPoint, t);
  for (const [label, obs] of [
    ["EMIT", p.emit],
    ["EMIT ref", showRef ? refPoint?.emit : null],
  ] as const) {
    if (obs)
      series.push({
        name: label + " · " + day(obs.time),
        nm: m.emit.nm,
        values: obs.values,
        unc: obs.uncertainty,
        location: obs.lat + "," + obs.lon,
        id: obs.id,
      });
  }
  const active = (p.emit && series.find((a) => a.unc)) || series[0];
  const earlier = p.dates[0].values,
    later = p.dates[1].values;
  const changes = earlier
    .flatMap((v, i) =>
      v == null || later[i] == null ? [] : [{ i, delta: later[i]! - v }],
    )
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const peak = changes[0];
  const k = Math.min(wave, active.nm.length - 1);
  function csv() {
    const rows = series.flatMap((s) =>
      s.nm.map((v, i) =>
        [
          s.name,
          s.id,
          s.location.replaceAll("°", ""),
          v,
          s.values[i] ?? "",
          s.unc?.[i] ?? "",
        ].join(","),
      ),
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(
        [
          [
            "series,scene,lat,lon,wavelength_nm,reflectance,uncertainty",
            ...rows,
          ].join("\n"),
        ],
        { type: "text/csv" },
      ),
    );
    a.download = m.key + "-spectra.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <section className="panel pad">
      <div className="row">
        <h3>Reflectance spectrum</h3>
        <button onClick={csv}>
          <Download size={15} />
          CSV
        </button>
      </div>
      <p>
        {coord(p)} · {m.dates[t].satellite} · {day(m.dates[t].time)} ·{" "}
        {p.dates[t].mask} (SCL {p.dates[t].scl}) · {p.label}{" "}
        {p.angle != null
          ? " · Latest spectral angle " + num(p.angle, 2) + "°"
          : ""}
      </p>
      {peak && previous && p.level !== 4 && (
        <p>
          <strong style={{ color: m.colors[p.level] }}>
            Largest reflectance change
          </strong>{" "}
          · {m.bands[peak.i]} · {num(earlier[peak.i], 4)} →{" "}
          {num(later[peak.i], 4)} ({peak.delta > 0 ? "+" : ""}
          {num(peak.delta, 4)})
        </p>
      )}
      <div className="choices">
        <label>
          <input
            type="checkbox"
            checked={previous}
            onChange={() => compare(!previous)}
          />
          Other date
        </label>
        <label>
          <input
            type="checkbox"
            disabled={!refPoint}
            checked={showRef && !!refPoint}
            onChange={() => toggle(!showRef)}
          />
          High-vigor reference
        </label>
        <select
          aria-label="Wavelength"
          value={k}
          onChange={(e) => select(+e.target.value)}
        >
          {active.nm.map((a, i) => (
            <option value={i} key={a}>
              {num(a, 1)} nm
            </option>
          ))}
        </select>
        <b aria-live="polite">
          {active.unc ? "EMIT " : "Sentinel-2 "}
          {num(active.values[k], 4)}{" "}
          {active.unc ? " ± " + num(active.unc[k], 4) : ""}
        </b>
      </div>
      <Graph
        id="spectrum"
        seriesKey={series.map((s) => s.name).join("|")}
        options={{
          grid: { left: 72, right: 28, top: 64, bottom: 86 },
          xAxis: {
            ...axis,
            type: "value",
            min: 350,
            max: 2550,
            name: "Wavelength (nm)",
            nameLocation: "center",
            nameGap: 30,
          },
          yAxis: {
            ...axis,
            type: "value",
            name: "Reflectance",
            nameGap: 50,
            nameLocation: "middle",
          },
          dataZoom: [
            { type: "inside", filterMode: "none" },
            {
              type: "slider",
              height: 17,
              bottom: 6,
              filterMode: "none",
              borderColor: "#2f4151",
              textStyle: { color: "#9fb3c3" },
            },
          ],
          series: series.map((v, i) => ({
            name: v.name,
            type: "line",
            connectNulls: false,
            markLine:
              v === active
                ? {
                    silent: true,
                    symbol: "none",
                    label: { show: false },
                    lineStyle: { color: "#d8e8fa", width: 1 },
                    data: [{ xAxis: active.nm[k] }],
                  }
                : undefined,
            showSymbol: !v.unc,
            symbol: "circle",
            symbolSize: 7,
            lineStyle: {
              type: i === 0 ? "solid" : "dashed",
              width: i === 0 ? 2.5 : 1.7,
            },
            data: v.nm.map((x, j) => [x, v.values[j]]),
          })),
        }}
      />
      {p.dates[t].values.every((v) => v === null) && (
        <p role="alert">
          Selected acquisition has no valid spectrum here. Choose another pixel
          or date.
        </p>
      )}
      <p>
        Points mark Sentinel-2 samples. Lines guide the eye. Scroll to zoom and
        drag to pan. Blank values are masked.
      </p>
      {refPoint && (
        <p>
          Reference at {coord(refPoint)} · high greenness on the later date,
          unverified in the field.
        </p>
      )}
      {p.emit ? (
        <p>
          NASA EMIT · {coord(p.emit)} · 60 m ·{" "}
          {p.emit.values.filter((v) => v != null).length} valid bands. Mask
          flags {p.emit.mask.slice(0, 5).join(" / ")}. Separate acquisition and
          footprint.
        </p>
      ) : (
        <p>
          {m.emit.available ? "Outside this EMIT footprint." : m.emit.status}
        </p>
      )}
    </section>
  );
}
// Fetching a new point or updating the map layer doesn't change the current spectrum.
export const Spectrum = memo(
  SpectrumView,
  ({ ws: a }, { ws: b }) =>
    a.m === b.m && a.p === b.p && a.refPoint === b.refPoint && a.t === b.t,
);
export function TemporalGraph({ ws }: { ws: Workspace }) {
  const { m } = ws;
  return (
    <section className="panel pad">
      <h3>Paired mean by observation</h3>
      <Graph
        id="history"
        options={{
          grid: { left: 48, top: 65, right: 20, bottom: 40 },
          xAxis: {
            ...axis,
            type: "category",
            data: m.dates.map((d) => day(d.time)),
          },
          yAxis: { ...axis, type: "value" },
          series: Object.keys(m.definitions).map((k) => ({
            name: k,
            type: "bar",
            data: m.dates.map((d) => d.paired[k]),
          })),
        }}
      />
      <p>
        Both dates use the same screened pixels. The overview includes all
        eligible pixels for the selected date. Two dates cannot establish a
        long-term stress trend.
      </p>
    </section>
  );
}
