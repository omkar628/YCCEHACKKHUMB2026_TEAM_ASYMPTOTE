"""Build the Phase 2 Sentinel-2 confounder mask and cached indices."""
from __future__ import annotations

import json
import time
from pathlib import Path

import numpy as np
import xarray as xr


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
OVERLAYS_DIR = DATA_DIR / "overlays"
T1_PATH = DATA_DIR / "s2_cube_t1.nc"
T2_PATH = DATA_DIR / "s2_cube_t2.nc"
OUTPUT_PATH = DATA_DIR / "phase2_confounders.nc"
STATS_PATH = OVERLAYS_DIR / "confounder_stats.json"

WAVELENGTH_NM = {
    "B02": 490,
    "B03": 560,
    "B04": 665,
    "B05": 705,
    "B08": 842,
    "B8A": 865,
    "B11": 1610,
}
REASON_LABELS = [
    "Valid Farmland",
    "Cloud/Cirrus",
    "Cloud Shadow",
    "Bare Soil/Urban",
    "Bright Rooftop",
    "Water",
]
REASON_CODES = {label: code for code, label in enumerate(REASON_LABELS)}
EPSILON = 1e-6


def _read_cube(path: Path):
    ds = xr.open_dataset(path)
    if "reflectance" not in ds or "scl" not in ds:
        ds.close()
        raise ValueError(f"{path} must contain reflectance and scl variables")
    missing = [band for band, wavelength in WAVELENGTH_NM.items()
               if wavelength not in ds.wavelength.values]
    if missing:
        ds.close()
        raise ValueError(f"{path} is missing wavelengths for: {', '.join(missing)}")
    bands = {name: ds["reflectance"].sel(wavelength=wl).values.astype(np.float32, copy=False)
             for name, wl in WAVELENGTH_NM.items()}
    scl = ds["scl"].values.astype(np.uint8, copy=False)
    return ds, bands, scl


def _ndre(bands):
    return (bands["B8A"] - bands["B05"]) / (bands["B8A"] + bands["B05"] + EPSILON)


def _ndmi(bands):
    return (bands["B08"] - bands["B11"]) / (bands["B08"] + bands["B11"] + EPSILON)


def _build_rejection_codes(scl_t1, scl_t2, rooftop_t1, rooftop_t2,
                           delta_ndre, delta_ndmi):
    cloud = np.isin(scl_t1, (8, 9, 10)) | np.isin(scl_t2, (8, 9, 10))
    shadow = (scl_t1 == 3) | (scl_t2 == 3)
    water = np.isin(scl_t1, (6, 11)) | np.isin(scl_t2, (6, 11))

    invalid_t1 = np.isin(scl_t1, (0, 1, 2, 5, 7))
    invalid_t2 = np.isin(scl_t2, (0, 1, 2, 7))
    # Class 5 in T2 is retained only for a pixel that was vegetation in T1.
    fails_scl_gate = (scl_t1 != 4) | invalid_t1 | invalid_t2
    static_non_crop = (
        (scl_t2 != 4)
        & (np.abs(delta_ndre) < 0.015)
        & (np.abs(delta_ndmi) < 0.015)
    )
    bare_soil_or_urban = fails_scl_gate | static_non_crop
    bright_roof = rooftop_t1 | rooftop_t2

    # Mutually exclusive categories use a stable precedence: cloud, shadow,
    # water, bright rooftop, then bare soil/urban. Remaining pixels are valid.
    codes = np.full(scl_t1.shape, REASON_CODES["Valid Farmland"], dtype=np.uint8)
    codes[bare_soil_or_urban] = REASON_CODES["Bare Soil/Urban"]
    codes[bright_roof] = REASON_CODES["Bright Rooftop"]
    codes[water] = REASON_CODES["Water"]
    codes[shadow] = REASON_CODES["Cloud Shadow"]
    codes[cloud] = REASON_CODES["Cloud/Cirrus"]
    return codes


def main():
    OVERLAYS_DIR.mkdir(parents=True, exist_ok=True)
    t1_ds, t1_bands, scl_t1 = _read_cube(T1_PATH)
    t2_ds, t2_bands, scl_t2 = _read_cube(T2_PATH)
    try:
        if not np.array_equal(t1_ds.lat.values, t2_ds.lat.values) or not np.array_equal(t1_ds.lon.values, t2_ds.lon.values):
            raise ValueError("T1 and T2 cubes must share identical lat/lon coordinates")
        shape = scl_t1.shape
        if scl_t2.shape != shape or any(value.shape != shape for value in (*t1_bands.values(), *t2_bands.values())):
            raise ValueError("T1 and T2 data variables must share the same (lat, lon) grid")

        ndre_t1, ndre_t2 = _ndre(t1_bands), _ndre(t2_bands)
        ndmi_t1, ndmi_t2 = _ndmi(t1_bands), _ndmi(t2_bands)
        delta_ndre = ndre_t2 - ndre_t1
        delta_ndmi = ndmi_t2 - ndmi_t1

        def rooftop(bands):
            visible_bright = (
                (bands["B02"] > 0.25)
                & (bands["B03"] > 0.25)
                & (bands["B04"] > 0.25)
            )
            return visible_bright | (bands["B11"] > 0.45)

        rejection_code = _build_rejection_codes(
            scl_t1, scl_t2, rooftop(t1_bands), rooftop(t2_bands), delta_ndre, delta_ndmi
        )
        valid_farmland = rejection_code == REASON_CODES["Valid Farmland"]
        naive_flag = t2_bands["B08"] < 0.25
        naive_fp_mask = naive_flag & ~valid_farmland

        total_pixels = int(rejection_code.size)
        category_stats = []
        for code, label in enumerate(REASON_LABELS):
            count = int(np.count_nonzero(rejection_code == code))
            category_stats.append({
                "code": code,
                "label": label,
                "pixel_count": count,
                "percent_of_grid": (100.0 * count / total_pixels) if total_pixels else 0.0,
            })

        naive_confounded_flags = int(np.count_nonzero(naive_fp_mask))
        naive_flags_on_nonfarmland = int(np.count_nonzero(naive_flag & ~valid_farmland))
        # Every naive flag outside farmland is rejected by this Phase 2 mask.
        naive_rejected_by_phase2 = int(np.count_nonzero(naive_fp_mask & ~valid_farmland))
        rejection_rate = (
            100.0 * naive_rejected_by_phase2 / naive_confounded_flags
            if naive_confounded_flags else 0.0
        )

        out = xr.Dataset(
            {
                "valid_farmland_mask": (("lat", "lon"), valid_farmland),
                "rejection_code": (("lat", "lon"), rejection_code),
                "ndre_t1": (("lat", "lon"), ndre_t1.astype(np.float32)),
                "ndre_t2": (("lat", "lon"), ndre_t2.astype(np.float32)),
                "ndmi_t1": (("lat", "lon"), ndmi_t1.astype(np.float32)),
                "ndmi_t2": (("lat", "lon"), ndmi_t2.astype(np.float32)),
                "delta_ndre": (("lat", "lon"), delta_ndre.astype(np.float32)),
                "delta_ndmi": (("lat", "lon"), delta_ndmi.astype(np.float32)),
            },
            coords={"lat": t2_ds.lat.values, "lon": t2_ds.lon.values},
            attrs={
                "reason_labels": json.dumps(REASON_LABELS),
                "reason_codes": json.dumps(REASON_CODES),
                "t1_scene_id": t1_ds.attrs.get("scene_id", ""),
                "t2_scene_id": t2_ds.attrs.get("scene_id", ""),
                "t1_datetime": t1_ds.attrs.get("datetime", ""),
                "t2_datetime": t2_ds.attrs.get("datetime", ""),
                "ndre_formula": "(B8A - B05) / (B8A + B05 + 1e-6)",
                "ndmi_formula": "(B08 - B11) / (B08 + B11 + 1e-6)",
                "static_change_threshold": 0.015,
            },
        )
        out["valid_farmland_mask"].attrs.update({
            "long_name": "Valid active farmland mask",
            "flag_values": np.asarray([0, 1], dtype=np.uint8),
            "flag_meanings": "rejected valid_farmland",
        })
        out["rejection_code"].attrs.update({
            "long_name": "Confounder rejection category",
            "flag_values": np.arange(len(REASON_LABELS), dtype=np.uint8),
            "flag_meanings": "valid_farmland cloud_cirrus cloud_shadow bare_soil_urban bright_rooftop water",
        })
        out.to_netcdf(OUTPUT_PATH, engine="netcdf4", encoding={
            "valid_farmland_mask": {"dtype": "uint8", "zlib": True, "complevel": 2, "chunksizes": (16, 16)},
            "rejection_code": {"dtype": "uint8", "zlib": True, "complevel": 2, "chunksizes": (16, 16)},
            **{name: {"dtype": "float32", "zlib": True, "complevel": 2, "chunksizes": (16, 16)}
               for name in ("ndre_t1", "ndre_t2", "ndmi_t1", "ndmi_t2", "delta_ndre", "delta_ndmi")},
        })
        out.close()

        stats = {
            "total_grid_pixels": total_pixels,
            "categories": category_stats,
            "naive_baseline": {
                "rule": "B08_t2 < 0.25 without masking",
                "naive_flagged_pixels_total": int(np.count_nonzero(naive_flag)),
                "naive_false_positives_on_nonfarmland": naive_flags_on_nonfarmland,
                "naive_false_positive_pixels_rejected_by_phase2": naive_rejected_by_phase2,
                "naive_confounder_rejection_rate_percent": rejection_rate,
                "phase2_rejected_pixels_total": int(np.count_nonzero(~valid_farmland)),
            },
            "reason_labels": REASON_LABELS,
        }
        STATS_PATH.write_text(json.dumps(stats, indent=2), encoding="utf-8")

        print("Phase 2 confounder summary (whole grid)")
        print(f"{'Code':>4}  {'Category':<22} {'Pixels':>12} {'Percent':>10}")
        for row in category_stats:
            print(f"{row['code']:>4}  {row['label']:<22} {row['pixel_count']:>12,} {row['percent_of_grid']:>9.3f}%")
        print("Naive B08 < 0.25 baseline:")
        print(f"  all naive flags: {stats['naive_baseline']['naive_flagged_pixels_total']:,}")
        print(f"  false positives on rejected/non-farmland pixels: {naive_flags_on_nonfarmland:,}")
        print(f"  of those rejected by Phase 2: {naive_rejected_by_phase2:,} ({rejection_rate:.3f}%)")
        print(f"Wrote {OUTPUT_PATH}")
        print(f"Wrote {STATS_PATH}")

        # Lazy single-pixel access benchmark using the persisted, chunked NetCDF.
        cached = xr.open_dataset(OUTPUT_PATH, engine="netcdf4")
        started = time.perf_counter()
        pixel = cached.sel(lat=21.10, lon=79.00, method="nearest").load()
        latency_ms = (time.perf_counter() - started) * 1000.0
        assert bool(pixel["valid_farmland_mask"].size == 1)
        assert int(pixel["rejection_code"].item()) in range(6)
        print(f"Single-pixel NetCDF slice latency: {latency_ms:.3f} ms")
        if latency_ms >= 10.0:
            raise AssertionError(f"Pixel slice latency {latency_ms:.3f} ms did not meet <10 ms target")
        cached.close()
    finally:
        t1_ds.close()
        t2_ds.close()


if __name__ == "__main__":
    main()
