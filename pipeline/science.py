"""Deterministic screening of co-registered L2A surface reflectance."""

import numpy as np
from scipy.ndimage import binary_dilation

NAMES = ["NDVI", "NDRE", "EVI", "SAVI", "NDMI", "MSI"]
DEFS = {
    "NDVI": [
        "(B08 − B04) / (B08 + B04)",
        "Canopy greenness. Dense vegetation can saturate.",
    ],
    "NDRE": [
        "(B8A − B05) / (B8A + B05)",
        "Red-edge contrast related to canopy chlorophyll.",
    ],
    "EVI": [
        "2.5 × (B08 − B04) / (B08 + 6 B04 − 7.5 B02 + 1)",
        "Greenness with atmospheric and soil adjustments.",
    ],
    "SAVI": [
        "1.5 × (B08 − B04) / (B08 + B04 + 0.5)",
        "Reduces soil brightness effects in sparse crops.",
    ],
    "NDMI": ["(B08 − B11) / (B08 + B11)", "Moisture-sensitive canopy contrast."],
    "MSI": ["B11 / B08", "Higher ratios may reflect less canopy water."],
}
LABELS = [
    "Healthy",
    "Mild stress",
    "Moderate stress",
    "Severe anomaly",
    "Insufficient data",
]
COLORS = ["#1eca96", "#daca66", "#fa8b4e", "#f44760", "#48576d"]
EVIDENCE = [
    "NDVI loss",
    "NDRE loss",
    "NDMI loss",
    "NIR loss",
    "SWIR increase",
    "Reference gap",
]
WEIGHTS = [25, 25, 20, 10, 10, 10]
THRESHOLDS = [15, 35, 60]
SCL = [
    "No data",
    "Saturated",
    "Dark",
    "Shadow",
    "Vegetation",
    "Bare / built",
    "Water",
    "Unclassified",
    "Cloud",
    "Dense cloud",
    "Cirrus",
    "Snow",
]
BANDS = ["B02", "B03", "B04", "B05", "B06", "B07", "B08", "B8A", "B11", "B12"]
LEGACY = ["B01", *BANDS[:8], "B09", *BANDS[8:]]
NM = [490, 560, 665, 705, 740, 783, 842, 865, 1610, 2190]


def divide(a, b):
    return np.divide(
        a, b, out=np.full_like(a, np.nan, dtype="f4"), where=np.abs(b) > 1e-6
    )


def indices(b):
    n, r, blue, re, nn, s = [b[k] for k in ["B08", "B04", "B02", "B05", "B8A", "B11"]]
    return np.stack(
        [
            divide(n - r, n + r),
            divide(nn - re, nn + re),
            divide(2.5 * (n - r), n + 6 * r - 7.5 * blue + 1),
            divide(1.5 * (n - r), n + r + 0.5),
            divide(n - s, n + s),
            divide(s, n),
        ]
    )


def eligible(scl, b, idx, crop):
    valid = (
        (scl == 4) & crop & ~binary_dilation(np.isin(scl, [3, 8, 9, 10]), iterations=2)
    )
    valid &= np.isfinite(idx).all(axis=0) & (idx[0] > 0.20)
    for v in b.values():
        valid &= (v > 0) & (v < 1) & np.isfinite(v)
    return valid


def compare(prev, cur, bp, bc, valid, reference):
    loss = prev - cur
    gap = np.minimum(
        (reference[0] - cur[0] - 0.10) / 0.35, (reference[1] - cur[1] - 0.05) / 0.25
    )
    terms = np.stack(
        [
            (loss[0] - 0.03) / 0.17,
            (loss[1] - 0.02) / 0.12,
            (loss[4] - 0.03) / 0.17,
            (bp["B08"] - bc["B08"] - 0.02) / 0.12,
            (bc["B11"] - bp["B11"] - 0.01) / 0.08,
            gap,
        ]
    )
    terms = np.clip(terms, 0, 1)
    score = np.sum(
        terms * np.array(WEIGHTS, dtype="f4")[:, None, None], axis=0
    )
    severity = np.digitize(score, THRESHOLDS).astype("u1")
    severity[~valid] = 4
    score[~valid] = np.nan
    terms[:, ~valid] = np.nan
    return score, severity, terms


def validate_grid(a, b):
    for key in ["lat", "lon"]:
        if not np.array_equal(a[key], b[key]):
            raise ValueError("Unaligned spatial coordinates")
    if a.attrs["datetime"] >= b.attrs["datetime"]:
        raise ValueError("Dates must increase")


def spectral_order(names, wavelengths):
    order = [names.index(b) for b in BANDS]
    if len(names) != len(wavelengths) or not np.allclose(
        np.asarray(wavelengths)[order], NM, atol=20
    ):
        raise ValueError("Wavelength and band mismatch")
    return order


def locate(bounds, shape, lat, lon):
    w, s, e, n = bounds
    h, width = shape
    if not w <= lon < e or not s < lat <= n:
        raise ValueError("Outside observation footprint")
    return min(h - 1, int((n - lat) * h / (n - s))), min(
        width - 1, int((lon - w) * width / (e - w))
    )


def center(bounds, shape, y, x):
    w, s, e, n = bounds
    return dict(
        lat=round(n - (y + 0.5) * (n - s) / shape[0], 7),
        lon=round(w + (x + 0.5) * (e - w) / shape[1], 7),
    )


def rgb(r, g, b):
    return (
        np.nan_to_num(np.clip(np.stack([r, g, b], axis=-1) / 0.32, 0, 1)) ** 0.74 * 255
    ).astype("u1")