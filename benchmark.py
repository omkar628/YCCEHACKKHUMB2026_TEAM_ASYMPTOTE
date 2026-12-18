"""Measure warm loopback lookups, excluding browser and satellite retrieval."""

import argparse
import time
import numpy as np
import requests
import psutil


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--region", default="nagpur_same_orbit")
    p.add_argument("--port", type=int, default=8000)
    a = p.parse_args()
    base = f"http://127.0.0.1:{a.port}/api/"
    session = requests.Session()
    meta = session.get(
        base + "data/status", params={"region": a.region}, timeout=20
    ).json()
    assert meta["points"], "Choose a region with measured alerts"
    results = []
    for i in range(110):
        pt = meta["points"][i % len(meta["points"])]
        start = time.perf_counter()
        response = session.get(
            base + "spectral/pixel",
            params=dict(region=a.region, lat=pt["lat"], lon=pt["lon"]),
            timeout=5,
        )
        response.raise_for_status()
        assert response.json()["level"] == pt["level"]
        if i >= 10:
            results.append(1000 * (time.perf_counter() - start))
    print(
        "100 requests, median/p95/max ms",
        np.percentile(results, [50, 95, 100]).round(2),
    )
    for proc in psutil.process_iter(["name", "cmdline"]):
        try:
            if "backend.main:app" in (proc.info["cmdline"] or []):
                info = proc.memory_info()
                print(
                    proc.pid,
                    "RSS MiB",
                    round(info.rss / 2**20, 1),
                    "peak MiB",
                    round(getattr(info, "peak_wset", 0) / 2**20, 1),
                )
        except psutil.Error:
            pass


if __name__ == "__main__":
    main()
