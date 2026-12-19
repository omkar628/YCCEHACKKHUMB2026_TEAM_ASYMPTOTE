export type Coord = { lat: number; lon: number };
export type Value = number | null;
export type DateInfo = {
  id: string;
  time: string;
  satellite: string;
  orbit: string;
  nm: number[];
  ha: number;
  cloud: number;
  masked: number;
  legacy: boolean;
  lowHa: number;
  paired: Record<string, Value>;
  means: Record<string, Value>;
};
export type Region = { name: string; key: string; bounds: number[] };
export type Meta = Region & {
  version: string;
  dates: DateInfo[];
  bands: string[];
  native: number[];
  shape: number[];
  area: number;
  total: number;
  ha: number[];
  counts: number[];
  gap: number;
  reference: Coord | null;
  labels: string[];
  weights: Record<string, number>;
  thresholds: number[];
  colors: string[];
  definitions: Record<string, string[]>;
  ranges: Record<string, number[]>;
  ramp: string[];
  diff: string[];
  points: (Coord & { level: number; score: number })[];
  persistent: number;
  cover: boolean;
  quality: string;
  change: Record<string, { mean: Value; up: number; down: number }>;
  emit: {
    available: boolean;
    status: string;
    candidates?: string[];
    time?: string;
    id?: string;
    nm: number[];
    usable: number;
  };
  index_ms: number;
  prepare_s: number;
  ingestion?: { query_s: number; ingest_s: number };
};
export type Sample = Coord & {
  dates: {
    scl: number;
    mask: string;
    valid: boolean;
    indices: Record<string, Value>;
    values: Value[];
  }[];
  level: number;
  angle: Value;
  label: string;
  quality: string;
  score: Value;
  crop: boolean | null;
  evidence: Record<string, Value>;
  delta: Record<string, Value>;
  persistent: boolean;
  emit:
    | null
    | (Coord & {
        id: string;
        time: string;
        values: Value[];
        uncertainty: Value[];
        mask: Value[];
      });
};
export type Report = { id: string; created: string; focus: string };
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch("/api/" + path, init);
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw Error(
      typeof error?.detail === "string"
        ? error.detail
        : "Request failed (" + response.status + "). Check the local API.",
    );
  }
  return response.json();
}
// Reuse formatters across the inspector, band selector and both curves.
const formats = new Map<number, Intl.NumberFormat>();
export function num(n: Value | undefined, d = 2) {
  if (n == null) return "—";
  let fmt = formats.get(d);
  if (!fmt) {
    fmt = new Intl.NumberFormat("en-US", {
      maximumFractionDigits: d,
      minimumFractionDigits: d,
    });
    formats.set(d, fmt);
  }
  return fmt.format(n);
}
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export const day = (s: string) => dateFormat.format(new Date(s));
export const coord = (p: Coord) =>
  p.lat.toFixed(5) + "°, " + p.lon.toFixed(5) + "°";
export const img = (m: Meta, t: number) =>
  "/api/preview/" + m.key + "/" + t + "?v=" + m.version;
export type Workspace = {
  m: Meta;
  t: number;
  setT: (n: number) => void;
  p: Sample | null;
  refPoint: Sample | null;
  pick: (pt: Coord) => void;
  layer: string;
  setLayer: (s: string) => void;
  go: (s: number) => void;
  waiting: boolean;
  explicitSelection: boolean;
  adviceLanguage: "en" | "mr";
  setAdviceLanguage: (language: "en" | "mr") => void;
};
