import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Crosshair, Expand, Eye, ScanLine } from "lucide-react";
import { coord, day, num, type Workspace } from "./data";
export function MapPanel({ ws }: { ws: Workspace }) {
  const { m, p, layer, t, setLayer, setT, pick, waiting } = ws;
  const div = useRef<HTMLDivElement>(null),
    map = useRef<maplibregl.Map | null>(null),
    marker = useRef<maplibregl.Marker | null>(null);
  const [opacity, setOpacity] = useState(0.92),
    [ready, readySet] = useState(false),
    [loading, busy] = useState(true),
    [error, err] = useState("");
  const [coords, setCoords] = useState("Click to inspect");
  const [w, s, e, n] = m.bounds;
  const bounds: maplibregl.LngLatBoundsLike = [
    [w, s],
    [e, n],
  ];
  const paired =
    layer.startsWith("delta") || layer === "persistent" || layer === "stress";
  const isEmit = layer === "emit",
    key = layer.replace("delta", "");
  const idx = Object.keys(m.definitions);
  const scale = layer.startsWith("delta") ? [-0.25, 0.25] : m.ranges[key];
  const palette = layer.startsWith("delta") ? m.diff : m.ramp;
  const pickRef = useRef(pick);
  pickRef.current = pick;
  useEffect(() => {
    const started = performance.now();
    let g: maplibregl.Map;
    try {
      g = new maplibregl.Map({
        container: div.current!,
        style: {
          version: 8,
          sources: {},
          layers: [
            {
              id: "night",
              type: "background",
              paint: { "background-color": "#081520" },
            },
          ],
        },
        bounds,
        fitBoundsOptions: { padding: 30 },
        attributionControl: false,
        maxZoom: 18,
        renderWorldCopies: false,
        dragRotate: false,
      });
    } catch {
      err(
        "WebGL unavailable. Enable hardware acceleration to open the interactive map.",
      );
      busy(false);
      return;
    }
    map.current = g;
    g.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right",
    );
    g.on("error", () => {
      err("A local raster tile failed to load. Reopen the map to retry.");
      busy(false);
    });
    g.on("load", () => {
      g.addSource("aoi", {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [w, n],
                [e, n],
                [e, s],
                [w, s],
                [w, n],
              ],
            ],
          },
        },
      });
      g.addLayer({
        id: "edge",
        source: "aoi",
        type: "line",
        paint: {
          "line-color": "#5af2d7",
          "line-width": 1.2,
          "line-dasharray": [6, 4],
        },
      });
      readySet(true);
    });
    g.on("idle", () => {
      if (g.getSource("base")) {
        busy(false);
        if (!div.current?.dataset.ms && div.current)
          div.current.dataset.ms = String(performance.now() - started);
      }
    });
    g.on("mousemove", (event) =>
      setCoords(coord({ lat: event.lngLat.lat, lon: event.lngLat.lng })),
    );
    const inspect = (lat: number, lon: number) => {
      if (lon < w || lon >= e || lat <= s || lat > n) {
        err(
          "Outside the study area. Select a point inside the dashed boundary.",
        );
        return;
      }
      err("");
      pickRef.current({ lat, lon });
    };
    g.on("click", ({ lngLat: v }) => inspect(v.lat, v.lng));
    const select = (event: KeyboardEvent) => {
      if (event.key === "Enter") inspect(g.getCenter().lat, g.getCenter().lng);
    };
    g.getCanvas().addEventListener("keydown", select);
    const obs = new ResizeObserver(() => g.resize());
    obs.observe(div.current!);
    return () => {
      obs.disconnect();
      marker.current?.remove();
      marker.current = null;
      g.remove();
      map.current = null;
    };
  }, [m.key]);
  useEffect(() => {
    const g = map.current;
    if (!g || !ready) return;
    busy(true);
    err("");
    for (const id of ["overlay", "base"]) {
      if (g.getLayer(id)) g.removeLayer(id);
      if (g.getSource(id)) g.removeSource(id);
    }
    const add = (id: string, name: string, alpha: number) => {
      g.addSource(id, {
        type: "raster",
        tiles: [
          location.origin +
            "/api/tiles/" +
            m.key +
            "/" +
            name +
            "/" +
            (paired ? 1 : t) +
            "/{z}/{x}/{y}.png?v=" +
            m.version,
        ],
        tileSize: 256,
        bounds: m.bounds as [number, number, number, number],
        maxzoom: 14,
      });
      g.addLayer(
        {
          id,
          source: id,
          type: "raster",
          paint: {
            "raster-opacity": alpha,
            "raster-resampling": name === "rgb" ? "linear" : "nearest",
            "raster-fade-duration": 0,
          },
        },
        "edge",
      );
    };
    add("base", "rgb", layer === "rgb" ? opacity : 0.58);
    if (layer !== "rgb") add("overlay", layer, opacity);
  }, [ready, layer, t]);
  useEffect(() => {
    const g = map.current;
    const id = layer === "rgb" ? "base" : "overlay";
    if (g?.getLayer(id)) g.setPaintProperty(id, "raster-opacity", opacity);
  }, [opacity]);
  useEffect(() => {
    const g = map.current;
    if (!g || !p || !ready) return;
    if (marker.current) {
      marker.current.setLngLat([p.lon, p.lat]);
      return;
    }
    const el = document.createElement("div");
    el.className = "reticle";
    marker.current = new maplibregl.Marker({ element: el })
      .setLngLat([p.lon, p.lat])
      .addTo(g);
  }, [ready, p]);
  return (
    <div className="mapPanel panel">
      <div className="tools">
        <select
          aria-label="Satellite source"
          value={isEmit ? "emit" : "s2"}
          onChange={(e) => setLayer(e.target.value === "emit" ? "emit" : "rgb")}
        >
          <option value="s2">Sentinel-2 L2A</option>
          <option value="emit" disabled={!m.emit.available}>
            EMIT {m.emit.available ? "L2A" : "· unavailable"}
          </option>
        </select>
        {!isEmit && (
          <select
            aria-label="Map layer"
            value={layer}
            onChange={(e) => setLayer(e.target.value)}
          >
            <option value="rgb">True color</option>
            <option value="stress">Stress classes</option>
            {idx.map((k) => (
              <option key={k}>{k}</option>
            ))}
            <optgroup label="Paired change">
              {idx.map((k) => (
                <option key={k} value={"delta" + k}>
                  Δ {k}
                </option>
              ))}
              <option value="persistent">Persistent low vigor</option>
            </optgroup>
          </select>
        )}
        {paired ? (
          <small>{m.gap} day change</small>
        ) : isEmit ? (
          <small>{day(m.emit.time!)}</small>
        ) : (
          <select
            aria-label="Map date"
            value={t}
            onChange={(e) => setT(+e.target.value)}
          >
            {m.dates.map((a, i) => (
              <option key={i} value={i}>
                {day(a.time)}
              </option>
            ))}
          </select>
        )}
        <button
          className="icon"
          title="Fit study area"
          aria-label="Fit study area"
          onClick={() => map.current?.fitBounds(bounds, { padding: 30 })}
        >
          <Expand size={16} />
        </button>
      </div>
      <div className="mapbox">
        <div className="map" ref={div} />
        {(loading || waiting || error) && (
          <div role="status" className="mapmsg">
            {error || "Loading observation…"}
          </div>
        )}
        <div className="readout">
          <Crosshair size={14} />
          {coords}
        </div>
      </div>
      <div className="legend">
        {layer === "stress" ? (
          m.labels.slice(0, 4).map((v, i) => (
            <small key={v}>
              <i style={{ background: m.colors[i] }} />
              {v}
            </small>
          ))
        ) : scale ? (
          <>
            <span>{num(scale[0])}</span>
            <div
              className="ramp"
              style={{
                background:
                  "linear-gradient(90deg," +
                  (key === "MSI" ? [...palette].reverse() : palette).join(",") +
                  ")",
              }}
            />
            <span>{num(scale[1])}</span>
          </>
        ) : (
          <small>
            {layer === "persistent"
              ? "Orange · low NDVI and NDRE twice"
              : isEmit
                ? "EMIT true color · 60 m"
                : "Sentinel-2 · B04 / B03 / B02"}
          </small>
        )}
        <label>
          <Eye size={14} />
          <input
            aria-label="Layer opacity"
            type="range"
            min="0"
            max="1"
            step=".02"
            value={opacity}
            onChange={(e) => setOpacity(+e.target.value)}
          />
        </label>
      </div>
      <div className="fine">
        <ScanLine size={14} />{" "}
        {layer === "rgb"
          ? "Click imagery or press Enter at map center. Black marks missing coverage."
          : "Dim imagery shows excluded pixels. Black marks missing coverage."}{" "}
        {paired && m.dates.map((d) => day(d.time)).join(" → ")}
      </div>
    </div>
  );
}
