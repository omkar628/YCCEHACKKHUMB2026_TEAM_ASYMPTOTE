"""Discover V001 and geolocate an AOI from one matched NASA product triplet."""

import argparse, os, time
from contextlib import ExitStack
from pathlib import Path
import requests
import numpy as np
import netCDF4
from dotenv import load_dotenv
from .prepare import CACHE, DATA, read_json, write_json
from .science import rgb


def discover(bounds):
    r = requests.get(
        "https://cmr.earthdata.nasa.gov/search/granules.json",
        params={
            "short_name": "EMITL2ARFL",
            "version": "001",
            "bounding_box": ",".join(map(str, bounds)),
            "sort_key": "-start_date",
            "page_size": 150,
        },
        timeout=40,
    )
    r.raise_for_status()
    return r.json()["feed"]["entry"]


def gather(block, x, y, valid):
    out = np.full((*x.shape, block.shape[-1]), np.nan, "f4")
    out[valid] = block[y[valid], x[valid]]
    return out


def extract(files, bounds, out):
    with ExitStack() as stack:
        r, u, m = [stack.enter_context(netCDF4.Dataset(str(p))) for p in files]
        params = r.groups["sensor_band_parameters"]
        nm = np.asarray(params["wavelengths"][:], float)
        good = np.asarray(params["good_wavelengths"][:]) == 1
        if len(nm) != 285 or not np.all(np.diff(nm) > 0):
            raise ValueError("Invalid V001 wavelengths")
        loc = r.groups["location"]
        west, dx, rx, north, ry, dy = map(float, r.geotransform)
        if rx or ry or dx <= 0 or dy >= 0:
            raise ValueError("Unsupported EMIT grid")
        w, s, e, n = bounds
        rows, cols = loc["glt_x"].shape
        x0 = max(0, int((w - west) / dx))
        x1 = min(cols, int(np.ceil((e - west) / dx)))
        y0 = max(0, int((n - north) / dy))
        y1 = min(rows, int(np.ceil((s - north) / dy)))
        if x0 >= x1 or y0 >= y1:
            raise ValueError("No EMIT grid overlap")
        x, y = [
            np.ma.filled(loc[k][y0:y1, x0:x1], 0).astype("i4") - 1
            for k in ["glt_x", "glt_y"]
        ]
        h, width, _ = r["reflectance"].shape
        valid = (x >= 0) & (x < width) & (y >= 0) & (y < h)
        if not valid.any():
            raise ValueError("No valid GLT entries")
        left, top = x[valid].min(), y[valid].min()
        win = (slice(top, y[valid].max() + 1), slice(left, x[valid].max() + 1))
        x -= left
        y -= top

        def read(var):
            return gather(np.ma.filled(var[win].astype("f4"), np.nan), x, y, valid)

        flags = read(m["mask"])
        usable = valid & (flags[:, :, [0, 1, 2, 3, 4, 7]] == 0).all(axis=2)
        if not usable.any():
            raise ValueError("All overlapping EMIT pixels masked")
        rf = read(r["reflectance"])
        candidates = [
            "reflectance_uncertainty",
            "reflectance_uncert",
            "uncertainty",
            "reflectance",
        ]
        unc_name = next((name for name in candidates if name in u.variables), None)
        if not unc_name or u[unc_name].shape != r["reflectance"].shape:
            raise ValueError("Check EMIT uncertainty dimensions")
        unc = read(u[unc_name])
        bad = (
            (~usable[:, :, None])
            | (~good)
            | (rf <= -999)
            | (unc < 0)
            | ~np.isfinite(unc + rf)
        )
        if "band_mask" in m.variables:
            bits = read(m["band_mask"])
            bad |= np.unpackbits(np.nan_to_num(bits).astype("u1"), axis=-1)[
                ..., : len(nm)
            ].astype(bool)
        rf[bad] = np.nan
        unc[bad] = np.nan
        if not np.isfinite(rf).any():
            raise ValueError("No usable spectrum")
        for k, arr in [("emit", rf), ("unc", unc), ("mask", flags)]:
            np.save(out / (k + ".npy"), arr)
        colors = [rf[..., np.argmin(abs(nm - wl))] for wl in [665, 560, 490]]
        np.save(
            out / "emitRgb.npy",
            np.dstack(
                (
                    rgb(*colors),
                    np.isfinite(np.stack(colors)).all(axis=0).astype("u1") * 255,
                )
            ),
        )
        return dict(
            nm=nm.tolist(),
            bounds=[west + x0 * dx, north + y1 * dy, west + x1 * dx, north + y0 * dy],
            shape=list(x.shape),
            usable=int(np.isfinite(rf).any(axis=2).sum()),
        )


def run(key, download, index):
    load_dotenv(DATA.parent / ".env")
    out = CACHE / key
    meta = read_json(out / "meta.json")
    state = {"available": False, "status": "Discovery pending"}
    start = time.perf_counter()
    try:
        hits = discover(meta["bounds"])
        state.update(
            query_s=round(time.perf_counter() - start, 3),
            candidates=[a["title"] for a in hits],
        )
        if not hits:
            state.update(status="No V001 catalog overlap")
            return
        item = hits[index]
        state.update(id=item["title"], time=item["time_start"])
        urls = [
            l["href"]
            for l in item["links"]
            if l["href"].startswith("https://data.lpdaac.earthdatacloud.nasa.gov/")
            and l["href"].endswith(".nc")
        ]
        urls = [
            next(u for u in urls if Path(u).name.startswith("EMIT_L2A_" + k + "_001_"))
            for k in ["RFL", "RFLUNCERT", "MASK"]
        ]
        folder = DATA / "imports" / item["title"]
        paths = [folder / Path(url).name for url in urls]
        if not all(p.exists() for p in paths):
            state.update(
                status="NASA catalog match only. Earthdata login and download required."
            )
            if not download:
                return
            folder.mkdir(parents=True, exist_ok=True)
            token = os.getenv("EARTHDATA_TOKEN")
            if token:
                for url, dest in zip(urls, paths):
                    if dest.exists():
                        continue
                    tmp = dest.with_suffix(".part")
                    with requests.get(
                        url,
                        headers={"Authorization": "Bearer " + token},
                        stream=True,
                        timeout=90,
                    ) as stream:
                        stream.raise_for_status()
                        with tmp.open("wb") as f:
                            for chunk in stream.iter_content(1024 * 1024):
                                f.write(chunk)
                    with netCDF4.Dataset(str(tmp)) as check:
                        if "location" not in check.groups:
                            raise ValueError("Unexpected NASA file")
                    tmp.replace(dest)
            else:
                import earthaccess

                try:
                    auth = earthaccess.login(
                        strategy=(
                            "environment"
                            if os.getenv("EARTHDATA_USERNAME")
                            else "netrc"
                        )
                    )
                except Exception:
                    state.update(
                        status="No Earthdata login available. Configure a local NASA token or netrc for V001 downloads."
                    )
                    return
                if not auth.authenticated:
                    return
                earthaccess.download(urls, local_path=folder, threads=2)
        state.update(
            **extract(paths, meta["bounds"], out),
            available=True,
            status="GLT aligned · V001 · 60 m",
        )
    except Exception as exc:
        state.update(
            status=f"{type(exc).__name__} during EMIT access. Check Earthdata login, overlap and product files."
        )
    finally:
        print(
            key, state["status"], len(state.get("candidates", [])), state.get("query_s")
        )
        path = out / "emit.json"
        if (
            path.exists()
            and read_json(path).get("available")
            and not state["available"]
        ):
            write_json(out / "last_attempt.json", state)
        else:
            write_json(path, state)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--region", default="nagpur")
    p.add_argument("--download", action="store_true")
    p.add_argument("--index", type=int, default=0)
    args = p.parse_args()
    if args.region not in [d.name for d in CACHE.iterdir() if d.is_dir()]:
        p.error("Prepare region first")
    run(args.region, args.download, args.index)
