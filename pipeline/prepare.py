"""Build local analysis products once. No network access at runtime."""

import json, time, hashlib, sys
from pathlib import Path
from datetime import datetime
import numpy as np
from PIL import Image
import xarray as xr
from .science import (
    BANDS,
    LEGACY,
    NAMES,
    center,
    compare,
    eligible,
    indices,
    rgb,
    spectral_order,
    validate_grid,
)

DATA = Path(__file__).resolve().parents[1] / "data"
CACHE = DATA / "analysis"
TITLES = {
    "nagpur": "Nagpur · original pair",
    "nagpur_same_orbit": "Nagpur",
    "r_25.318_82.974": "Varanasi",
    "r_22.180_94.374": "94.374° E study area",
    "kalmeshwar": "Kalmeshwar",
}


def read_json(p):
    return json.loads(p.read_text(encoding="utf8"))


def write_json(p, obj):
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, allow_nan=False, indent=2), encoding="utf8")
    tmp.replace(p)


def avg(arr):
    return round(float(np.nanmean(arr)), 5) if np.isfinite(arr).any() else None


def regions():
    return {
        "nagpur": DATA,
        **{
            p.name: p
            for p in sorted((DATA / "regions").glob("*"))
            if (p / "s2_cube_t2.nc").exists()
        },
    }


def ref_pixel(mask, ndvi):
    if not mask.any():
        return None
    threshold = np.quantile(ndvi[mask], 0.85)
    yy, xx = np.where(mask & (ndvi >= threshold))
    if not len(yy):
        return None
    j = np.argmin((yy - mask.shape[0] / 2) ** 2 + (xx - mask.shape[1] / 2) ** 2)
    return int(yy[j]), int(xx[j])


def prepare(key, folder, force=False):
    start = time.perf_counter()
    out = CACHE / key
    out.mkdir(parents=True, exist_ok=True)
    paths = [folder / f"s2_cube_t{i}.nc" for i in [1, 2]]
    cover = folder / "worldcover.npy"
    stamps = [*paths, cover, Path(__file__), Path(__file__).with_name("science.py")]
    digest = hashlib.sha256(
        str([p.stat().st_mtime_ns if p.exists() else None for p in stamps]).encode()
    ).hexdigest()[:12]
    manifest = out / "meta.json"
    expected = [
        "crop",
        "delta",
        "terms",
        "score",
        "stress",
        "persistent",
        *[f"{k}{t}" for k in ("idx", "rgb", "scl", "b") for t in (0, 1)],
    ]
    complete = all((out / (name + ".npy")).is_file() for name in expected) and all(
        (out / f"rgb{i}.jpg").exists() for i in [0, 1]
    )
    if (
        complete
        and not force
        and manifest.exists()
        and read_json(manifest)["version"] == digest
    ):
        print("Cached", key)
        return
    dates = []
    arrays = []
    elapsed = 0
    with xr.open_dataset(paths[0]) as first, xr.open_dataset(paths[1]) as last:
        validate_grid(first, last)
        shape = (first.sizes["lat"], first.sizes["lon"])
        bounds = json.loads(first.bbox)
        w, s, e, n = bounds
        if (
            first.crs != "EPSG:4326"
            or last.crs != first.crs
            or not np.allclose(json.loads(last.bbox), bounds)
        ):
            raise ValueError("CRS or bounds mismatch")
        for axis, lo, hi, k in [("lon", w, e, shape[1]), ("lat", n, s, shape[0])]:
            if not np.allclose(
                first[axis],
                lo + (np.arange(k) + 0.5) * (hi - lo) / k,
                rtol=0,
                atol=1e-6,
            ):
                raise ValueError("Grid transform mismatch")
        crop = np.load(cover) == 40 if cover.exists() else np.ones(shape, bool)
        if crop.shape != shape:
            raise ValueError("Check land cover grid")
        np.save(out / "crop.npy", crop)
        dy = np.deg2rad((n - s) / shape[0])
        lat = np.deg2rad(first.lat.values)
        areas = (
            6371008.8**2
            * np.deg2rad((e - w) / shape[1])
            * (np.sin(lat + dy / 2) - np.sin(lat - dy / 2))
            / 10000
        )

        def hectares(m):
            return round(float(np.dot(areas, m.sum(axis=1))), 2)

        for t, ds in enumerate([first, last]):
            names = json.loads(ds.attrs.get("bands", json.dumps(LEGACY)))
            order = spectral_order(names, ds.wavelength.values)
            arr = np.ascontiguousarray(ds.reflectance.values[..., order], dtype="f4")
            scl = ds.scl.values.astype("u1")
            b = dict(zip(BANDS, np.moveaxis(arr, 2, 0)))
            np.save(out / f"b{t}.npy", arr)
            np.save(out / f"scl{t}.npy", scl)
            im = rgb(b["B04"], b["B03"], b["B02"])
            im[scl == 0] = 0
            np.save(out / f"rgb{t}.npy", im)
            Image.fromarray(im).save(out / f"rgb{t}.jpg", quality=93)
            tick = time.perf_counter()
            idx = indices(b)
            elapsed += time.perf_counter() - tick
            valid = eligible(scl, b, idx, crop)
            idx[:, ~valid] = np.nan
            np.save(out / f"idx{t}.npy", idx)
            arrays.append((idx, b, valid))
            dates.append(
                dict(
                    id=ds.scene_id,
                    time=ds.attrs["datetime"],
                    satellite=ds.scene_id[:3],
                    orbit=ds.scene_id.split("_")[3],
                    nm=ds.wavelength.values[order].tolist(),
                    ha=hectares(valid),
                    cloud=round(float(np.isin(scl, [8, 9, 10]).mean() * 100), 3),
                    masked=int((~valid).sum()),
                    legacy="bands" not in ds.attrs,
                    means={name: avg(v) for name, v in zip(NAMES, idx)},
                )
            )
    a, ba, ma = arrays[0]
    b, bb, mb = arrays[1]
    valid = ma & mb
    gap = (
        datetime.fromisoformat(dates[1]["time"]).date()
        - datetime.fromisoformat(dates[0]["time"]).date()
    ).days
    if not 1 <= gap <= 45:
        valid[:] = False
    for obs, idx in zip(dates, [a, b]):
        obs["paired"] = {name: avg(v[valid]) for name, v in zip(NAMES, idx)}
        obs["lowHa"] = hectares(valid & (idx[0] < 0.50) & (idx[1] < 0.30))
    ref = ref_pixel(valid & (b[0] >= 0.5) & (b[1] >= 0.2), b[0])
    refvalues = b[:, ref[0], ref[1]] if ref else np.zeros(6)
    score, classes, terms = compare(a, b, ba, bb, valid, refvalues)
    delta = b - a
    delta[:, ~valid] = np.nan
    persistent = valid & (a[0] < 0.50) & (b[0] < 0.50) & (a[1] < 0.30) & (b[1] < 0.30)
    for name, v in dict(
        score=score, stress=classes, terms=terms, delta=delta, persistent=persistent
    ).items():
        np.save(out / (name + ".npy"), v)
    # One highest scoring measured point per spatial block.
    points = []
    block = max(10, shape[0] // 10)
    for y in range(0, shape[0], block):
        for x in range(0, shape[1], block):
            sub = score[y : y + block, x : x + block]
            if not (sub >= 15).any():
                continue
            i, j = np.unravel_index(np.nanargmax(sub), sub.shape)
            points.append(
                dict(
                    **center(bounds, shape, y + i, x + j),
                    score=round(float(sub[i, j]), 2),
                    level=int(classes[y + i, x + j]),
                )
            )
    points = sorted(points, key=lambda p: -p["score"])[:10]
    baseline = (bb["B08"] < 0.25) & np.isfinite(bb["B08"]) & (bb["B08"] > 0)
    flags = (classes >= 1) & (classes <= 3)
    summary = dict(
        version=digest,
        key=key,
        name=TITLES.get(key, key.replace("_", " ").title()),
        dates=dates,
        bounds=bounds,
        shape=shape,
        bands=BANDS,
        native=[10, 10, 10, 20, 20, 20, 10, 20, 20, 20],
        gap=gap,
        cover=cover.exists(),
        cropHa=hectares(crop) if cover.exists() else None,
        area=hectares(valid),
        total=hectares(np.ones(shape, bool)),
        counts=[int((classes == i).sum()) for i in range(5)],
        ha=[hectares(classes == i) for i in range(5)],
        reference=center(bounds, shape, *ref) if ref else None,
        points=points,
        quality=(
            "Different orbits"
            if dates[0]["orbit"] != dates[1]["orbit"]
            else "Same orbit"
        ),
        change={
            k: dict(
                mean=avg(d),
                up=hectares(d < -0.05 if k == "MSI" else d > 0.05),
                down=hectares(d > 0.05 if k == "MSI" else d < -0.05),
            )
            for k, d in zip(NAMES, delta)
        },
        persistent=hectares(persistent),
        baseline=dict(
            raw=int(baseline.sum()),
            excluded=int((baseline & ~valid).sum()),
            common=int((baseline & valid).sum()),
            flags=int(flags.sum()),
            overlap=int((flags & baseline).sum()),
        ),
        index_ms=round(elapsed * 1000, 1),
        prepare_s=round(time.perf_counter() - start, 2),
        ingestion=(
            read_json(folder / "ingest.json")
            if (folder / "ingest.json").exists()
            else None
        ),
    )
    write_json(manifest, summary)
    print(key, summary["area"], summary["counts"], summary["prepare_s"], flush=True)


if __name__ == "__main__":
    for key, folder in regions().items():
        if (folder / "s2_cube_t2.nc").exists():
            prepare(key, folder, "--force" in sys.argv)
