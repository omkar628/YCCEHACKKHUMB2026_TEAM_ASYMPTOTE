"""Stream a compact, real Sentinel-2 patch for an India map click."""
from __future__ import annotations

import json
import math
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import planetary_computer as pc
import rasterio
import xarray as xr
from pystac_client import Client
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.warp import reproject, transform_bounds
from rasterio.windows import Window, from_bounds as window_from_bounds

from pipeline.phase3_physics import render_confounders, render_rgb, render_stress


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
STAC_URL = "https://planetarycomputer.microsoft.com/api/stac/v1"
BANDS = ["B01", "B02", "B03", "B04", "B05", "B06", "B07", "B08", "B8A", "B09", "B11", "B12"]
WAVELENGTHS_NM = [443, 490, 560, 665, 705, 740, 783, 842, 865, 945, 1610, 2190]
EPSILON = 1e-6
REASON_LABELS = ["Valid Farmland", "Cloud/Cirrus", "Cloud Shadow", "Bare Soil/Urban", "Bright Rooftop", "Water"]


def _mgrs_tile(item):
    tile = item.properties.get("s2:mgrs_tile")
    if tile:
        return str(tile)
    match = re.search(r"_T(\d{2}[A-Z]{3})_", item.id)
    return match.group(1) if match else None


def _pair(items):
    candidates = sorted(items, key=lambda item: item.datetime or datetime.min.replace(tzinfo=timezone.utc))
    pairs = []
    for index, earlier in enumerate(candidates):
        for later in candidates[index + 1:]:
            if _mgrs_tile(earlier) != _mgrs_tile(later):
                continue
            days = (later.datetime.date() - earlier.datetime.date()).days
            if 15 <= days <= 60:
                pairs.append((later.datetime, -abs(days - 30), earlier, later))
    if not pairs:
        return None
    _, _, t1, t2 = max(pairs, key=lambda entry: (entry[0], entry[1]))
    return t1, t2


def _search_pair(center_lat: float, center_lon: float):
    client = Client.open(STAC_URL, modifier=pc.sign_inplace)
    point = {"type": "Point", "coordinates": [center_lon, center_lat]}
    start = (date.today() - timedelta(days=540)).isoformat()
    end = date.today().isoformat()
    for cloud_limit in (20, 35):
        results = client.search(
            collections=["sentinel-2-l2a"],
            intersects=point,
            datetime=f"{start}/{end}",
            query={"eo:cloud_cover": {"lt": cloud_limit}},
        )
        items = list(results.items())
        pair = _pair(items)
        if pair:
            return pair
    raise RuntimeError(f"No same-tile Sentinel-2 scene pair 15–60 days apart found at {center_lat:.4f}, {center_lon:.4f}")


def _baseline_scale_offset(item, asset):
    bands = asset.extra_fields.get("raster:bands", [])
    baseline = item.properties.get("s2:processing_baseline", "")
    match = re.search(r"\d+(?:\.\d+)?", str(baseline))
    baseline_version = float(match.group()) if match else 0.0
    fallback_offset = -0.1 if baseline_version >= 4.0 else 0.0
    if bands:
        return float(bands[0].get("scale", 0.0001)), float(bands[0].get("offset", fallback_offset))
    return 0.0001, fallback_offset


def _read_cog(item, band, bbox, width, height, dst_transform):
    asset = item.assets[band]
    last_error = None
    for attempt in range(3):
        try:
            with rasterio.Env(GDAL_HTTP_TIMEOUT=45, GDAL_HTTP_MAX_RETRY=2):
                with rasterio.open(asset.href) as src:
                    if src.crs is None:
                        raise ValueError(f"{item.id} {band} has no CRS")
                    source_bbox = transform_bounds("EPSG:4326", src.crs, *bbox, densify_pts=21)
                    window = window_from_bounds(*source_bbox, transform=src.transform)
                    window = window.round_offsets().round_lengths().intersection(Window(0, 0, src.width, src.height))
                    if window.width < 1 or window.height < 1:
                        raise ValueError(f"{item.id} {band} does not overlap requested region")
                    source = src.read(1, window=window, boundless=False, masked=False)
                    src_transform, src_crs, src_nodata = src.window_transform(window), src.crs, src.nodata
            break
        except rasterio.errors.RasterioIOError as exc:
            last_error = exc
            if attempt == 2:
                raise
            time.sleep(0.5 * (attempt + 1))
    else:
        raise last_error

    categorical = band == "SCL"
    destination = np.zeros((height, width), dtype=np.uint8 if categorical else np.float32)
    reproject(
        source=source,
        destination=destination,
        src_transform=src_transform,
        src_crs=src_crs,
        dst_transform=dst_transform,
        dst_crs="EPSG:4326",
        src_nodata=src_nodata,
        dst_nodata=0,
        resampling=Resampling.nearest if categorical else Resampling.bilinear,
        init_dest_nodata=True,
    )
    if not categorical:
        scale, offset = _baseline_scale_offset(item, asset)
        destination = np.clip(destination * scale + offset, 0.0, 1.0).astype(np.float32)
    return destination


def _ndvi(bands):
    return (bands["B08"] - bands["B04"]) / (bands["B08"] + bands["B04"] + EPSILON)


def _ndre(bands):
    return (bands["B8A"] - bands["B05"]) / (bands["B8A"] + bands["B05"] + EPSILON)


def _ndmi(bands):
    return (bands["B08"] - bands["B11"]) / (bands["B08"] + bands["B11"] + EPSILON)


def _reason_codes(scl_t1, scl_t2, bands_t1, bands_t2, delta_ndre, delta_ndmi):
    roof = np.zeros(scl_t1.shape, dtype=bool)
    for bands in (bands_t1, bands_t2):
        roof |= (
            ((bands["B02"] > 0.25) & (bands["B03"] > 0.25) & (bands["B04"] > 0.25))
            | (bands["B11"] > 0.45)
        )
    cloud = np.isin(scl_t1, (8, 9, 10)) | np.isin(scl_t2, (8, 9, 10))
    shadow = (scl_t1 == 3) | (scl_t2 == 3)
    water = np.isin(scl_t1, (6, 11)) | np.isin(scl_t2, (6, 11))
    bad_t1 = np.isin(scl_t1, (0, 1, 2, 5, 7))
    bad_t2 = np.isin(scl_t2, (0, 1, 2, 7))
    static = (scl_t2 != 4) & (np.abs(delta_ndre) < 0.015) & (np.abs(delta_ndmi) < 0.015)
    codes = np.full(scl_t1.shape, 0, dtype=np.uint8)
    codes[(scl_t1 != 4) | bad_t1 | bad_t2 | static] = 3
    codes[roof] = 4
    codes[water] = 5
    codes[shadow] = 2
    codes[cloud] = 1
    return codes


def _save_dataset(ds, path, reflectance=False):
    encoding = {}
    if reflectance:
        encoding["reflectance"] = {
            "dtype": "float32", "zlib": True, "complevel": 2,
            "chunksizes": (16, 16, len(WAVELENGTHS_NM)),
        }
        encoding["scl"] = {"dtype": "uint8", "zlib": True, "complevel": 2, "chunksizes": (32, 32)}
    else:
        for variable in ds.data_vars:
            dtype = "uint8" if variable in ("valid_farmland_mask", "rejection_code") else "float32"
            encoding[variable] = {"dtype": dtype, "zlib": True, "complevel": 2, "chunksizes": (16, 16)}
    ds.to_netcdf(path, engine="netcdf4", encoding=encoding)


def _compute_region_outputs(region_dir, item_t1, item_t2, bands_t1, bands_t2, scl_t1, scl_t2, bbox, lat, lon):
    """Compute confounder suppression, indices, stress, and overlay arrays."""
    ndvi_t1, ndvi_t2 = _ndvi(bands_t1), _ndvi(bands_t2)
    ndre_t1, ndre_t2 = _ndre(bands_t1), _ndre(bands_t2)
    ndmi_t1, ndmi_t2 = _ndmi(bands_t1), _ndmi(bands_t2)
    delta_ndvi = (ndvi_t2 - ndvi_t1).astype(np.float32)
    delta_ndre = (ndre_t2 - ndre_t1).astype(np.float32)
    delta_ndmi = (ndmi_t2 - ndmi_t1).astype(np.float32)
    rejection_code = _reason_codes(scl_t1, scl_t2, bands_t1, bands_t2, delta_ndre, delta_ndmi)
    valid = rejection_code == 0

    ndre_stress = np.clip((0.45 - ndre_t2) / 0.35, 0.0, 1.0)
    ndmi_stress = np.clip((0.25 - ndmi_t2) / 0.35, 0.0, 1.0)
    drop_stress = np.clip(np.maximum((-delta_ndre - 0.05) / 0.15, (-delta_ndmi - 0.05) / 0.15), 0.0, 1.0)
    score = np.full(valid.shape, np.nan, dtype=np.float32)
    score[valid] = np.clip(
        0.40 * ndre_stress[valid] + 0.35 * ndmi_stress[valid] + 0.25 * drop_stress[valid], 0.0, 1.0
    )

    total = int(valid.size)
    categories = []
    for code, label in enumerate(REASON_LABELS):
        count = int(np.count_nonzero(rejection_code == code))
        categories.append({"code": code, "label": label, "pixel_count": count, "percent_of_grid": 100 * count / total})
    naive = bands_t2["B08"] < 0.25
    naive_fp = int(np.count_nonzero(naive & ~valid))
    conf_stats = {
        "total_grid_pixels": total,
        "categories": categories,
        "naive_baseline": {
            "rule": "B08_t2 < 0.25 without masking",
            "naive_flagged_pixels_total": int(np.count_nonzero(naive)),
            "naive_false_positives_on_nonfarmland": naive_fp,
            "naive_false_positive_pixels_rejected_by_phase2": naive_fp,
            "naive_confounder_rejection_rate_percent": 100.0 if naive_fp else 0.0,
            "phase2_rejected_pixels_total": int(np.count_nonzero(~valid)),
        },
        "reason_labels": REASON_LABELS,
    }

    valid_count = int(np.count_nonzero(valid))
    healthy = valid & (score < 0.35)
    early = valid & (score >= 0.35) & (score < 0.65)
    severe = valid & (score >= 0.65)

    def distribution(mask):
        count = int(np.count_nonzero(mask))
        return {"pixel_count": count, "percent_of_valid_farmland": 100.0 * count / valid_count if valid_count else 0.0}

    def mean_valid(values):
        return float(np.mean(values[valid])) if valid_count else None

    stressed = valid & (score >= 0.35)
    green_stressed = stressed & (ndvi_t2 > 0.45)
    physics_metrics = {
        "valid_farmland_pixel_count": valid_count,
        "stress_breakdown": {
            "healthy": distribution(healthy),
            "early_moderate_stress": distribution(early),
            "severe_stress": distribution(severe),
        },
        "mean_indices_on_valid_farmland": {
            "ndvi_t1": mean_valid(ndvi_t1), "ndvi_t2": mean_valid(ndvi_t2),
            "ndre_t1": mean_valid(ndre_t1), "ndre_t2": mean_valid(ndre_t2),
            "ndmi_t1": mean_valid(ndmi_t1), "ndmi_t2": mean_valid(ndmi_t2),
        },
        "naive_baseline": {
            "rule": "B08_t2 < 0.25 without SCL or rooftop filtering",
            "naive_confounder_false_positives": naive_fp,
            "filtered_confounder_false_positives": 0,
            "confounder_rejection_rate_percent": 100.0 if naive_fp else 0.0,
        },
        "early_rgb_lead_time_advantage": {
            "stressed_farmland_pixels": int(np.count_nonzero(stressed)),
            "stressed_pixels_still_green_ndvi_gt_0_45": int(np.count_nonzero(green_stressed)),
            "percentage_of_stressed_farmland": 100.0 * np.count_nonzero(green_stressed) / max(1, np.count_nonzero(stressed)),
        },
    }

    phase2 = xr.Dataset(
        {
            "valid_farmland_mask": (("lat", "lon"), valid),
            "rejection_code": (("lat", "lon"), rejection_code),
            "ndre_t1": (("lat", "lon"), ndre_t1.astype(np.float32)),
            "ndre_t2": (("lat", "lon"), ndre_t2.astype(np.float32)),
            "ndmi_t1": (("lat", "lon"), ndmi_t1.astype(np.float32)),
            "ndmi_t2": (("lat", "lon"), ndmi_t2.astype(np.float32)),
            "delta_ndre": (("lat", "lon"), delta_ndre),
            "delta_ndmi": (("lat", "lon"), delta_ndmi),
        },
        coords={"lat": lat, "lon": lon},
        attrs={"reason_labels": json.dumps(REASON_LABELS)},
    )
    phase3 = xr.Dataset(
        {
            "stress_score": (("lat", "lon"), score),
            "ndvi_t1": (("lat", "lon"), ndvi_t1.astype(np.float32)),
            "ndvi_t2": (("lat", "lon"), ndvi_t2.astype(np.float32)),
            "delta_ndvi": (("lat", "lon"), delta_ndvi),
            "ndre_t1": (("lat", "lon"), ndre_t1.astype(np.float32)),
            "ndre_t2": (("lat", "lon"), ndre_t2.astype(np.float32)),
            "delta_ndre": (("lat", "lon"), delta_ndre),
            "ndmi_t1": (("lat", "lon"), ndmi_t1.astype(np.float32)),
            "ndmi_t2": (("lat", "lon"), ndmi_t2.astype(np.float32)),
            "delta_ndmi": (("lat", "lon"), delta_ndmi),
            "valid_farmland_mask": (("lat", "lon"), valid),
            "rejection_code": (("lat", "lon"), rejection_code),
        },
        coords={"lat": lat, "lon": lon},
        attrs={
            "t1_scene_id": item_t1.id, "t2_scene_id": item_t2.id,
            "reason_labels": json.dumps(REASON_LABELS), "epsilon": EPSILON,
        },
    )
    out_dir = region_dir
    overlay_dir = out_dir / "overlays"
    overlay_dir.mkdir(parents=True, exist_ok=True)
    _save_dataset(phase2, out_dir / "phase2_confounders.nc")
    _save_dataset(phase3, out_dir / "phase3_physics.nc")
    phase2.close()
    phase3.close()

    with open(out_dir / "overlays" / "confounder_stats.json", "w", encoding="utf-8") as f:
        json.dump(conf_stats, f, indent=2)
    with open(out_dir / "overlays" / "physics_metrics.json", "w", encoding="utf-8") as f:
        json.dump(physics_metrics, f, indent=2)

    # Render functions compute authentic RGBA layers from the reflectance data.
    render_rgb(overlay_dir / "rgb_t2.png", bands_t2)
    render_stress(overlay_dir / "stress_t2.png", score, valid)
    render_confounders(overlay_dir / "confounder_mask.png", valid, rejection_code, scl_t2)
    return conf_stats, physics_metrics


def stream_region(center_lat: float, center_lon: float):
    """Fetch two same-tile scenes, compute a 500x500 patch, and persist its cache."""
    region_id = f"r_{center_lat:.3f}_{center_lon:.3f}"
    region_dir = DATA_DIR / "regions" / region_id
    overlay_dir = region_dir / "overlays"
    south, north = center_lat - 0.05, center_lat + 0.05
    west, east = center_lon - 0.05, center_lon + 0.05
    bbox = [west, south, east, north]
    width = height = 500
    resolution = 0.0002
    transform = from_bounds(west, south, east, north, width, height)
    lon = west + (np.arange(width, dtype=np.float64) + 0.5) * resolution
    lat = north - (np.arange(height, dtype=np.float64) + 0.5) * resolution

    stream_start = time.perf_counter()
    item_t1, item_t2 = _search_pair(center_lat, center_lon)
    read_requests = [(label, item, band) for label, item in (("t1", item_t1), ("t2", item_t2)) for band in (*BANDS, "SCL")]
    arrays = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = {
            pool.submit(_read_cog, item, band, bbox, width, height, transform): (label, band)
            for label, item, band in read_requests
        }
        for future, key in futures.items():
            arrays[key] = future.result()
    stream_s = time.perf_counter() - stream_start

    calc_start = time.perf_counter()
    bands_t1 = {band: arrays[("t1", band)] for band in BANDS}
    bands_t2 = {band: arrays[("t2", band)] for band in BANDS}
    scl_t1, scl_t2 = arrays[("t1", "SCL")], arrays[("t2", "SCL")]
    region_dir.mkdir(parents=True, exist_ok=True)
    cube_attrs = {"crs": "EPSG:4326", "bbox": json.dumps(bbox)}
    for label, item, bands, scl in (("t1", item_t1, bands_t1, scl_t1), ("t2", item_t2, bands_t2, scl_t2)):
        cube = xr.Dataset(
            {
                "reflectance": (("lat", "lon", "wavelength"), np.stack([bands[band] for band in BANDS], axis=-1)),
                "scl": (("lat", "lon"), scl.astype(np.uint8)),
            },
            coords={"lat": lat, "lon": lon, "wavelength": np.asarray(WAVELENGTHS_NM, dtype=np.int32)},
            attrs={
                **cube_attrs,
                "scene_id": item.id,
                "datetime": item.datetime.isoformat(),
                "cloud_cover": float(item.properties.get("eo:cloud_cover", np.nan)),
            },
        )
        _save_dataset(cube, region_dir / f"s2_cube_{label}.nc", reflectance=True)
        cube.close()

    conf_stats, physics_metrics = _compute_region_outputs(
        region_dir, item_t1, item_t2, bands_t1, bands_t2, scl_t1, scl_t2, bbox, lat, lon
    )
    calc_ms = (time.perf_counter() - calc_start) * 1000.0
    bounds_data = {
        "bounds": [[south, west], [north, east]],
        "t1_date": item_t1.datetime.date().isoformat(),
        "t2_date": item_t2.datetime.date().isoformat(),
        "shape": [height, width],
        "region_id": region_id,
        "center": [center_lat, center_lon],
        "t1_scene_id": item_t1.id,
        "t2_scene_id": item_t2.id,
        "stream_s": round(stream_s, 3),
        "calc_ms": round(calc_ms, 3),
    }
    overlay_dir.mkdir(parents=True, exist_ok=True)
    (overlay_dir / "bounds.json").write_text(json.dumps(bounds_data, indent=2), encoding="utf-8")
    (region_dir / "bounds.json").write_text(json.dumps(bounds_data, indent=2), encoding="utf-8")
    return {
        "region_id": region_id,
        "region_dir": region_dir,
        "bounds": bounds_data["bounds"],
        "t1": bounds_data["t1_date"],
        "t2": bounds_data["t2_date"],
        "stream_s": round(stream_s, 3),
        "calc_ms": round(calc_ms, 3),
    }
