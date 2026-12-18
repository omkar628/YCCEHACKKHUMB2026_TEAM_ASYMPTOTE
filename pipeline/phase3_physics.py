"""Compute Sentinel-2 vegetation physics, stress, metrics, and map overlays."""
from __future__ import annotations

import json
import time
from pathlib import Path

import matplotlib
import numpy as np
import xarray as xr
from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
OVERLAYS_DIR = DATA_DIR / "overlays"
T1_PATH = DATA_DIR / "s2_cube_t1.nc"
T2_PATH = DATA_DIR / "s2_cube_t2.nc"
PHASE2_PATH = DATA_DIR / "phase2_confounders.nc"
OUTPUT_PATH = DATA_DIR / "phase3_physics.nc"
METRICS_PATH = OVERLAYS_DIR / "physics_metrics.json"
EPSILON = 1e-6

WAVELENGTH_NM = {
    "B02": 490,
    "B03": 560,
    "B04": 665,
    "B05": 705,
    "B08": 842,
    "B8A": 865,
    "B11": 1610,
}


def load_cube(path: Path):
    ds = xr.open_dataset(path)
    if "reflectance" not in ds or "scl" not in ds:
        ds.close()
        raise ValueError(f"{path} must contain reflectance and scl")
    available = ds.wavelength.values
    missing = [band for band, wavelength in WAVELENGTH_NM.items() if wavelength not in available]
    if missing:
        ds.close()
        raise ValueError(f"{path} lacks required wavelengths for {', '.join(missing)}")
    bands = {
        name: ds["reflectance"].sel(wavelength=wavelength).values.astype(np.float32, copy=False)
        for name, wavelength in WAVELENGTH_NM.items()
    }
    return ds, bands


def compute_indices(bands):
    b08, b04 = bands["B08"], bands["B04"]
    b8a, b05 = bands["B8A"], bands["B05"]
    b11 = bands["B11"]
    ndvi = (b08 - b04) / (b08 + b04 + EPSILON)
    ndre = (b8a - b05) / (b8a + b05 + EPSILON)
    ndmi = (b08 - b11) / (b08 + b11 + EPSILON)
    return ndvi.astype(np.float32), ndre.astype(np.float32), ndmi.astype(np.float32)


def save_rgba(path: Path, rgba: np.ndarray):
    if rgba.dtype != np.uint8 or rgba.ndim != 3 or rgba.shape[-1] != 4:
        raise ValueError(f"Expected uint8 RGBA array for {path}")
    Image.fromarray(rgba, mode="RGBA").save(path, format="PNG", optimize=True)


def render_rgb(path: Path, bands_t2):
    channels = np.stack((bands_t2["B04"], bands_t2["B03"], bands_t2["B02"]), axis=-1)
    valid_swath = np.sum(channels, axis=-1) > 0.0
    rgb = np.zeros(channels.shape, dtype=np.uint8)
    for index in range(3):
        channel = channels[..., index]
        samples = channel[valid_swath]
        if samples.size:
            low, high = np.percentile(samples, (2, 98))
            if high <= low:
                stretched = np.zeros_like(channel, dtype=np.float32)
            else:
                stretched = np.clip((channel - low) / (high - low), 0.0, 1.0)
            rgb[..., index] = np.rint(stretched * 255.0).astype(np.uint8)
    rgba = np.zeros((*valid_swath.shape, 4), dtype=np.uint8)
    rgba[..., :3] = rgb
    rgba[..., 3] = np.where(valid_swath, 255, 0).astype(np.uint8)
    save_rgba(path, rgba)
    return rgba.shape


def render_stress(path: Path, stress_score, valid_farmland):
    colormap = matplotlib.colormaps["RdYlGn_r"]
    normalized = np.nan_to_num(stress_score, nan=0.0, posinf=0.0, neginf=0.0)
    rgba = np.rint(colormap(np.clip(normalized, 0.0, 1.0)) * 255.0).astype(np.uint8)
    rgba[..., 3] = np.where(valid_farmland, 225, 0).astype(np.uint8)
    save_rgba(path, rgba)
    return rgba.shape


def render_confounders(path: Path, valid_farmland, rejection_code, scl_t2):
    rgba = np.zeros((*valid_farmland.shape, 4), dtype=np.uint8)
    magenta = np.isin(rejection_code, (1, 2, 4)) & ~valid_farmland & (scl_t2 != 0)
    gray = np.isin(rejection_code, (3, 5)) & ~valid_farmland & (scl_t2 != 0)
    rgba[magenta] = (255, 45, 145, 150)
    rgba[gray] = (140, 148, 160, 115)
    save_rgba(path, rgba)
    return rgba.shape


def main():
    OVERLAYS_DIR.mkdir(parents=True, exist_ok=True)
    t1_ds, bands_t1 = load_cube(T1_PATH)
    t2_ds, bands_t2 = load_cube(T2_PATH)
    phase2_ds = xr.open_dataset(PHASE2_PATH)
    try:
        if "valid_farmland_mask" not in phase2_ds or "rejection_code" not in phase2_ds:
            raise ValueError(f"{PHASE2_PATH} must contain valid_farmland_mask and rejection_code")
        for ds in (t2_ds, phase2_ds):
            if not np.array_equal(t1_ds.lat.values, ds.lat.values) or not np.array_equal(t1_ds.lon.values, ds.lon.values):
                raise ValueError("Phase 1 and Phase 2 files must share identical lat/lon coordinates")
        shape = (t1_ds.sizes["lat"], t1_ds.sizes["lon"])
        if any(band.shape != shape for band in (*bands_t1.values(), *bands_t2.values())):
            raise ValueError("Spectral bands must share the aligned (lat, lon) grid")
        valid_farmland = phase2_ds["valid_farmland_mask"].values.astype(bool)
        rejection_code = phase2_ds["rejection_code"].values.astype(np.uint8, copy=False)
        scl_t2 = t2_ds["scl"].values.astype(np.uint8, copy=False)
        if valid_farmland.shape != shape or rejection_code.shape != shape or scl_t2.shape != shape:
            raise ValueError("Phase 2 mask and SCL must share the Phase 1 (lat, lon) grid")

        ndvi_t1, ndre_t1, ndmi_t1 = compute_indices(bands_t1)
        ndvi_t2, ndre_t2, ndmi_t2 = compute_indices(bands_t2)
        delta_ndvi = (ndvi_t2 - ndvi_t1).astype(np.float32)
        delta_ndre = (ndre_t2 - ndre_t1).astype(np.float32)
        delta_ndmi = (ndmi_t2 - ndmi_t1).astype(np.float32)

        # Stress components are evaluated on valid farmland only; all other
        # pixels remain NaN in the score cache and transparent in the overlay.
        ndre_stress = np.full(shape, np.nan, dtype=np.float32)
        ndmi_stress = np.full(shape, np.nan, dtype=np.float32)
        drop_stress = np.full(shape, np.nan, dtype=np.float32)
        ndre_stress[valid_farmland] = np.clip((0.45 - ndre_t2[valid_farmland]) / 0.35, 0.0, 1.0)
        ndmi_stress[valid_farmland] = np.clip((0.25 - ndmi_t2[valid_farmland]) / 0.35, 0.0, 1.0)
        rapid_ndre = (-delta_ndre[valid_farmland] - 0.05) / 0.15
        rapid_ndmi = (-delta_ndmi[valid_farmland] - 0.05) / 0.15
        drop_stress[valid_farmland] = np.clip(np.maximum(rapid_ndre, rapid_ndmi), 0.0, 1.0)
        stress_score = np.full(shape, np.nan, dtype=np.float32)
        stress_score[valid_farmland] = np.clip(
            0.40 * ndre_stress[valid_farmland]
            + 0.35 * ndmi_stress[valid_farmland]
            + 0.25 * drop_stress[valid_farmland],
            0.0,
            1.0,
        )

        healthy = valid_farmland & (stress_score < 0.35)
        early = valid_farmland & (stress_score >= 0.35) & (stress_score < 0.65)
        severe = valid_farmland & (stress_score >= 0.65)
        valid_count = int(np.count_nonzero(valid_farmland))

        naive_flag = bands_t2["B08"] < 0.25
        naive_confounder_fp = int(np.count_nonzero(naive_flag & ~valid_farmland))
        filtered_confounder_fp = int(np.count_nonzero(np.isfinite(stress_score) & ~valid_farmland))
        confounder_rejection_rate = (
            100.0 * (naive_confounder_fp - filtered_confounder_fp) / naive_confounder_fp
            if naive_confounder_fp else 0.0
        )
        stressed = valid_farmland & (stress_score >= 0.35)
        green_stressed = stressed & (ndvi_t2 > 0.45)
        stressed_count = int(np.count_nonzero(stressed))
        green_stressed_count = int(np.count_nonzero(green_stressed))
        lead_percentage = 100.0 * green_stressed_count / stressed_count if stressed_count else 0.0

        def mean_valid(array):
            values = array[valid_farmland]
            return float(np.mean(values)) if values.size else None

        def count_percent(mask):
            count = int(np.count_nonzero(mask))
            return {"pixel_count": count, "percent_of_valid_farmland": 100.0 * count / valid_count if valid_count else 0.0}

        metrics = {
            "valid_farmland_pixel_count": valid_count,
            "stress_breakdown": {
                "healthy": count_percent(healthy),
                "early_moderate_stress": count_percent(early),
                "severe_stress": count_percent(severe),
            },
            "mean_indices_on_valid_farmland": {
                "ndvi_t1": mean_valid(ndvi_t1), "ndvi_t2": mean_valid(ndvi_t2),
                "ndre_t1": mean_valid(ndre_t1), "ndre_t2": mean_valid(ndre_t2),
                "ndmi_t1": mean_valid(ndmi_t1), "ndmi_t2": mean_valid(ndmi_t2),
            },
            "naive_baseline": {
                "rule": "B08_t2 < 0.25 without SCL or rooftop filtering",
                "naive_confounder_false_positives": naive_confounder_fp,
                "filtered_confounder_false_positives": filtered_confounder_fp,
                "confounder_rejection_rate_percent": confounder_rejection_rate,
            },
            "early_rgb_lead_time_advantage": {
                "stressed_farmland_pixels": stressed_count,
                "stressed_pixels_still_green_ndvi_gt_0_45": green_stressed_count,
                "percentage_of_stressed_farmland": lead_percentage,
            },
            "formulas": {
                "ndvi": "(B08 - B04) / (B08 + B04 + 1e-6)",
                "ndre": "(B8A - B05) / (B8A + B05 + 1e-6)",
                "ndmi": "(B08 - B11) / (B08 + B11 + 1e-6)",
                "stress_score": "clip(0.40*ndre_stress + 0.35*ndmi_stress + 0.25*drop_stress, 0, 1)",
            },
        }

        out = xr.Dataset(
            {
                "stress_score": (("lat", "lon"), stress_score),
                "ndvi_t1": (("lat", "lon"), ndvi_t1),
                "ndvi_t2": (("lat", "lon"), ndvi_t2),
                "delta_ndvi": (("lat", "lon"), delta_ndvi),
                "ndre_t1": (("lat", "lon"), ndre_t1),
                "ndre_t2": (("lat", "lon"), ndre_t2),
                "delta_ndre": (("lat", "lon"), delta_ndre),
                "ndmi_t1": (("lat", "lon"), ndmi_t1),
                "ndmi_t2": (("lat", "lon"), ndmi_t2),
                "delta_ndmi": (("lat", "lon"), delta_ndmi),
                "valid_farmland_mask": (("lat", "lon"), valid_farmland),
                "rejection_code": (("lat", "lon"), rejection_code),
            },
            coords={"lat": t1_ds.lat.values, "lon": t1_ds.lon.values},
            attrs={
                "t1_scene_id": t1_ds.attrs.get("scene_id", ""),
                "t2_scene_id": t2_ds.attrs.get("scene_id", ""),
                "reason_labels": phase2_ds.attrs.get("reason_labels", ""),
                "score_classes": json.dumps({"healthy": "<0.35", "early_moderate_stress": "0.35-<0.65", "severe_stress": ">=0.65"}),
                "epsilon": EPSILON,
            },
        )
        out["stress_score"].attrs["valid_range"] = np.asarray([0.0, 1.0], dtype=np.float32)
        out["valid_farmland_mask"].attrs.update({
            "flag_values": np.asarray([0, 1], dtype=np.uint8),
            "flag_meanings": "rejected valid_farmland",
        })
        out.to_netcdf(OUTPUT_PATH, engine="netcdf4", encoding={
            **{name: {"dtype": "float32", "zlib": True, "complevel": 2, "chunksizes": (16, 16)}
               for name in ("stress_score", "ndvi_t1", "ndvi_t2", "delta_ndvi", "ndre_t1", "ndre_t2", "delta_ndre", "ndmi_t1", "ndmi_t2", "delta_ndmi")},
            "valid_farmland_mask": {"dtype": "uint8", "zlib": True, "complevel": 2, "chunksizes": (16, 16)},
            "rejection_code": {"dtype": "uint8", "zlib": True, "complevel": 2, "chunksizes": (16, 16)},
        })
        out.close()

        OVERLAYS_DIR.mkdir(parents=True, exist_ok=True)
        rgb_shape = render_rgb(OVERLAYS_DIR / "rgb_t2.png", bands_t2)
        stress_shape = render_stress(OVERLAYS_DIR / "stress_t2.png", stress_score, valid_farmland)
        confounder_shape = render_confounders(
            OVERLAYS_DIR / "confounder_mask.png", valid_farmland, rejection_code, scl_t2
        )
        METRICS_PATH.write_text(json.dumps(metrics, indent=2), encoding="utf-8")

        print("Phase 3 stress breakdown (valid farmland)")
        print(f"{'Class':<24} {'Pixels':>12} {'Percent':>10}")
        for label, row in metrics["stress_breakdown"].items():
            print(f"{label:<24} {row['pixel_count']:>12,} {row['percent_of_valid_farmland']:>9.3f}%")
        print("Baseline confounder comparison")
        print(f"  naive false positives: {naive_confounder_fp:,}")
        print(f"  filtered false positives: {filtered_confounder_fp:,}")
        print(f"  rejection rate: {confounder_rejection_rate:.3f}%")
        print("Early RGB lead-time advantage")
        print(f"  stressed farmland still green (NDVI > 0.45): {green_stressed_count:,} / {stressed_count:,} ({lead_percentage:.3f}%)")
        print("PNG overlay dimensions (height, width, channels)")
        print(f"  rgb_t2.png: {rgb_shape}")
        print(f"  stress_t2.png: {stress_shape}")
        print(f"  confounder_mask.png: {confounder_shape}")
        print(f"Wrote {OUTPUT_PATH}")
        print(f"Wrote {METRICS_PATH}")

        cached = xr.open_dataset(OUTPUT_PATH, engine="netcdf4")
        started = time.perf_counter()
        pixel = cached.sel(lat=21.10, lon=79.00, method="nearest").load()
        latency_ms = (time.perf_counter() - started) * 1000.0
        assert pixel["stress_score"].ndim == 0
        assert int(pixel["rejection_code"].item()) in range(6)
        print(f"Single-pixel physics cache latency: {latency_ms:.3f} ms")
        if latency_ms >= 10.0:
            raise AssertionError(f"Pixel slice latency {latency_ms:.3f} ms did not meet <10 ms target")
        cached.close()

        for name, expected in (("rgb_t2.png", rgb_shape), ("stress_t2.png", stress_shape), ("confounder_mask.png", confounder_shape)):
            with Image.open(OVERLAYS_DIR / name) as image:
                if image.mode != "RGBA" or (image.height, image.width, 4) != expected:
                    raise AssertionError(f"{name} has unexpected dimensions or image mode")
    finally:
        t1_ds.close()
        t2_ds.close()
        phase2_ds.close()


if __name__ == "__main__":
    main()
