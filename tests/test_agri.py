import numpy as np
import pytest
import xarray as xr
from fastapi.testclient import TestClient
from backend.main import app, REGIONS
from backend.store import raster
from pipeline.science import *
from pipeline.emit import gather
from pipeline.phase1_ingest import _processing_offset
from types import SimpleNamespace

client = TestClient(app)


def test_formulas():
    b = {
        k: np.array([v], dtype="f4")
        for k, v in zip(BANDS, [0.1, 0.1, 0.2, 0.3, 0.3, 0.4, 0.6, 0.5, 0.4, 0.3])
    }
    assert np.allclose(
        indices(b).ravel(),
        [0.5, 0.25, 1 / (0.6 + 1.2 - 0.75 + 1), 0.6 / 1.3, 0.2, 2 / 3],
    )
    assert np.isnan(divide(b["B04"], np.zeros(1))[0])


def test_scaling_and_order():
    assert _processing_offset(
        SimpleNamespace(properties={"s2:processing_baseline": "04.00"}),
        SimpleNamespace(extra_fields={}),
    ) == (0.0001, -0.1)
    assert spectral_order(BANDS, NM) == list(range(10))
    with pytest.raises(ValueError):
        spectral_order(BANDS, NM[::-1])


def test_exclusions():
    s = np.full((15, 15), 4)
    b = {k: np.full(s.shape, 0.3) for k in BANDS}
    i = np.full((6, *s.shape), 0.55)
    s[0, :12] = np.arange(12)
    s[7, 7] = 9
    s[11, 10] = 3
    a = eligible(s, b, i, np.ones_like(s, bool))
    assert a[-1, 0] and not a[0, 5] and not a[7, 8] and not a[11, 10] and not a[0, 6]
    b["B04"][-1, 0] = np.nan
    assert not eligible(s, b, i, np.ones_like(s, bool))[-1, 0]


def test_glt_and_alignment():
    xx = np.array([[1, 0]])
    out = gather(np.array([[[1], [2]]]), xx, xx * 0, xx > 0)
    assert out[0, 0, 0] == 2 and np.isnan(out[0, 1, 0])
    a = xr.Dataset(
        coords={"lat": [2, 1], "lon": [3, 4]}, attrs={"datetime": "2026-01-01"}
    )
    b = a.assign_attrs(datetime="2026-02-01")
    validate_grid(a, b)
    with pytest.raises(ValueError):
        validate_grid(a, b.assign_coords(lon=[2, 3]))
    with pytest.raises(ValueError):
        validate_grid(b, a)
    assert locate([0, 0, 2, 2], [2, 2], 1.6, 0.1) == (0, 0)
    with pytest.raises(ValueError):
        locate([0, 0, 2, 2], [2, 2], 3, 0.1)


def test_temporal_and_masked_score():
    a = np.full((6, 2, 2), 0.75, dtype="f4")
    b = a - 0.4
    z = np.zeros((2, 2))
    ok = np.array([[True, False], [True, True]])
    prev = {"B08": z + 0.55, "B11": z + 0.15}
    cur = {"B08": z + 0.25, "B11": z + 0.45}
    score, level, _ = compare(a, b, prev, cur, ok, [0.8, 0.6])
    assert level[0, 0] == 3 and level[0, 1] == 4 and np.isnan(score[0, 1])
    assert compare(b, a, cur, prev, ok, [0.8, 0.6])[1][0, 0] == 0


@pytest.mark.parametrize(
    "route",
    [
        "health",
        "regions",
        "satellite/observations",
        "satellite/coverage",
        "crop/health",
        "crop/indices",
        "crop/stress",
        "crop/change-detection",
        "spectral/reference",
        "temporal/history",
        "reports",
        "data/status",
    ],
)
def test_api(route):
    assert client.get("/api/" + route).status_code == 200


def test_pixel():
    for key, m in REGIONS.items():
        if not m["points"]:
            continue
        pt = m["points"][0]
        p = client.get("/api/spectral/pixel", params={"region": key, **pt}).json()
        y, x = locate(m["bounds"], m["shape"], p["lat"], p["lon"])
        assert p["level"] == pt["level"] and p["dates"][0]["scl"] == 4
        for t in (0, 1):
            assert np.allclose(
                raster(key, "b" + str(t))[y, x], p["dates"][t]["values"], atol=1e-6
            )
        assert np.isclose(
            p["delta"]["NDVI"],
            p["dates"][1]["indices"]["NDVI"] - p["dates"][0]["indices"]["NDVI"],
            atol=1e-6,
        )


def test_errors():
    assert client.get("/api/spectral/pixel?lat=0&lon=0").status_code == 422
    assert client.get("/api/data/status?region=unknown").status_code == 404
    assert client.get("/api/tiles/nagpur/fake/1/8/3/4.png").status_code == 404
    assert (
        client.post(
            "/api/reports/generate", json={"region": "nagpur", "t": 4}
        ).status_code
        == 422
    )
    assert client.get("/docs").status_code == 200
