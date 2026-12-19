# Orbital Agri Intelligence

Compare two Sentinel-2 observations of the same farmland, find places worth scouting, and trace each alert back to the satellite measurements that produced it. The app runs on a Windows workstation and exports spectral data as CSV and field reports as PDF.

[Quick start](#quick-start) · [First installation](#first-installation) · [Worked example](#worked-example) · [Architecture](#architecture-and-tool-stack) · [Troubleshooting](#troubleshooting)

![Mission Control showing the Nagpur satellite image, eligible crop area, stress distribution and ranked scouting locations](assets/mission-control.png)

*The Nagpur example compares 18 November and 18 December 2026. The 65.9% flagged for review refers to the 2,857.3 hectares with usable crop observations on both dates. The full study window covers 103,818.1 hectares.*

## Quick start

Use this path if the Python environment, frontend dependencies and satellite data are already present. For a fresh clone, follow [First installation](#first-installation).

Use **PowerShell from the repository root** unless a step specifies another directory. If the app is already running, open [Mission Control](http://localhost:3000) directly.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
```

The launcher prepares any changed regions, starts the API and web server, and checks that both respond.

| Open | Purpose |
| --- | --- |
| [Mission Control](http://localhost:3000) | Choose a region and inspect ranked locations |
| [Result Pipeline](http://localhost:3000/#pipeline) | Follow a pixel from reflectance to score |
| [API health](http://localhost:8000/api/health) | Confirm the service is ready and check the region count |
| [Interactive API docs](http://localhost:8000/docs) | Inspect request and response schemas |

To stop the tracked services and keep your data and reports, run the following command.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\stop.ps1
```

## First installation

The tested environment uses **Windows, Python 3.10.8, Node.js 24.13.0, npm** and a WebGL2-capable browser. Use a Python 3.10 installation available as `python`. Docker, a database server and API keys are unnecessary for the core workflow.

### 1. Install dependencies

```powershell
python --version
node --version
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd --prefix frontend ci
```

### 2. Prepare a region

Git excludes satellite cubes, crop masks, generated caches and reports. If you have an existing dataset, place `s2_cube_t1.nc`, `s2_cube_t2.nc` and `worldcover.npy` together under `data/regions/<region-id>/`. Otherwise, download the Nagpur example over the internet.

```powershell
.\.venv\Scripts\python.exe -m pipeline.phase1_ingest --region nagpur_same_orbit --bbox 78.85 20.95 79.15 21.25 --end 2026-12-19
```

The bounding box uses **west, south, east, north** in decimal degrees. The end date sets the search window. The pipeline selects two qualifying images 15–45 days apart, so the exact dates depend on catalogue availability. Use a new region ID for a different area or date range. Stop the services before rebuilding active data files.

### 3. Launch and verify

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
Invoke-RestMethod http://localhost:8000/api/health
```

Expect `status` to be `ready` with at least one region. Open [Mission Control](http://localhost:3000). Once data is prepared, browsing, scoring and reporting work locally. [Optional services](#optional-services) add Groq advice and NASA EMIT spectra.

## Worked example

In **Mission Control**, select Nagpur and open the first entry under **Scouting priorities**. For the pictured dataset, this selects **21.01590° N, 78.99030° E**.

| Satellite signal | 18 Nov 2026 | 18 Dec 2026 | Change |
| --- | ---: | ---: | ---: |
| NDVI · green cover | 0.801 | 0.446 | −0.355 |
| NDRE · leaf greenness | 0.607 | 0.271 | −0.336 |
| EVI · dense canopy growth | 0.750 | 0.344 | −0.406 |
| SAVI · soil-adjusted growth | 0.620 | 0.299 | −0.321 |
| NDMI · canopy moisture | 0.387 | 0.014 | −0.373 |
| MSI · moisture stress | 0.442 | 0.973 | +0.531 |

The later image shows less green cover and a possible drop in leaf moisture. The local score is **89.65/100**, classified as a severe anomaly. Check harvest timing, crop stage and root-zone moisture before deciding whether to intervene. The score cannot establish disease, nutrient deficiency or yield loss.

- **Map Explorer** shows pixel quality, both-date changes and the evidence behind the score. Choose **How was this calculated?** to open **Result Pipeline**. [View the calculation screenshot](assets/result-pipeline.png).
- **Spectral Lab** compares measured reflectance with the other date and an available high-vigor reference. Use **CSV** to export the curves.
- **Temporal Intelligence** compares matched crop pixels across the region. **Data Observatory** identifies the source scenes and masks.
- **Field Reports** creates a two-page PDF and keeps report history in `data/reports/`.

### How to read a score

The app computes each change as **later minus earlier**. The score combines six weighted signals. Losses in NDVI, NDRE and NDMI contribute up to 25, 25 and 20 points. Near-infrared loss, shortwave-infrared increase and the gap from a local reference contribute up to 10 points each.

| Score | Display label |
| --- | --- |
| Below 15 | Healthy |
| 15 to below 35 | Mild stress |
| 35 to below 60 | Moderate stress |
| 60 to 100 | Severe anomaly |
| No valid comparison | Insufficient data |

A missing score means the pair failed quality checks. Clouds, shadows, bare surfaces and water can exclude a pixel. Without a WorldCover mask, the app can screen vegetation but withholds farmer advice. See [Spectral methodology](SPECTRAL_METHODOLOGY.md) for formulas and limitations.

## Optional services

Keep credentials in `.env` at the repository root. Use [`.env.example`](.env.example) as a template and preserve any existing entries. Restart the services after changing the configuration. Never commit credentials or put them in frontend variables.

### Farmer advice in English and Marathi

Set `GROQ_API_KEY` to enable advice. In the pixel inspector, select **English** or **मराठी**. The initial selection has a **Get farmer advice** button. A map click or ranked location selection requests advice automatically.

**Data sent to Groq** includes the eligible pixel’s coordinates, region, dates, quality flags, stress category, six index pairs and their changes. These calls consume Groq quota. Rejected pixels receive a local explanation. Leave the key unset to keep analysis local.

The browser loads the spectrum with `GET /api/spectral/pixel`. A separate `POST /api/spectral/farmer-advice` asks the server to look up the measurements again. The server uses `openai/gpt-oss-120b` and can retry an unusable response once with `llama-3.3-70b-versatile`. AI text never changes the measurements, score or PDF.

### NASA EMIT hyperspectral data

EMIT supplies a separate spectrum at its own acquisition time and spatial resolution. Sentinel-2 supplies the crop score. After the region is prepared, run a public catalogue search with the services stopped.

```powershell
.\.venv\Scripts\python.exe -m pipeline.emit --region nagpur_same_orbit
```

Discovery alone does not download a usable spectrum. See [Data pipeline](DATA_PIPELINE.md) for Earthdata authentication, `EARTHDATA_TOKEN`, granule selection and quality checks.

## Architecture and tool stack

[Editable Excalidraw diagrams](Orbital_Agri_Architecture.excalidraw) · [Four-page architecture PDF](Orbital_Agri_Architecture.pdf) · [System design](ARCHITECTURE.md) · [API reference](API_DOCUMENTATION.md)

| Layer | Tools | Where to look |
| --- | --- | --- |
| Satellite ingestion | Planetary Computer STAC, Sentinel-2 L2A, ESA WorldCover, Rasterio, xarray | [phase1_ingest.py](pipeline/phase1_ingest.py) |
| Quality checks and scoring | NumPy, SciPy, NetCDF4 | [prepare.py](pipeline/prepare.py), [science.py](pipeline/science.py) |
| Hyperspectral data | NASA EMIT, Earthaccess | [emit.py](pipeline/emit.py) |
| Local API and raster access | FastAPI, Uvicorn, Pydantic, Pillow, memory-mapped NumPy arrays | [main.py](backend/main.py), [store.py](backend/store.py) |
| User interface | React, TypeScript, Vite, Tailwind CSS, MapLibre GL JS, Apache ECharts | [frontend/src](frontend/src/) |
| Farmer advice | Groq Python SDK, python-dotenv | [advisory.py](backend/advisory.py), [FarmerAdvice.tsx](frontend/src/FarmerAdvice.tsx) |
| Reports | ReportLab, Pillow | [reports.py](backend/reports.py) |

Vite serves the browser on port `3000` and proxies `/api` to FastAPI on port `8000`. The API reads prepared files from `data/analysis/<region-id>/`. Both services bind to loopback. Keep them local because the app has no user authentication.

## Verification

After preparing at least one region, check dependencies, run the Python tests and build the frontend. The advisory unit tests mock Groq.

```powershell
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe -m pytest -q
npm.cmd --prefix frontend run build
```

From the repository root with the default ports active, run `.\.venv\Scripts\python.exe benchmark.py` to measure warm pixel requests for `nagpur_same_orbit`. The [evaluation report](EVAL_REPORT.md) explains the measurement scope.

The optional Playwright checks require Chrome and specific prepared datasets. Run the commands below from the `frontend` directory so screenshots and exports land inside the project. Use `Push-Location frontend` to enter it and `Pop-Location` to return. Map selections may use Groq quota when a key is configured.

| Command | Requirements and effects |
| --- | --- |
| `node verify.mjs` | Uses the multi-region demo including Kalmeshwar and Varanasi. Creates a report and test exports. |
| `node verify-pipeline.mjs` | Uses Nagpur and Varanasi. Checks the score and excluded pixels, then updates `assets/result-pipeline.png`. |
| `node verify-advice.mjs` | Requires the example Nagpur data and a configured Groq key. Makes live English and Marathi requests. |

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| No prepared satellite data | Confirm both NetCDF files exist in the same region folder. Stop the app, run `.\.venv\Scripts\python.exe -m pipeline.prepare` and restart. |
| Region ID already exists | Reuse the existing pair or choose a fresh ID. Ingestion protects existing cubes. |
| Missing crop mask | With services stopped, run `.\.venv\Scripts\python.exe -m pipeline.phase1_ingest --region nagpur_same_orbit --cover-only` for the example region. Restart to rebuild the cache. |
| Port in use | Run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\start.ps1 -ApiPort 8001 -UiPort 3001` and open `http://localhost:3001`. |
| Service record exists | Run the stop command in [Quick start](#quick-start) before restarting. Check `.run/api.err` and `.run/ui.err` for startup errors. |
| Advice unavailable | Check the backend key and restart after edits. HTTP 429 indicates a quota limit. The original measurements remain available. |