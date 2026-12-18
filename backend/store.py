"""Read-only point and tile access over precomputed, memory-mapped arrays."""

from functools import lru_cache
from io import BytesIO
import numpy as np
from PIL import Image
from pipeline.prepare import CACHE, read_json
from pipeline.science import NAMES, COLORS, SCL, LABELS, EVIDENCE, locate, center

RANGES = {
    "NDVI": [-0.1, 0.9],
    "NDRE": [-0.1, 0.65],
    "NDMI": [-0.4, 0.6],
    "EVI": [0, 1],
    "SAVI": [0, 0.9],
    "MSI": [0.1, 1.9],
}
RAMP = ["#9d452e", "#eda351", "#efe289", "#65cb74", "#008469", "#034342"]
DIFF = ["#c8374f", "#f18a50", "#e6dfc1", "#33d8a9", "#058093"]


def catalog():
    return {p.parent.name: read_json(p) for p in CACHE.glob("*/meta.json")}


def emit(key):
    p = CACHE / key / "emit.json"
    return (
        read_json(p)
        if p.is_file()
        else dict(
            available=False,
            status="No local EMIT product. Run discovery to check overlap.",
        )
    )


@lru_cache(90)
def raster(key, name):
    return np.load(CACHE / key / (name + ".npy"), mmap_mode="r")


def numbers(a):
    return [round(float(v), 7) if np.isfinite(v) else None for v in a]


def point(meta, lat, lon):
    key = meta["key"]
    y, x = locate(meta["bounds"], meta["shape"], lat, lon)

    def value(k):
        return raster(key, k)[y, x]

    observations = []
    for t in ("0", "1"):
        s = int(value("scl" + t))
        idx = numbers(raster(key, "idx" + t)[:, y, x])
        observations.append(
            dict(
                scl=s,
                mask=SCL[s] if 0 <= s < len(SCL) else "Unknown",
                valid=idx[0] is not None,
                values=numbers(value("b" + t)) if s not in (0, 1) else [None] * 10,
                indices=dict(zip(NAMES, idx)),
            )
        )
    level = int(value("stress"))
    info = dict(
        **center(meta["bounds"], meta["shape"], y, x),
        dates=observations,
        crop=bool(value("crop")) if meta["cover"] else None,
        level=level,
        label=LABELS[level],
        score=numbers([value("score")])[0],
        persistent=bool(value("persistent")),
        evidence=dict(zip(EVIDENCE, numbers(raster(key, "terms")[:, y, x]))),
        delta=dict(zip(NAMES, numbers(raster(key, "delta")[:, y, x]))),
        emit=None,
        quality=(
            "Insufficient data"
            if level == 4
            else (
                "Limited · geometry or land cover"
                if not meta["cover"] or meta["quality"] != "Same orbit"
                else "Paired clear vegetation"
            )
        ),
        scenes=[a["id"] for a in meta["dates"]],
        method=meta["version"],
        wavelengths=[a["nm"] for a in meta["dates"]],
        bands=meta["bands"],
        angle=None
    )
    if level != 4 and meta["reference"]:
        ry, rx = locate(meta["bounds"], meta["shape"], **meta["reference"])
        a = value("b1").astype(float)
        b = raster(key, "b1")[ry, rx].astype(float)
        cosine = np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b))
        info["angle"] = round(float(np.degrees(np.arccos(np.clip(cosine, -1, 1)))), 3)
    em = emit(key)
    if em["available"]:
        try:
            i, j = locate(em["bounds"], em["shape"], lat, lon)
        except ValueError:
            return info
        info["emit"] = dict(
            **center(em["bounds"], em["shape"], i, j),
            nm=em["nm"],
            values=numbers(raster(key, "emit")[i, j]),
            uncertainty=numbers(raster(key, "unc")[i, j]),
            mask=numbers(raster(key, "mask")[i, j]),
            id=em["id"],
            time=em["time"]
        )
    return info


def colors(palette):
    return np.array([list(bytes.fromhex(h[1:])) for h in palette], dtype="u1")


def paint(values, layer):
    if layer == "stress":
        return np.dstack((colors(COLORS)[values], (values != 4).astype("u1") * 255))
    if layer == "persistent":
        return np.dstack(
            (np.broadcast_to([246, 135, 77], (*values.shape, 3)), values * 255)
        ).astype("u1")
    lo, hi = RANGES.get(layer, [-0.25, 0.25])
    ramp = colors(DIFF if layer.startswith("delta") else RAMP)
    if layer in ("MSI", "deltaMSI"):
        ramp = ramp[::-1]
    u = np.nan_to_num(np.clip((values - lo) / (hi - lo), 0, 1))
    channels = [np.interp(u, np.linspace(0, 1, len(ramp)), a) for a in ramp.T]
    return np.dstack([*channels, np.isfinite(values) * 255]).astype("u1")


def sample(meta, layer, t, j, i):
    key = meta["key"]
    if layer == "emit":
        return raster(key, "emitRgb")[j, i]
    if layer == "rgb":
        return raster(key, "rgb" + str(t))[j, i]
    if layer in ("stress", "persistent"):
        v = raster(key, layer)[j, i]
    else:
        change = layer.startswith("delta")
        name = layer.removeprefix("delta")
        v = raster(key, "delta" if change else "idx" + str(t))[NAMES.index(name), j, i]
    return paint(v, layer)


@lru_cache(256)
def tile(key, version, layer, t, z, x, y):
    meta = read_json(CACHE / key / "meta.json")
    geo = emit(key) if layer == "emit" else meta
    w, s, e, n = geo["bounds"]
    h, width = geo["shape"]
    ticks = (np.arange(256) + 0.5) / 256
    lon = (x + ticks) * 360 / (2**z) - 180
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (y + ticks) / (2**z)))))
    i = np.floor((lon - w) * width / (e - w)).astype(int)
    j = np.floor((n - lat) * h / (n - s)).astype(int)
    inside = ((j >= 0) & (j < h))[:, None] & ((i >= 0) & (i < width))
    data = np.zeros((256, 256, 4), dtype="u1")
    if inside.any():
        vals = sample(
            meta, layer, t, j.clip(0, h - 1)[:, None], i.clip(0, width - 1)[None, :]
        )
        data[..., : vals.shape[-1]] = vals
        if vals.shape[-1] == 3:
            data[..., 3] = 255
        data[~inside] = 0
    buf = BytesIO()
    Image.fromarray(data).save(buf, format="PNG", compress_level=2)
    return buf.getvalue()
