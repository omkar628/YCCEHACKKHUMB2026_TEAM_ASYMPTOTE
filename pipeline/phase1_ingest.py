"""Stream two Sentinel-2 L2A windows into aligned local NetCDF cubes."""

from __future__ import annotations

import json
import time
from datetime import date, datetime, timedelta
import argparse, os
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

STAC_URL = "https://planetarycomputer.microsoft.com/api/stac/v1"
BBOX = [78.85, 20.95, 79.15, 21.25]  # west, south, east, north
BANDS = [
    "B01",
    "B02",
    "B03",
    "B04",
    "B05",
    "B06",
    "B07",
    "B08",
    "B8A",
    "B09",
    "B11",
    "B12",
]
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
                pairs.append(
                    (
                        earlier.id.split("_")[3] == later.id.split("_")[3],
                        later.datetime,
                        -abs(gap - 30),
                        earlier,
                        later,
                    )
                )
    if not pairs:
        available = ", ".join(f"{i.id} ({i.datetime.date()})" for i in candidates)
        raise RuntimeError(
            "STAC returned no two low-cloud scenes 15–45 days apart. "
            f"Found: {available or 'no scenes'}"
        )
    _, _, _, t1, t2 = max(pairs, key=lambda p: p[:3])
    return t1, t2


def _mgrs_tile(item_id):
    match = re.search(r"_T(\d{2}[A-Z]{3})_", item_id)
    return match.group(1) if match else None


def _processing_offset(item, asset):
    """Return (scale, offset) to convert stored DN to surface reflectance."""
    raster_bands = asset.extra_fields.get("raster:bands", [])
    baseline = item.properties.get("s2:processing_baseline") or item.properties.get(
        "processing:software", ""
    )
    match = re.search(r"\d+(?:\.\d+)?", str(baseline))
    baseline_number = float(match.group()) if match else 0.0
    if raster_bands and ("scale" in raster_bands[0] or "offset" in raster_bands[0]):
        scale = float(raster_bands[0].get("scale", 0.0001))
        offset = float(
            raster_bands[0].get("offset", -0.1 if baseline_number >= 4.0 else 0.0)
        )
        return scale, offset
    return 0.0001, (-0.1 if baseline_number >= 4.0 else 0.0)


def _read_aligned_window(item, key, width, height, dst_transform, categorical=False):
    print(f"  {item.id}: reading {key}", flush=True)
    asset = item.assets[key]
    # Signed COG URLs and rasterio window reads preserve remote range streaming.
    last_error = None
    for attempt in range(3):
        try:
            with rasterio.Env(
                GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
                GDAL_HTTP_TIMEOUT=180,
                GDAL_HTTP_MAX_RETRY=1,
            ):
                with rasterio.open(asset.href) as src:
                    if src.crs is None:
                        raise ValueError(f"Asset {key} for {item.id} has no CRS")
                    source_bounds = transform_bounds(
                        "EPSG:4326", src.crs, *BBOX, densify_pts=21
                    )
                    src_window = window_from_bounds(
                        *source_bounds, transform=src.transform
                    )
                    src_window = src_window.round_offsets().round_lengths()
                    src_window = src_window.intersection(
                        rasterio.windows.Window(0, 0, src.width, src.height)
                    )
                    if src_window.width <= 0 or src_window.height <= 0:
                        raise ValueError(
                            f"Asset {key} for {item.id} does not overlap requested bbox"
                        )
                    data = src.read(1, window=src_window, boundless=False, masked=False)
                    src_transform = src.window_transform(src_window)
                    src_crs, src_nodata = src.crs, src.nodata
            break
        except rasterio.errors.RasterioIOError as exc:
            last_error = exc
            if attempt == 2:
                raise
            print(f"  retrying {key} after remote COG read error", flush=True)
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
        src_nodata=src_nodata or 0,
        dst_nodata=0 if categorical else np.nan,
        resampling=Resampling.nearest if categorical else Resampling.bilinear,
        init_dest_nodata=True,
    )
    if not categorical:
        scale, offset = _processing_offset(item, asset)
        out = (out * scale + offset).astype(np.float32)
    return out


def load_cube(item, width, height, dst_transform, lat, lon):
    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(max_workers=3) as pool:
        bands = np.stack(
            list(
                pool.map(
                    lambda band: _read_aligned_window(
                        item, band, width, height, dst_transform
                    ),
                    BANDS,
                )
            ),
            axis=-1,
        )
    scl = _read_aligned_window(
        item, "SCL", width, height, dst_transform, categorical=True
    )
    ds = xr.Dataset(
        {
            "reflectance": (("lat", "lon", "wavelength"), bands),
            "scl": (("lat", "lon"), scl.astype(np.uint8)),
        },
        coords={
            "lat": lat,
            "lon": lon,
            "wavelength": np.asarray(
                [
                    item.assets[b]
                    .extra_fields.get("eo:bands", [{}])[0]
                    .get("center_wavelength", w / 1000)
                    * 1000
                    for b, w in zip(BANDS, WAVELENGTHS_NM)
                ]
            ),
        },
        attrs={
            "scene_id": item.id,
            "bands": json.dumps(BANDS),
            "resampling": "bilinear, nearest SCL",
            "scaling": json.dumps(
                {b: _processing_offset(item, item.assets[b]) for b in BANDS}
            ),
            "datetime": item.datetime.isoformat(),
            "cloud_cover": float(item.properties.get("eo:cloud_cover", np.nan)),
            "crs": "EPSG:4326",
            "bbox": json.dumps(BBOX),
        },
    )
    return ds


def worldcover(folder):
    """Sample ESA WorldCover 2021 v200 land cover on the S2 grid."""
    import math

    with xr.open_dataset(folder / "s2_cube_t1.nc") as ds:
        bbox = json.loads(ds.bbox)
        h, w = ds.sizes["lat"], ds.sizes["lon"]
    result = np.zeros((h, w), np.uint8)
    for y in range(math.floor(bbox[1] / 3) * 3, math.ceil(bbox[3] / 3) * 3, 3):
        for x in range(math.floor(bbox[0] / 3) * 3, math.ceil(bbox[2] / 3) * 3, 3):
            tile = (
                f"{'N' if y>=0 else 'S'}{abs(y):02d}{'E' if x>=0 else 'W'}{abs(x):03d}"
            )
            url = f"https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{tile}_Map.tif"
            with rasterio.Env(
                GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT=35
            ), rasterio.open(url) as src:
                win = (
                    window_from_bounds(*bbox, transform=src.transform)
                    .round_offsets()
                    .round_lengths()
                    .intersection(rasterio.windows.Window(0, 0, src.width, src.height))
                )
                reproject(
                    src.read(1, window=win),
                    result,
                    src_transform=src.window_transform(win),
                    src_crs=src.crs,
                    dst_transform=from_bounds(*bbox, w, h),
                    dst_crs="EPSG:4326",
                    init_dest_nodata=False,
                    resampling=Resampling.nearest,
                )
    if not result.any():
        raise ValueError("No land cover overlap")
    np.save(folder / "worldcover.npy", result)
    print(folder.name, "2021 cropland pixels", int((result == 40).sum()), flush=True)


def main():
    global BBOX, BANDS, WAVELENGTHS_NM
    parser = argparse.ArgumentParser()
    parser.add_argument("--region", default="nagpur")
    parser.add_argument("--bbox", nargs=4, type=float, default=BBOX)
    parser.add_argument("--end", type=date.fromisoformat, default=date.today())
    parser.add_argument("--cover-only", action="store_true")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-zA-Z0-9][\w.-]{0,40}", args.region):
        parser.error("Invalid region ID")
    folder = DATA_DIR if args.region == "nagpur" else DATA_DIR / "regions" / args.region
    if args.cover_only:
        return worldcover(folder)
    if (folder / "s2_cube_t1.nc").exists():
        parser.error("Choose a fresh region ID to keep existing cubes.")
    BBOX = args.bbox
    west, south, east, north = BBOX
    if not (
        -180 <= west < east <= 180
        and -80 <= south < north <= 80
        and 0.002 <= east - west <= 0.4
        and 0.002 <= north - south <= 0.4
    ):
        parser.error("Use a local AOI of 0.002 to 0.4 degrees per side.")
    start = time.perf_counter()
    client = Client.open(STAC_URL)
    search = client.search(
        collections=["sentinel-2-l2a"],
        bbox=BBOX,
        datetime=f"{args.end-timedelta(days=100)}/{args.end}",
        query={"eo:cloud_cover": {"lt": 15}},
    )
    items = [
        i
        for i in search.items()
        if i.bbox[0] <= west
        and i.bbox[1] <= south
        and i.bbox[2] >= east
        and i.bbox[3] >= north
    ]
    pair = choose_scene_pair(items)
    query = time.perf_counter() - start
    print("query seconds", query, flush=True)
    BANDS = BANDS[1:9] + BANDS[10:]
    WAVELENGTHS_NM = WAVELENGTHS_NM[1:9] + WAVELENGTHS_NM[10:]
    w, h = [int(round(v / RESOLUTION_DEG)) for v in (east - west, north - south)]
    tr = from_bounds(*BBOX, w, h)
    lon = west + (np.arange(w) + 0.5) * tr.a
    lat = north + (np.arange(h) + 0.5) * tr.e
    folder.mkdir(parents=True, exist_ok=True)
    for n, item in enumerate(pair, 1):
        ds = load_cube(pc.sign(item), w, h, tr, lat, lon)
        if (ds.scl.values == 4).mean() < 0.005:
            raise ValueError("Insufficient local vegetation. Try another date or AOI.")
        ds.to_netcdf(
            folder / f"t{n}.part.nc",
            engine="netcdf4",
            encoding={
                "reflectance": dict(
                    zlib=True,
                    complevel=2,
                    chunksizes=(32 if h >= 32 else h, 32 if w >= 32 else w, len(BANDS)),
                )
            },
        )
    for n in [1, 2]:
        os.replace(folder / f"t{n}.part.nc", folder / f"s2_cube_t{n}.nc")
    timing = dict(query_s=query, ingest_s=time.perf_counter() - start - query)
    print(timing)
    (folder / "ingest.json").write_text(json.dumps(timing))
    worldcover(folder)


if __name__ == "__main__":
    try:
        main()
    except rasterio.errors.RasterioIOError:
        raise SystemExit(
            "Raster read failed. Check network and retry with an unexpired signed URL."
        )
