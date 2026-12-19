"""Loopback-only agriculture API. Run with uvicorn backend.main:app."""

from typing import Literal
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from pathlib import Path
from pydantic import BaseModel, ConfigDict, Field
from anyio import CapacityLimiter, to_thread
from .advisory import Language, advise
from pipeline.science import DEFS, NAMES, COLORS, LABELS, EVIDENCE, WEIGHTS, THRESHOLDS
from pipeline.prepare import CACHE
from .store import catalog, emit, point, tile, RANGES, RAMP, DIFF
from .reports import history, generate, REPORTS

app = FastAPI(title="ORBITAL AGRI INTELLIGENCE", docs_url=None, redoc_url=None)
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"]
)
swagger_ui_path = (
    Path(__file__).resolve().parents[1]
    / "frontend"
    / "node_modules"
    / "swagger-ui-dist"
)
app.mount("/swagger", StaticFiles(directory=swagger_ui_path), name="swagger")
REGIONS = catalog()
DEFAULT_REGION = (
    "nagpur_same_orbit"
    if "nagpur_same_orbit" in REGIONS
    else next(iter(REGIONS), "nagpur")
)


@app.get("/docs", include_in_schema=False)
def docs():
    return get_swagger_ui_html(
        openapi_url="/openapi.json",
        title=app.title,
        swagger_js_url="/swagger/swagger-ui-bundle.js",
        swagger_css_url="/swagger/swagger-ui.css",
        swagger_favicon_url="/swagger/favicon-32x32.png",
        swagger_ui_parameters={"validatorUrl": None},
    )


def get(key):
    if key not in REGIONS:
        raise HTTPException(404, "Region has no prepared observations")
    return REGIONS[key]


@app.get("/api/health")
def health():
    return dict(
        status="ready" if REGIONS else "No prepared regions", regions=len(REGIONS)
    )


@app.get("/api/regions")
def regions():
    return [dict(key=k, name=m["name"], bounds=m["bounds"]) for k, m in REGIONS.items()]


@app.get("/api/data/status")
def status(region: str = DEFAULT_REGION):
    return dict(
        **get(region),
        emit=emit(region),
        definitions=DEFS,
        weights=dict(zip(EVIDENCE, WEIGHTS)),
        thresholds=THRESHOLDS,
        labels=LABELS,
        colors=COLORS,
        ranges=RANGES,
        ramp=RAMP,
        diff=DIFF,
    )


@app.get("/api/satellite/observations")
@app.get("/api/temporal/history")
def observations(region: str = DEFAULT_REGION):
    return get(region)["dates"]


@app.get("/api/satellite/coverage")
def coverage(region: str = DEFAULT_REGION):
    m = get(region)
    return dict(
        bounds=m["bounds"], area_ha=m["area"], total_ha=m["total"], emit=emit(region)
    )


@app.get("/api/crop/health")
def health_map(region: str = DEFAULT_REGION):
    return get(region)


@app.get("/api/crop/indices")
def indices(region: str = DEFAULT_REGION, t: int = Query(1, ge=0, le=1)):
    return dict(definitions=DEFS, observation=get(region)["dates"][t])


@app.get("/api/crop/stress")
def stress(region: str = DEFAULT_REGION):
    m = get(region)
    return dict(labels=LABELS, ha=m["ha"], counts=m["counts"], points=m["points"])


@app.get("/api/crop/change-detection")
def change(region: str = DEFAULT_REGION):
    m = get(region)
    return dict(change=m["change"], persistent_ha=m["persistent"], days=m["gap"])


@app.get("/api/spectral/pixel")
def pixel(
    lat: float = Query(ge=-90, le=90),
    lon: float = Query(ge=-180, le=180),
    region: str = DEFAULT_REGION,
):
    return JSONResponse(sample_pixel(get(region), lat, lon))


def sample_pixel(meta, lat, lon):
    try:
        return point(meta, lat, lon)
    except ValueError as e:
        raise HTTPException(422, str(e))


class AdviceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    region: str = DEFAULT_REGION
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    language: Language = "en"


advice_slots = CapacityLimiter(4)


@app.post("/api/spectral/farmer-advice")
async def farmer_advice(request: AdviceRequest):
    meta = get(request.region)
    sample = await to_thread.run_sync(sample_pixel, meta, request.lat, request.lon)
    return await to_thread.run_sync(
        advise, meta, sample, request.language, limiter=advice_slots
    )


@app.get("/api/spectral/reference")
def reference(region: str = DEFAULT_REGION):
    m = get(region)
    return point(m, **m["reference"]) if m["reference"] else None


@app.get("/api/preview/{region}/{t}")
def preview(region: str, t: int):
    get(region)
    if t not in [0, 1]:
        raise HTTPException(404)
    return FileResponse(CACHE / region / f"rgb{t}.jpg")


@app.get("/api/tiles/{region}/{layer}/{t}/{z}/{x}/{y}.png")
def tiles(region: str, layer: str, t: int, z: int, x: int, y: int):
    m = get(region)
    if t not in (0, 1) or not 0 <= z <= 20 or not 0 <= x < 2**z or not 0 <= y < 2**z:
        raise HTTPException(422, "Bad tile coordinates")
    if layer not in [
        "rgb",
        "stress",
        "persistent",
        *NAMES,
        *["delta" + k for k in NAMES],
    ] and not (layer == "emit" and emit(region)["available"]):
        raise HTTPException(404, "Layer unavailable")
    return Response(
        tile(region, m["version"], layer, t, z, x, y),
        media_type="image/png",
        headers={"Cache-Control": "private, max-age=600"},
    )


class RequestReport(BaseModel):
    region: str
    t: Literal[0, 1] = 1


@app.get("/api/reports")
def reports(region: str = DEFAULT_REGION):
    get(region)
    return history(region)


@app.post("/api/reports/generate")
def create(request: RequestReport):
    return generate(get(request.region), request.t)


@app.get("/api/reports/{region}/{rid}")
def download(region: str, rid: str):
    get(region)
    if not any(x["id"] == rid for x in history(region)):
        raise HTTPException(404, "Unknown report")
    return FileResponse(
        REPORTS / region / (rid + ".pdf"),
        filename="Orbital-" + region + "-" + rid + ".pdf",
    )
