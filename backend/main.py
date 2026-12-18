"""FastAPI service for the Sentinel-2 Spectral Microscope and India patch streamer."""
from __future__ import annotations

import asyncio
import json
import math
import re
import time
from collections import OrderedDict
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
import xarray as xr
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

try:
    from .region_streamer import stream_region
except ImportError:  # supports `python backend/main.py`
    from region_streamer import stream_region

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
REGIONS_DIR = DATA_DIR / "regions"
LAYER_NAMES = {"rgb_t2.png", "stress_t2.png", "confounder_mask.png"}
REASON_LABELS = ["Valid Farmland", "Cloud/Cirrus", "Cloud Shadow", "Bare Soil/Urban", "Bright Rooftop", "Water"]
WAVELENGTHS_NM = [443, 490, 560, 665, 705, 740, 783, 842, 865, 945, 1610, 2190]
REGION_NAME = "Nagpur Agricultural Belt, Maharashtra"
REGION_ID_PATTERN = re.compile(r"^(?:nagpur_default|r_-?\d+\.\d{3}_-?\d+\.\d{3})$")


def _build_hotspots(physics: xr.Dataset, block_size: int = 50):
    score = physics["stress_score"].values
    valid = physics["valid_farmland_mask"].values.astype(bool)
    h, w = score.shape
    blocks = []
    for r0 in range(0, h, block_size):
        for c0 in range(0, w, block_size):
            local_score = score[r0:r0 + block_size, c0:c0 + block_size]
            stressed = valid[r0:r0 + block_size, c0:c0 + block_size] & np.isfinite(local_score) & (local_score >= .35)
            if not stressed.any():
                continue
            mean = float(local_score[stressed].mean())
            peak = np.where(stressed, local_score, -np.inf)
            rr, cc = np.unravel_index(int(np.argmax(peak)), peak.shape)
            blocks.append((mean, r0 + rr, c0 + cc))
    blocks.sort(reverse=True)
    result = []
    for mean, row, col in blocks[:5]:
        result.append({
            "lat": float(physics.lat.values[row]), "lon": float(physics.lon.values[col]),
            "severity_score": round(float(score[row, col]), 4),
            "ndre_t2": round(float(physics.ndre_t2.values[row, col]), 4),
            "ndmi_t2": round(float(physics.ndmi_t2.values[row, col]), 4),
            "delta_ndmi": round(float(physics.delta_ndmi.values[row, col]), 4),
            "block_mean_stress": round(mean, 4),
        })
    return result


def _load_region(region_id: str, directory: Path, stream_s: float = 0.0):
    overlay_dir = directory / "overlays" if (directory / "overlays").is_dir() else directory
    datasets = [xr.open_dataset(directory / name).load() for name in ("s2_cube_t1.nc", "s2_cube_t2.nc", "phase3_physics.nc")]
    t1, t2, physics = datasets
    try:
        bounds_data = json.loads((overlay_dir / "bounds.json").read_text(encoding="utf-8"))
        conf_stats = json.loads((overlay_dir / "confounder_stats.json").read_text(encoding="utf-8"))
        metrics = json.loads((overlay_dir / "physics_metrics.json").read_text(encoding="utf-8"))
        return {
            "region_id": region_id, "directory": directory, "overlays": overlay_dir,
            "t1": t1, "t2": t2, "physics": physics, "bounds_data": bounds_data,
            "bounds": bounds_data["bounds"], "confounder_stats": conf_stats,
            "physics_metrics": metrics, "hotspots": _build_hotspots(physics),
            "stream_s": stream_s,
        }
    except Exception:
        for ds in datasets:
            ds.close()
        raise


def _close_region(region):
    for key in ("t1", "t2", "physics"):
        region[key].close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    nagpur = _load_region("nagpur_default", DATA_DIR)
    app.state.regions = OrderedDict([(nagpur["region_id"], nagpur)])
    app.state.active_region_id = "nagpur_default"
    app.state.scan_lock = asyncio.Lock()
    app.state.max_regions = 4
    yield
    for region in app.state.regions.values():
        _close_region(region)


app = FastAPI(title="Sentinel-2 Spectral Microscope API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


def _region(region_id: str | None = None):
    target = region_id or app.state.active_region_id
    if not REGION_ID_PATTERN.fullmatch(target):
        raise HTTPException(status_code=404, detail="Unknown region")
    regions = app.state.regions
    if target in regions:
        regions.move_to_end(target)
        return regions[target]
    directory = DATA_DIR if target == "nagpur_default" else REGIONS_DIR / target
    if not directory.is_dir():
        raise HTTPException(status_code=404, detail=f"Region cache not found: {target}")
    try:
        loaded = _load_region(target, directory)
    except (OSError, KeyError, ValueError) as exc:
        raise HTTPException(status_code=500, detail=f"Could not load cached region: {exc}") from exc
    regions[target] = loaded
    _trim_regions()
    return loaded


def _trim_regions():
    regions = app.state.regions
    while len(regions) > app.state.max_regions:
        key = next((k for k in regions if k != "nagpur_default" and k != app.state.active_region_id), None)
        if key is None:
            break
        _close_region(regions.pop(key))


def _activate(region):
    app.state.active_region_id = region["region_id"]
    app.state.regions.move_to_end(region["region_id"])
    _trim_regions()


def _covers(region, lat, lon):
    (south, west), (north, east) = region["bounds"]
    return south <= lat <= north and west <= lon <= east


def _cached_cover(lat, lon):
    default = _region("nagpur_default")
    if _covers(default, lat, lon):
        return default
    for region in reversed(app.state.regions.values()):
        if _covers(region, lat, lon):
            return region
    for path in REGIONS_DIR.glob("r_*") if REGIONS_DIR.exists() else ():
        if path.name in app.state.regions:
            continue
        try:
            bounds_file = path / "overlays" / "bounds.json"
            bounds_data = json.loads(bounds_file.read_text(encoding="utf-8"))
            (south, west), (north, east) = bounds_data["bounds"]
            if south <= lat <= north and west <= lon <= east:
                return _region(path.name)
        except (OSError, KeyError, ValueError, json.JSONDecodeError):
            continue
    return None


def _nearest_index(coords: np.ndarray, value: float) -> int:
    coords = np.asarray(coords)
    ascending = coords[0] <= coords[-1]
    search = coords if ascending else -coords
    needle = value if ascending else -value
    pos = int(np.searchsorted(search, needle))
    if pos <= 0:
        return 0
    if pos >= len(coords):
        return len(coords) - 1
    return pos - 1 if abs(coords[pos - 1] - value) <= abs(coords[pos] - value) else pos


def _pixel_payload(region, lat, lon, stream_s=0.0, calc_ms_override=None):
    t0 = time.perf_counter()
    t1, t2, physics = region["t1"], region["t2"], region["physics"]
    row, col = _nearest_index(t2.lat.values, lat), _nearest_index(t2.lon.values, lon)
    rejection = int(physics.rejection_code.values[row, col])
    rejection = rejection if 0 <= rejection < len(REASON_LABELS) else 3
    valid = bool(physics.valid_farmland_mask.values[row, col])
    scl = int(t2.scl.values[row, col])
    status = "Outside Orbital Swath" if scl == 0 else REASON_LABELS[rejection]
    score_raw = float(physics.stress_score.values[row, col])
    score = round(score_raw, 4) if valid and math.isfinite(score_raw) else None
    if scl == 0:
        diagnosis = "No Sentinel-2 observation covers this coordinate in the selected patch."
    elif not valid:
        diagnosis = f"Confounder Rejected ({status}) — Excluded from crop stress analysis"
    elif score >= .65:
        diagnosis = "Severe Water & Chlorophyll Stress (Sharp Red-Edge & SWIR drop detected)"
    elif score >= .35:
        diagnosis = "Moderate-to-High Water & Chlorophyll Stress (Red-Edge & SWIR drop detected)"
    else:
        diagnosis = "Healthy Canopy (Stable Red-Edge chlorophyll and SWIR leaf moisture)"
    curve1 = t1.reflectance.values[row, col, :]
    curve2 = t2.reflectance.values[row, col, :]
    result = {
        "lat": float(t2.lat.values[row]), "lon": float(t2.lon.values[col]),
        "status": status, "is_confounder": not valid, "scl_class": scl,
        "wavelengths_nm": WAVELENGTHS_NM,
        "reflectance_t1": [float(v) if math.isfinite(float(v)) else None for v in curve1],
        "reflectance_t2": [float(v) if math.isfinite(float(v)) else None for v in curve2],
        "indices": {name: (float(ds[name].values[row, col]) if math.isfinite(float(ds[name].values[row, col])) else None)
                    for name, ds in [("ndvi_t1", physics), ("ndvi_t2", physics), ("ndre_t1", physics), ("ndre_t2", physics), ("ndmi_t1", physics), ("ndmi_t2", physics)]},
        "severity_score": score, "diagnosis": diagnosis,
        "calc_ms": round((time.perf_counter() - t0) * 1000, 2) if calc_ms_override is None else round(calc_ms_override, 2),
        "stream_s": float(stream_s),
    }
    result["latency_ms"] = round((time.perf_counter() - t0) * 1000, 2)
    return result


def _brief_payload(region):
    metrics, t2 = region["physics_metrics"], region["t2"]
    distribution = metrics["stress_breakdown"]
    valid_count = int(metrics["valid_farmland_pixel_count"])
    lat_spacing = float(np.median(np.abs(np.diff(t2.lat.values))))
    lon_spacing = float(np.median(np.abs(np.diff(t2.lon.values))))
    mid_lat = sum(region["bounds"][0][0:1] + region["bounds"][1][0:1]) / 2
    ha_per_pixel = (111.32 * lat_spacing) * (111.32 * math.cos(math.radians(mid_lat)) * lon_spacing) * 100
    result = {}
    for key in ("healthy", "early_moderate_stress", "severe_stress"):
        row = distribution[key]
        result[key] = {"pixel_count": int(row["pixel_count"]), "percent": round(float(row["percent_of_valid_farmland"]), 2), "area_ha": round(int(row["pixel_count"]) * ha_per_pixel, 1)}
    means = metrics["mean_indices_on_valid_farmland"]
    trend = {}
    for name in ("ndvi", "ndre", "ndmi"):
        first, second = means[f"{name}_t1"], means[f"{name}_t2"]
        trend[name] = {"t1_mean": first, "t2_mean": second, "delta": round(second - first, 4) if first is not None and second is not None else None}
    trend["early_rgb_stealth_percent"] = metrics["early_rgb_lead_time_advantage"]["percentage_of_stressed_farmland"]
    trend["confounder_false_positives_rejected"] = metrics["naive_baseline"]["naive_confounder_false_positives"]
    total_ha = valid_count * ha_per_pixel
    recommendations = [
        f"Prioritize irrigation dispatch to {result['severe_stress']['area_ha']:.1f} ha of severe stress, starting with the highest SWIR moisture-deficit zones.",
        f"Check Red-Edge plots across {result['early_moderate_stress']['area_ha']:.1f} ha for nitrogen or foliar issues; {trend['early_rgb_stealth_percent']:.1f}% of stressed crops still appear green by NDVI.",
        "Field-verify the five ranked hotspot coordinates before dispatch, checking crop stage, water access, and recent field operations.",
    ]
    return {"region_id": region["region_id"], "region_name": REGION_NAME if region["region_id"] == "nagpur_default" else f"Sentinel-2 Patch {region['region_id']}",
            "t1_date": region["bounds_data"]["t1_date"], "t2_date": region["bounds_data"]["t2_date"],
            "total_farmland_area_ha": round(total_ha, 1), "hectares_per_pixel": round(ha_per_pixel, 5),
            "stress_distribution": result, "temporal_trend": trend,
            "top_stressed_coordinates": region["hotspots"], "recommendations": recommendations}


@app.get("/metadata")
async def metadata(region_id: str | None = None):
    region = _region(region_id)
    return {"region_id": region["region_id"], "bounds": region["bounds"], "t1": region["bounds_data"]["t1_date"], "t2": region["bounds_data"]["t2_date"],
            "region_name": REGION_NAME if region["region_id"] == "nagpur_default" else f"Sentinel-2 Patch {region['region_id']}",
            "shape": [int(region["t2"].sizes["lat"]), int(region["t2"].sizes["lon"])], "layers": sorted(LAYER_NAMES),
            "confounder_stats": region["confounder_stats"], "physics_metrics": region["physics_metrics"]}


@app.get("/layers/{layer_name}")
async def get_layer(layer_name: str, region_id: str | None = None):
    if layer_name not in LAYER_NAMES:
        raise HTTPException(status_code=404, detail="Unknown overlay layer")
    path = _region(region_id)["overlays"] / layer_name
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Overlay file not found")
    return FileResponse(path, media_type="image/png", filename=layer_name)


@app.get("/pixel")
async def pixel(lat: float = Query(...), lon: float = Query(...), region_id: str | None = None):
    t0 = time.perf_counter()
    region = _region(region_id)
    if not _covers(region, lat, lon):
        raise HTTPException(status_code=400, detail="Requested coordinate is outside the selected cached patch")
    payload = _pixel_payload(region, lat, lon, stream_s=0.0)
    payload["latency_ms"] = round((time.perf_counter() - t0) * 1000.0, 2)
    return payload


@app.get("/brief")
async def brief(region_id: str | None = None):
    return _brief_payload(_region(region_id))


@app.post("/scan")
async def scan(lat: float = Query(...), lon: float = Query(...)):
    if not (6.0 <= lat <= 37.5 and 68.0 <= lon <= 97.5):
        raise HTTPException(status_code=400, detail="Coordinate is outside India bounds (lat 6.0–37.5, lon 68.0–97.5)")
    async with app.state.scan_lock:
        region = _cached_cover(lat, lon)
        if region is not None:
            _activate(region)
            stream_s = 0.0
            calc_ms = 0.0
        else:
            try:
                result = await asyncio.to_thread(stream_region, lat, lon)
                region = _load_region(result["region_id"], result["region_dir"], result["stream_s"])
                app.state.regions[region["region_id"]] = region
                _activate(region)
                stream_s, calc_ms = result["stream_s"], result["calc_ms"]
            except Exception as exc:
                raise HTTPException(status_code=502, detail=f"Sentinel-2 patch stream failed: {exc}") from exc
    payload = _pixel_payload(region, lat, lon, stream_s=stream_s, calc_ms_override=calc_ms if calc_ms else None)
    return {**payload, "region_id": region["region_id"], "bounds": region["bounds"],
            "t1": region["bounds_data"]["t1_date"], "t2": region["bounds_data"]["t2_date"],
            "stream_s": stream_s, "calc_ms": calc_ms or payload["calc_ms"]}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.main:app", host="0.0.0.0", port=8000)
