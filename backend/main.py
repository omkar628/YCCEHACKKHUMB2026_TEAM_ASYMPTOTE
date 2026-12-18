"""FastAPI service for the Sentinel-2 Spectral Microscope."""
from __future__ import annotations

import json
import math
import time
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
import xarray as xr
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
OVERLAYS_DIR = DATA_DIR / "overlays"
LAYER_NAMES = {"rgb_t2.png", "stress_t2.png", "confounder_mask.png"}
REASON_LABELS = [
    "Valid Farmland",
    "Cloud/Cirrus",
    "Cloud Shadow",
    "Bare Soil/Urban",
    "Bright Rooftop",
    "Water",
]
WAVELENGTHS_NM = [443, 490, 560, 665, 705, 740, 783, 842, 865, 945, 1610, 2190]
REGION_NAME = "Nagpur Agricultural Belt, Maharashtra"


def _scalar_at(da: xr.DataArray, lat: float, lon: float):
    selected = da.sel(lat=lat, lon=lon, method="nearest") if "lat" in da.dims else da
    value = selected.item()
    if isinstance(value, (float, np.floating)) and not math.isfinite(float(value)):
        return None
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating,)):
        return float(value)
    return value


def _band_curve(ds: xr.Dataset, lat: float, lon: float):
    values = ds["reflectance"].sel(lat=lat, lon=lon, method="nearest").values
    return [float(value) if np.isfinite(value) else None for value in values.tolist()]


def _build_hotspots(physics: xr.Dataset, valid_mask: np.ndarray, block_size: int = 50):
    """Rank coarse farm blocks by mean stressed-pixel score and choose a peak pixel."""
    score = physics["stress_score"].values
    height, width = score.shape
    blocks = []
    for row0 in range(0, height, block_size):
        row1 = min(row0 + block_size, height)
        for col0 in range(0, width, block_size):
            col1 = min(col0 + block_size, width)
            block_valid = valid_mask[row0:row1, col0:col1]
            block_score = score[row0:row1, col0:col1]
            stressed = block_valid & np.isfinite(block_score) & (block_score >= 0.35)
            if not np.any(stressed):
                continue
            mean_severity = float(np.mean(block_score[stressed]))
            local = np.where(stressed, block_score, -np.inf)
            local_row, local_col = np.unravel_index(int(np.argmax(local)), local.shape)
            row, col = row0 + local_row, col0 + local_col
            blocks.append((mean_severity, float(score[row, col]), row, col))

    blocks.sort(key=lambda entry: (entry[0], entry[1]), reverse=True)
    hotspots = []
    latitudes, longitudes = physics.lat.values, physics.lon.values
    for mean_severity, score_at_peak, row, col in blocks[:5]:
        hotspots.append({
            "lat": float(latitudes[row]),
            "lon": float(longitudes[col]),
            "severity_score": round(score_at_peak, 4),
            "ndre_t2": round(float(physics["ndre_t2"].values[row, col]), 4),
            "ndmi_t2": round(float(physics["ndmi_t2"].values[row, col]), 4),
            "delta_ndmi": round(float(physics["delta_ndmi"].values[row, col]), 4),
            "block_mean_stress": round(mean_severity, 4),
        })
    return hotspots


@asynccontextmanager
async def lifespan(app: FastAPI):
    t1 = xr.open_dataset(DATA_DIR / "s2_cube_t1.nc").load()
    t2 = xr.open_dataset(DATA_DIR / "s2_cube_t2.nc").load()
    physics = xr.open_dataset(DATA_DIR / "phase3_physics.nc").load()
    try:
        bounds_data = json.loads((OVERLAYS_DIR / "bounds.json").read_text(encoding="utf-8"))
        confounder_stats = json.loads((OVERLAYS_DIR / "confounder_stats.json").read_text(encoding="utf-8"))
        physics_metrics = json.loads((OVERLAYS_DIR / "physics_metrics.json").read_text(encoding="utf-8"))
        bounds = bounds_data["bounds"]
        valid_mask = physics["valid_farmland_mask"].values.astype(bool)
        hotspots = _build_hotspots(physics, valid_mask)

        app.state.t1 = t1
        app.state.t2 = t2
        app.state.physics = physics
        app.state.bounds_data = bounds_data
        app.state.bounds = bounds
        app.state.confounder_stats = confounder_stats
        app.state.physics_metrics = physics_metrics
        app.state.valid_mask = valid_mask
        app.state.hotspots = hotspots
        yield
    finally:
        t1.close()
        t2.close()
        physics.close()


app = FastAPI(title="Sentinel-2 Spectral Microscope API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/metadata")
async def metadata():
    return {
        "bounds": app.state.bounds,
        "t1": app.state.bounds_data["t1_date"],
        "t2": app.state.bounds_data["t2_date"],
        "region_name": REGION_NAME,
        "shape": [int(app.state.t2.sizes["lat"]), int(app.state.t2.sizes["lon"])],
        "layers": ["rgb_t2.png", "stress_t2.png", "confounder_mask.png"],
        "confounder_stats": app.state.confounder_stats,
        "physics_metrics": app.state.physics_metrics,
    }


@app.get("/layers/{layer_name}")
async def get_layer(layer_name: str):
    if layer_name not in LAYER_NAMES:
        raise HTTPException(status_code=404, detail="Unknown overlay layer")
    path = OVERLAYS_DIR / layer_name
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Overlay file not found")
    return FileResponse(path, media_type="image/png", filename=layer_name)


@app.get("/pixel")
async def pixel(
    lat: float = Query(..., description="Latitude in EPSG:4326"),
    lon: float = Query(..., description="Longitude in EPSG:4326"),
):
    t0 = time.perf_counter()
    (south, west), (north, east) = app.state.bounds
    if not (south <= lat <= north and west <= lon <= east):
        raise HTTPException(status_code=400, detail="Requested coordinate is outside the study area bounds")

    t1_ds, t2_ds, physics = app.state.t1, app.state.t2, app.state.physics
    selected_t1 = t1_ds.sel(lat=lat, lon=lon, method="nearest")
    selected_t2 = t2_ds.sel(lat=lat, lon=lon, method="nearest")
    selected_physics = physics.sel(lat=lat, lon=lon, method="nearest")
    rejection_code = int(selected_physics["rejection_code"].item())
    rejection_code = rejection_code if 0 <= rejection_code < len(REASON_LABELS) else 3
    status = REASON_LABELS[rejection_code]
    valid_farmland = bool(selected_physics["valid_farmland_mask"].item())
    is_confounder = not valid_farmland
    scl_class = int(selected_t2["scl"].item())

    ndvi_t1 = _scalar_at(selected_physics["ndvi_t1"], lat, lon)
    ndvi_t2 = _scalar_at(selected_physics["ndvi_t2"], lat, lon)
    ndre_t1 = _scalar_at(selected_physics["ndre_t1"], lat, lon)
    ndre_t2 = _scalar_at(selected_physics["ndre_t2"], lat, lon)
    ndmi_t1 = _scalar_at(selected_physics["ndmi_t1"], lat, lon)
    ndmi_t2 = _scalar_at(selected_physics["ndmi_t2"], lat, lon)
    raw_score = _scalar_at(selected_physics["stress_score"], lat, lon)
    severity_score = round(float(raw_score), 4) if valid_farmland and raw_score is not None else None

    if is_confounder:
        diagnosis = f"Confounder Rejected ({status}) — Excluded from crop stress analysis"
    elif severity_score >= 0.65:
        diagnosis = "Severe Water & Chlorophyll Stress (Sharp Red-Edge & SWIR drop detected)"
    elif severity_score >= 0.35:
        diagnosis = "Moderate-to-High Water & Chlorophyll Stress (Red-Edge & SWIR drop detected)"
    else:
        diagnosis = "Healthy Canopy (Stable Red-Edge chlorophyll and SWIR leaf moisture)"

    response = {
        "lat": lat,
        "lon": lon,
        "status": status,
        "is_confounder": is_confounder,
        "scl_class": scl_class,
        "wavelengths_nm": WAVELENGTHS_NM,
        "reflectance_t1": _band_curve(t1_ds, lat, lon),
        "reflectance_t2": _band_curve(t2_ds, lat, lon),
        "indices": {
            "ndvi_t1": ndvi_t1, "ndvi_t2": ndvi_t2,
            "ndre_t1": ndre_t1, "ndre_t2": ndre_t2,
            "ndmi_t1": ndmi_t1, "ndmi_t2": ndmi_t2,
        },
        "severity_score": severity_score,
        "diagnosis": diagnosis,
    }
    response["latency_ms"] = round((time.perf_counter() - t0) * 1000.0, 2)
    return response


@app.get("/brief")
async def brief():
    metrics = app.state.physics_metrics
    distribution = metrics["stress_breakdown"]
    valid_count = int(metrics["valid_farmland_pixel_count"])
    lat_spacing = float(np.median(np.abs(np.diff(app.state.t2.lat.values))))
    lon_spacing = float(np.median(np.abs(np.diff(app.state.t2.lon.values))))
    south, north = app.state.bounds[0][0], app.state.bounds[1][0]
    center_lat = (south + north) / 2.0
    km_per_degree = 111.32
    hectares_per_pixel = (
        (km_per_degree * lat_spacing)
        * (km_per_degree * math.cos(math.radians(center_lat)) * lon_spacing)
        * 100.0
    )
    total_area_ha = valid_count * hectares_per_pixel
    stress_distribution = {}
    for key in ("healthy", "early_moderate_stress", "severe_stress"):
        row = distribution[key]
        stress_distribution[key] = {
            "pixel_count": int(row["pixel_count"]),
            "percent": round(float(row["percent_of_valid_farmland"]), 2),
            "area_ha": round(int(row["pixel_count"]) * hectares_per_pixel, 1),
        }

    mean_indices = metrics["mean_indices_on_valid_farmland"]
    trend = {
        index: {
            "t1_mean": mean_indices[f"{index}_t1"],
            "t2_mean": mean_indices[f"{index}_t2"],
            "delta": round(mean_indices[f"{index}_t2"] - mean_indices[f"{index}_t1"], 4),
        }
        for index in ("ndvi", "ndre", "ndmi")
    }
    trend["early_rgb_stealth_percent"] = metrics["early_rgb_lead_time_advantage"]["percentage_of_stressed_farmland"]
    trend["confounder_false_positives_rejected"] = metrics["naive_baseline"]["naive_confounder_false_positives"]

    recommendations = [
        f"Prioritize irrigation dispatch to the {stress_distribution['severe_stress']['area_ha']:.1f} ha in the severe stress class, focusing first on the highest SWIR moisture-deficit hotspots.",
        f"Inspect Red-Edge conditions and consider foliar or nitrogen checks across {stress_distribution['early_moderate_stress']['area_ha']:.1f} ha of early/moderate stress; {trend['early_rgb_stealth_percent']:.1f}% of stressed pixels still appear green by NDVI.",
        "Field-verify the five listed hotspot coordinates before dispatch, checking irrigation access, crop stage, and recent field operations.",
        "Use the confounder overlay to avoid sending field teams to masked cloud, water, rooftop, and non-crop pixels.",
    ]
    return {
        "region_name": REGION_NAME,
        "t1_date": app.state.bounds_data["t1_date"],
        "t2_date": app.state.bounds_data["t2_date"],
        "total_farmland_area_ha": round(total_area_ha, 1),
        "hectares_per_pixel": round(hectares_per_pixel, 5),
        "stress_distribution": stress_distribution,
        "temporal_trend": trend,
        "top_stressed_coordinates": app.state.hotspots,
        "recommendations": recommendations,
    }


def _self_test():
    # Starlette 0.36 passes `app=` to httpx.Client, removed in httpx 0.28.
    # Keep this compatibility shim local to the optional CLI self-test.
    import inspect
    import httpx

    if "app" not in inspect.signature(httpx.Client.__init__).parameters:
        original_init = httpx.Client.__init__

        def _httpx_compat_init(self, *args, app=None, **kwargs):
            return original_init(self, *args, **kwargs)

        httpx.Client.__init__ = _httpx_compat_init

    from fastapi.testclient import TestClient

    with TestClient(app) as client:
        metadata_response = client.get("/metadata")
        assert metadata_response.status_code == 200
        metadata_payload = metadata_response.json()
        print("/metadata sample:", json.dumps({key: metadata_payload[key] for key in ("t1", "t2", "shape", "layers")}, indent=2))

        layer_response = client.get("/layers/stress_t2.png")
        assert layer_response.status_code == 200 and layer_response.headers["content-type"].startswith("image/png")
        assert client.get("/layers/../../requirements.txt").status_code == 404

        brief_response = client.get("/brief")
        assert brief_response.status_code == 200
        print("/brief sample:", json.dumps(brief_response.json(), indent=2))

        (south, west), (north, east) = app.state.bounds
        rng = np.random.default_rng(2026)
        coords = [(float(rng.uniform(south, north)), float(rng.uniform(west, east))) for _ in range(50)]
        latencies = []
        sample = None
        for query_lat, query_lon in coords:
            result = client.get("/pixel", params={"lat": query_lat, "lon": query_lon})
            assert result.status_code == 200, result.text
            payload = result.json()
            assert len(payload["reflectance_t1"]) == 12 and len(payload["reflectance_t2"]) == 12
            assert payload["severity_score"] is None or 0.0 <= payload["severity_score"] <= 1.0
            latencies.append(payload["latency_ms"])
            sample = sample or payload
        assert max(latencies) < 50.0, f"/pixel max latency {max(latencies):.2f} ms exceeded 50 ms"
        assert client.get("/pixel", params={"lat": north + 1, "lon": east + 1}).status_code == 400
        print("/pixel sample:", json.dumps(sample, indent=2))
        print(f"/pixel latency across 50 queries: min={min(latencies):.2f} ms, median={np.median(latencies):.2f} ms, max={max(latencies):.2f} ms")
        print("Backend self-test passed: /metadata, /layers, /brief, and 50 /pixel queries.")


if __name__ == "__main__":
    _self_test()
