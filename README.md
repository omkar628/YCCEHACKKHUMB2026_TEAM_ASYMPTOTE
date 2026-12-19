# ORBITAL AGRI INTELLIGENCE

**Seeing Beyond the Visible. Protecting Every Harvest.**

A Windows-local workstation for comparing agricultural surface reflectance, identifying places to inspect and exporting field reports. The default view opens a matched Sentinel-2B pair over Nagpur. Measurements are dated acquisitions. Stress labels are screening categories requiring field checks.

## Start and stop

The current workspace already contains dependencies and cached data. In PowerShell, from the project root, start the application once.

```powershell
Set-Location E:\SDG_01
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
```

Open [Mission Control](http://localhost:3000), [API health](http://localhost:8000/api/health) or [local Swagger](http://localhost:8000/docs). Use a WebGL2-capable browser. The map needs no external service.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\stop.ps1
```

The scripts check ports, track process IDs and creation times in `.run`, and preserve satellite data and generated reports. Logs are in `.run`. If unrelated services own the ports, use `.\start.ps1 -ApiPort 8001 -UiPort 3001` or release the desired ports. Shutdown never stops unrelated containers. There is no database or Docker dependency. A single local operator can use indexed files directly.

## Farmer Agronomic Advisory

In Map Explorer or Spectral Lab, click a point and scroll down the pixel inspector. Choose **English** or **मराठी**. For the automatically selected starting location, use **Get farmer advice**. The advisory compares both Sentinel-2 dates even when the map shows the earlier date or another layer. Check conditions in the field before acting.

To enable AI text, set `GROQ_API_KEY` in the project root `.env` and restart the backend. Keep this file private. A deliberate map selection or ranked site selection automatically requests advice. For eligible samples, the server sends Groq the pixel center, region name, dates, quality flags, stress category and six index pairs with their changes. Requests use your Groq quota. Remove the key and restart for fully local operation. Excluded samples always get a local explanation. Missing credentials, provider failures and rate limits leave the readings available.

## First installation on another Windows machine

Tested with Python 3.10.8 and Node 24.13.0. Install Python and Node first. Use a fresh virtual environment when reproducing.

```powershell
py -3.10 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
```

Satellite files and reports are local and ignored by Git. For an empty clone, either copy the original NetCDF pairs and WorldCover masks into the same directories or run the following from the project root before starting. Downloads need network access.

```powershell
.\.venv\Scripts\python.exe -m pipeline.phase1_ingest --region nagpur_same_orbit --bbox 78.85 20.95 79.15 21.25 --end 2026-12-19
.\.venv\Scripts\python.exe -m pipeline.prepare
.\.venv\Scripts\python.exe -m pipeline.emit --region nagpur_same_orbit
```

The last command discovers EMIT catalog entries. For protected NASA downloads configure a local Earthdata token or netrc as described in [Data pipeline](DATA_PIPELINE.md). Sentinel-2 works independently.

## Follow a result from the map

Open [Result Pipeline](http://localhost:3000/#pipeline) or click a map location and choose **How was this calculated?** in Pixel inspection. Choose any of the six indices to see the reflectance values, formula and change. The score breakdown stays fixed for that pixel. The four action buttons explain the requests behind map clicks, region selection, layer changes and PDF creation. [View a saved Nagpur example](assets/result-pipeline.png).

## Demonstration

1. Open Mission Control. Compare the screened hectares with the much larger study window. Choose one of the ranked coordinates to see it on the map.
2. Select NDRE or NDMI, switch dates and click a crop pixel. Keyboard users can pan with the arrow keys and press Enter to inspect map center. The index table links to the corresponding layers.
3. Open Spectral Lab. Compare measured points with the other acquisition and a reference. Choose a wavelength, drag the range slider and export CSV. EMIT appears only after a valid local triplet is indexed.
4. Open Temporal Intelligence. Look at paired means, then use a delta layer to investigate a location. Switch to Varanasi to see the insufficient-coverage case when those legacy cubes are present.
5. Select a focus date in Field Reports and generate a two-page PDF. History persists under `data/reports`. Data Observatory lists the contributing scenes and masks.

## Verification

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m pip check
npm.cmd --prefix frontend run build
# With the services running on their default ports and Chrome installed
.\.venv\Scripts\python.exe benchmark.py
Push-Location frontend
node verify.mjs
node verify-pipeline.mjs
# Optional live browser test using Groq quota for the indexed Nagpur farm
node verify-advice.mjs
Pop-Location
```

The browser regression script uses the five-region workspace including Kalmeshwar and Varanasi. It creates a local report, saves screenshots and exports under `.run`, and deliberately tests a failed region request in that browser context.

## Reference

- [Pre-rebuild audit](AUDIT.md) and [architecture](ARCHITECTURE.md)
- [Ingestion and storage](DATA_PIPELINE.md)
- [Screening equations](SPECTRAL_METHODOLOGY.md)
- [Endpoints](API_DOCUMENTATION.md) and [evaluation](EVAL_REPORT.md)

The original working sources, including the uncommitted frontend edits, are preserved locally in `.backup/pre-agri.zip`. Original data directories and Git history remain in place.