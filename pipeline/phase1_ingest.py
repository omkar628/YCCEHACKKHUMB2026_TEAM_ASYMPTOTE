"""Stream two Sentinel-2 L2A windows into aligned local NetCDF cubes."""
from __future__ import annotations

import json
import time
from datetime import date, datetime
from pathlib import Path
import re

import numpy as np
import planetary_computer as pc
import rasterio
import xarray as xr
from pystac_client import Client
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.warp import reproject
from rasterio.warp import transform_bounds
from rasterio.windows import from_bounds as window_from_bounds


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
OVERLAYS_DIR = DATA_DIR / "overlays"
STAC_URL = "https://planetarycomputer.microsoft.com/api/stac/v1"
BBOX = [78.85, 20.95, 79.15, 21.25]  # west, south, east, north
BANDS = ["B01", "B02", "B03", "B04", "B05", "B06", "B07", "B08", "B8A", "B09", "B11", "B12"]
WAVELENGTHS_NM = [443, 490, 560, 665, 705, 740, 783, 842, 865, 945, 1610, 2190]
RESOLUTION_DEG = 0.0002


def choose_scene_pair(items):
    """Choose the newest same-MGRS-tile pair separated by 15–45 days."""
    candidates = sorted(items, key=lambda item: item.datetime or datetime.min)
    pairs = []
    for i, earlier in enumerate(candidates):
        for later in candidates[i + 1 :]:
            earlier_tile = _mgrs_tile(earlier.id)
            later_tile = _mgrs_tile(later.id)
            if not earlier_tile or earlier_tile != later_tile:
                continue
            gap = (later.datetime.date() - earlier.datetime.date()).days
            if 15 <= gap <= 45:
                # Prefer the latest comparison scene, then dates near 30 days apart.
                pairs.append((later.datetime, -abs(gap - 30), earlier, later))
    if not pairs:
        available = ", ".join(f"{i.id} ({i.datetime.date()})" for i in candidates)
        raise RuntimeError("STAC returned no two low-cloud scenes 15–45 days apart. "
                           f"Found: {available or 'no scenes'}")
    _, _, t1, t2 = max(pairs, key=lambda p: (p[0], p[1]))
    return t1, t2


def _mgrs_tile(item_id):
    match = re.search(r"_T(\d{2}[A-Z]{3})_", item_id)
    return match.group(1) if match else None


def _processing_offset(item, asset):
    """Return (scale, offset) to convert stored DN to surface reflectance."""
    raster_bands = asset.extra_fields.get("raster:bands", [])
    baseline = item.properties.get("s2:processing_baseline") or item.properties.get("processing:software", "")
    match = re.search(r"\d+(?:\.\d+)?", str(baseline))
    baseline_number = float(match.group()) if match else 0.0
    if raster_bands and ("scale" in raster_bands[0] or "offset" in raster_bands[0]):
        scale = float(raster_bands[0].get("scale", 0.0001))
        offset = float(raster_bands[0].get("offset", -0.1 if baseline_number >= 4.0 else 0.0))
        return scale, offset
    return 0.0001, (-0.1 if baseline_number >= 4.0 else 0.0)


def _read_aligned_window(item, key, width, height, dst_transform, categorical=False):
    print(f"  {item.id}: reading {key}", flush=True)
    asset = item.assets[key]
    # Signed COG URLs and rasterio window reads preserve remote range streaming.
    last_error = None
    for attempt in range(3):
        try:
            with rasterio.Env(GDAL_HTTP_TIMEOUT=30, GDAL_HTTP_MAX_RETRY=2):
                with rasterio.open(asset.href) as src:
                    if src.crs is None:
                        raise ValueError(f"Asset {key} for {item.id} has no CRS")
                    source_bounds = transform_bounds("EPSG:4326", src.crs, *BBOX, densify_pts=21)
                    src_window = window_from_bounds(*source_bounds, transform=src.transform)
                    src_window = src_window.round_offsets().round_lengths()
                    src_window = src_window.intersection(rasterio.windows.Window(0, 0, src.width, src.height))
                    if src_window.width <= 0 or src_window.height <= 0:
                        raise ValueError(f"Asset {key} for {item.id} does not overlap requested bbox")
                    data = src.read(1, window=src_window, boundless=False, masked=False)
                    src_transform = src.window_transform(src_window)
                    src_crs, src_nodata = src.crs, src.nodata
            break
        except rasterio.errors.RasterioIOError as exc:
            last_error = exc
            if attempt == 2:
                raise
            print(f"  retrying {key} after remote COG read error: {exc}", flush=True)
            time.sleep(1.0)
    else:
        raise last_error
    out = np.zeros((height, width), dtype=np.uint8 if categorical else np.float32)
    reproject(
        source=data,
        destination=out,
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
        scale, offset = _processing_offset(item, asset)
        out = np.clip(out * scale + offset, 0.0, 1.0).astype(np.float32)
    return out


def load_cube(item, width, height, dst_transform, lat, lon):
    bands = np.stack([
        _read_aligned_window(item, band, width, height, dst_transform) for band in BANDS
    ], axis=-1)
    scl = _read_aligned_window(item, "SCL", width, height, dst_transform, categorical=True)
    ds = xr.Dataset(
        {
            "reflectance": (("lat", "lon", "wavelength"), bands),
            "scl": (("lat", "lon"), scl.astype(np.uint8)),
        },
        coords={"lat": lat, "lon": lon, "wavelength": np.asarray(WAVELENGTHS_NM, dtype=np.int32)},
        attrs={
            "scene_id": item.id,
            "datetime": item.datetime.isoformat(),
            "cloud_cover": float(item.properties.get("eo:cloud_cover", np.nan)),
            "crs": "EPSG:4326",
            "bbox": json.dumps(BBOX),
        },
    )
    return ds


def main():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    OVERLAYS_DIR.mkdir(parents=True, exist_ok=True)
    today = date.today().isoformat()
    start = f"{date.today().year}-08-01"
    client = Client.open(STAC_URL, modifier=pc.sign_inplace)
    search = client.search(
        collections=["sentinel-2-l2a"], bbox=BBOX,
        datetime=f"{start}/{today}", query={"eo:cloud_cover": {"lt": 15}},
    )
    items = list(search.items())
    print(f"Found {len(items)} low-cloud scenes from {start} through {today}", flush=True)
    t1, t2 = choose_scene_pair(items)
    print(f"T1 {t1.id} {t1.datetime.isoformat()} cloud={t1.properties.get('eo:cloud_cover')}%", flush=True)
    print(f"T2 {t2.id} {t2.datetime.isoformat()} cloud={t2.properties.get('eo:cloud_cover')}%", flush=True)

    west, south, east, north = BBOX
    width = int(round((east - west) / RESOLUTION_DEG))
    height = int(round((north - south) / RESOLUTION_DEG))
    transform = from_bounds(west, south, east, north, width, height)
    lon = west + (np.arange(width, dtype=np.float64) + 0.5) * RESOLUTION_DEG
    lat = north - (np.arange(height, dtype=np.float64) + 0.5) * RESOLUTION_DEG
    for item, label in ((t1, "t1"), (t2, "t2")):
        path = DATA_DIR / f"s2_cube_{label}.nc"
        if path.exists():
            with xr.open_dataset(path) as existing:
                if existing.attrs.get("scene_id") == item.id:
                    print(f"Reusing cached {path}", flush=True)
                    continue
        ds = load_cube(item, width, height, transform, lat, lon)
        ds.to_netcdf(path, engine="netcdf4", encoding={
            "reflectance": {"zlib": True, "complevel": 2, "dtype": "float32", "chunksizes": (32, 32, len(BANDS))},
            "scl": {"zlib": True, "complevel": 2, "dtype": "uint8", "chunksizes": (64, 64)},
        })
        ds.close()
        print(f"Wrote {path} ({height} x {width})", flush=True)

    bounds = {
        "bounds": [[south, west], [north, east]],
        "t1_date": t1.datetime.date().isoformat(),
        "t2_date": t2.datetime.date().isoformat(),
        "shape": [height, width],
    }
    (OVERLAYS_DIR / "bounds.json").write_text(json.dumps(bounds, indent=2), encoding="utf-8")

    # Reopen lazily and time the requested nearest-pixel selection.
    cached = xr.open_dataset(DATA_DIR / "s2_cube_t2.nc", chunks=None)
    started = time.perf_counter()
    pixel = cached["reflectance"].sel(lat=21.10, lon=79.00, method="nearest").values
    latency_ms = (time.perf_counter() - started) * 1000.0
    assert pixel.size == len(WAVELENGTHS_NM) and np.isfinite(pixel).all(), "Pixel query was empty or non-finite"
    assert np.all((pixel >= 0.0) & (pixel <= 1.0)), "Reflectance outside [0, 1]"
    print(f"Pixel query latency: {latency_ms:.3f} ms", flush=True)
    if latency_ms >= 50.0:
        raise AssertionError(f"Pixel query latency {latency_ms:.3f} ms did not meet <50 ms target")
    cached.close()


if __name__ == "__main__":
    main()
