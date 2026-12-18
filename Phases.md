# SDG-01: Orbital Planet Health Monitor — Agriculture Stress (ESA Sentinel-2 L2A)

## Agent-Ready Engineering & Implementation Specification (`phases.md`)

> **Purpose:** This document is the single source of truth for all developers and AI coding agents working on this hackathon project. Follow every phase, schema, and hard constraint strictly.

---

## 1. Mission & Hard Constraints (Non-Negotiable)

* **Chosen Mission:** **Mission A — Agriculture Stress** over an Indian agricultural region (default target: farmland around **Nagpur, Maharashtra, India**, e.g., `bbox = [78.85, 21.00, 79.15, 21.25]`).
* **Data Source:** Real **ESA Sentinel-2 Level-2A (L2A) Cloud-Optimized GeoTIFFs (COGs)** via **Microsoft Planetary Computer STAC** (`collection: sentinel-2-l2a`, zero API key required).
* **Zero Mock Data Rule:** Every map overlay, spectral curve, confounder mask, and metric **MUST** be computed directly from real Sentinel-2 bands saved in local `.nc` / `.tif` cubes. No Google Maps screenshots, no hardcoded GeoJSON pins, no synthetic/fake arrays.
* **Live Stage Latency Rule:** Clicking **any** pixel on the map (`GET /pixel?lat=...&lon=...`) **MUST** return the real 12-band reflectance curve and plot it in **< 500 ms** (target backend response: **< 50 ms** using local memory-mapped/cached `xarray` cubes).
* **No ML Training:** Use deterministic, physics-based spectral signal processing (Red-Edge + NIR + SWIR indices) and `SCL` quality masking.

---

## 2. Tech Stack & Target Directory Structure

### Tech Stack

* **Data & Physics (Python 3.10+):** `pystac-client`, `planetary-computer`, `rasterio`, `rioxarray`, `xarray`, `numpy`, `scipy`, `matplotlib`, `Pillow`
* **Backend API:** `fastapi`, `uvicorn`
* **Frontend Web GIS:** React (Vite) + `leaflet` (2D interactive map) + `plotly.js` / `recharts` (12-band spectral curve) + Tailwind CSS

### Repository Layout

```text
orbital-health-monitor/
├── phases.md
├── EVAL_REPORT.md                 # Auto-generated in Phase 6
├── requirements.txt
├── data/
│   ├── s2_cube_t1.nc              # Aligned 12-band + SCL cube (Date 1 - Baseline/Healthy)
│   ├── s2_cube_t2.nc              # Aligned 12-band + SCL cube (Date 2 - Target/Stressed)
│   └── overlays/
│       ├── rgb_t2.png             # True-color RGB overlay (B04, B03, B02)
│       ├── stress_t2.png          # Color-coded Crop Stress overlay (NDRE + NDMI)
│       ├── confounder_mask.png    # Visual mask of rejected clouds/shadows/roofs/soil
│       └── bounds.json            # Exact [[south, west], [north, east]] + metadata
├── pipeline/
│   ├── phase1_ingest.py           # STAC query, COG windowing, CRS alignment, .nc caching
│   ├── phase2_confounders.py      # SCL mask, bright roof filter, T2-T1 differencing
│   ├── phase3_physics.py          # NDVI, NDRE, NDMI, naive baseline, PNG generation
│   └── phase6_evaluate.py         # Latency benchmark + EVAL_REPORT.md generator
├── backend/
│   └── main.py                    # FastAPI server (<50ms /pixel endpoint + static overlays)
└── frontend/
    └── src/
        ├── App.jsx                # Main 2D Spectral Microscope workspace
        ├── components/
        │   ├── MapView.jsx        # Leaflet 2D map, RGB/Stress toggle, pixel click handler
        │   ├── SpectralChart.jsx  # 12-band wavelength vs. reflectance curve + T1 vs T2
        │   └── DistrictBrief.jsx  # Severity score, trend, exportable action brief
```

---

## 3. Sentinel-2 Band Reference (Exact Wavelengths)

All spectral curves and physics calculations must use these exact Sentinel-2 L2A bands and central wavelengths (in nanometers `nm`). Note: Sentinel-2 L2A surface reflectance integers must be scaled to `[0.0, 1.0]` (typically `raw / 10000.0`, accounting for any offset if applicable, clipped to `[0.0, 1.0]`).

| Band | Name | Central Wavelength (`nm`) | Native Resolution | Primary Role |
| --- | --- | --- | --- | --- |
| `B01` | Coastal Aerosol | `443` | 60 m | Full spectrum |
| `B02` | Blue | `490` | 10 m | True RGB, Roof/Cloud check |
| `B03` | Green | `560` | 10 m | True RGB |
| `B04` | Red | `665` | 10 m | True RGB, NDVI |
| `B05` | Red-Edge 1 | `705` | 20 m | **NDRE (Early Crop Stress)** |
| `B06` | Red-Edge 2 | `740` | 20 m | Red-Edge slope |
| `B07` | Red-Edge 3 | `783` | 20 m | Red-Edge slope |
| `B08` | NIR | `842` | 10 m | **NDVI, NDMI** |
| `B8A` | Narrow NIR | `865` | 20 m | **NDRE** |
| `B09` | Water Vapor | `945` | 60 m | Atmospheric curve |
| `B11` | SWIR 1 | `1610` | 20 m | **NDMI (Crop Moisture), Roof/Soil check** |
| `B12` | SWIR 2 | `2190` | 20 m | Bare soil / dryness check |
| `SCL` | Scene Classification | N/A (Categorical) | 20 m | **Confounder Masking** |

---

## 4. Detailed Implementation Phases

### Phase 1: Data Ingestion, Spatial Alignment & Local Caching (`pipeline/phase1_ingest.py`)

**Goal:** Fetch two cloud-free (or low-cloud `< 15%`) Sentinel-2 L2A dates (`T1` and `T2`, ideally 15–45 days apart during a growing/drying season) over the target Indian agricultural bounding box, align all 12 bands + `SCL` to a single `WGS84 (EPSG:4326)` grid at `20 m` (or `10 m`) resolution, and save as local NetCDF files.

**Steps:**

1. Connect to `https://planetarycomputer.microsoft.com/api/stac/v1` using `pystac_client` with `planetary_computer.sign_inplace`.
2. Search `collections=["sentinel-2-l2a"]` for `bbox` with `eo:cloud_cover < 15`. Pick two distinct dates: `T1` (earlier) and `T2` (later).
3. For each date, open each band asset (`B01`–`B12` + `SCL`) lazily via `rioxarray.open_rasterio()`.
4. Clip each band to the target `bbox`, reproject/match to a single reference grid (`EPSG:4326`) using `rio.reproject_match()` (use `bilinear` for reflectance bands, `nearest` for `SCL`).
5. Scale reflectance bands to `[0.0, 1.0]` (`float32`).
6. Stack into an `xarray.Dataset` with coordinates:
   * `lat` (1D float array)
   * `lon` (1D float array)
   * `wavelength` (1D float array: `[443, 490, 560, 665, 705, 740, 783, 842, 865, 945, 1610, 2190]`)
   * Data variables: `reflectance(wavelength, lat, lon)` and `scl(lat, lon)`.
7. Save to `data/s2_cube_t1.nc` and `data/s2_cube_t2.nc`. Save exact geographic bounds `[[south, west], [north, east]]` and capture dates to `data/overlays/bounds.json`.

**Acceptance Criteria:**

* `s2_cube_t1.nc` and `s2_cube_t2.nc` exist, open instantaneously with `xr.open_dataset()`, and have identical `(lat, lon)` shapes.

---

### Phase 2: Confounder Suppression & Masking (`pipeline/phase2_confounders.py`)

**Goal:** Eliminate false-positive crop stress alarms caused by clouds, cloud shadows, bright rooftops, water bodies, and bare soil.

**Rules:**

1. **SCL Quality Mask (Sentinel-2 Scene Classification):**
   * Reject `SCL` values: `0` (No data), `1` (Saturated/defective), `2` (Dark area), `3` (Cloud shadow), `5` (Not vegetated / bare soil), `6` (Water), `7` (Unclassified), `8` (Cloud medium prob), `9` (Cloud high prob), `10` (Thin cirrus), `11` (Snow/ice).
   * Valid farmland pixels require `SCL == 4` (Vegetation) in at least `T1` (so we track crops that were growing in `T1` and became stressed by `T2`), while rejecting clouds/shadows (`3, 8, 9, 10`) in **both** `T1` and `T2`.
2. **Bright Rooftop / Specular Filter:**
   * Reject any pixel where visible brightness is abnormally high and flat: `(B02 > 0.25) & (B03 > 0.25) & (B04 > 0.25)` or `(B11 > 0.45)`.
3. **Multi-Temporal Differencing (`T2 - T1`):**
   * Compute `delta_NDRE = NDRE_t2 - NDRE_t1` and `delta_NDMI = NDMI_t2 - NDMI_t1`. Static urban/non-crop features show near-zero vegetation change and are filtered out.
4. Output a boolean `valid_farmland_mask` and a categorical `rejection_reason` grid (`"Valid Farmland"`, `"Cloud/Cirrus"`, `"Cloud Shadow"`, `"Bare Soil/Urban"`, `"Bright Rooftop"`, `"Water"`).

---

### Phase 3: Physical Spectral Engine & Overlay Generation (`pipeline/phase3_physics.py`)

**Goal:** Compute authentic crop stress indices, compare against a naive single-band baseline, and render crisp PNG map overlays.

**Physics Formulas (all vectorized in NumPy/`xarray`, adding `1e-6` to denominators to prevent divide-by-zero):**

* **NDVI (General Greenness):**

  $$
  \text{NDVI} = \frac{B08 - B04}{B08 + B04}
  $$
* **NDRE (Red-Edge Chlorophyll / Early Stress):**

  $$
  \text{NDRE} = \frac{B8A - B05}{B8A + B05}
  $$
* **NDMI (SWIR Canopy Moisture / Water Stress):**

  $$
  \text{NDMI} = \frac{B08 - B11}{B08 + B11}
  $$
* **Composite Crop Stress Severity Score (`0.0` = Healthy to `1.0` = Severe Stress):** Combine low `NDRE_t2`, low `NDMI_t2`, and negative temporal drops (`delta_NDRE < -0.05` or `delta_NDMI < -0.05`) strictly on `valid_farmland_mask == True`.

**Naive Single-Band Baseline (Required for Rubric):**

* Compute `naive_flag = (B08_t2 < 0.25)` with **no** `SCL` or rooftop filtering.
* Count how many pixels `naive_flag` falsely marks as stressed inside known confounder zones (clouds, shadows, roofs, bare soil) vs. how many our filtered pipeline marks. Compute **Confounder Rejection Rate (%)**.

**PNG Overlays (`data/overlays/`):**

1. `rgb_t2.png`: Stack `(B04, B03, B02)`, apply 2nd–98th percentile contrast stretch, save as RGBA PNG.
2. `stress_t2.png`: Map valid farmland stress scores using a `RdYlGn_r` colormap (Green = Healthy, Yellow/Orange = Early Stress, Red = Severe Stress); set all masked/confounder pixels to transparent (`alpha = 0`).
3. `confounder_mask.png`: Highlight rejected clouds/shadows/roofs in semi-transparent gray/magenta for visual debugging.

---

### Phase 4: Real-Time FastAPI Backend (`backend/main.py`)

**Goal:** Serve pre-rendered PNG overlays and return live 12-band pixel curves in **< 50 ms**.

**Startup Optimization:**

* Load `s2_cube_t1.nc`, `s2_cube_t2.nc`, and the precomputed masks into memory once at FastAPI startup (`lifespan` event) so every `/pixel` query is an in-memory `xarray.sel(..., method="nearest")` lookup taking **\~5–20 ms**.

**Required Endpoints:**

1. `GET /metadata`
   * Returns `bounds` (`[[south, west], [north, east]]`), `dates` (`t1`, `t2`), and region name.
2. `GET /layers/{layer_name}`
   * Serves `rgb_t2.png`, `stress_t2.png`, and `confounder_mask.png` as `image/png`.
3. `GET /pixel?lat={float}&lon={float}`
   * Measures exact server execution time in milliseconds (`latency_ms`).
   * Returns JSON:

     ```json
     {
       "lat": 21.145,
       "lon": 79.088,
       "latency_ms": 12.4,
       "status": "Valid Farmland",
       "is_confounder": false,
       "scl_class": 4,
       "wavelengths_nm": [443, 490, 560, 665, 705, 740, 783, 842, 865, 945, 1610, 2190],
       "reflectance_t1": [0.03, 0.04, 0.07, 0.05, 0.14, 0.32, 0.41, 0.48, 0.49, 0.42, 0.22, 0.11],
       "reflectance_t2": [0.04, 0.05, 0.08, 0.09, 0.16, 0.24, 0.29, 0.34, 0.35, 0.31, 0.28, 0.18],
       "indices": {
         "ndvi_t1": 0.81, "ndvi_t2": 0.58,
         "ndre_t1": 0.55, "ndre_t2": 0.37,
         "ndmi_t1": 0.37, "ndmi_t2": 0.09
       },
       "severity_score": 0.72,
       "diagnosis": "Moderate-to-High Water & Chlorophyll Stress (Red-Edge & SWIR drop detected)"
     }
     ```
4. `GET /brief`
   * Returns the district-level summary: total farmland area analyzed, % healthy vs. early stress vs. severe stress, temporal trend (`T1 -> T2`), top stressed coordinates, and actionable recommendations for local agricultural officers.

---

### Phase 5: 2D "Spectral Microscope" Web App (`frontend/`)

**Goal:** A crisp, responsive 2D web GIS interface with zero clutter and instant visual proof for judges.

**UI Layout (3-Panel Workspace):**

1. **Left / Main Panel — 2D Interactive Map (`MapView.jsx`):**
   * Base map: OpenStreetMap / CartoDB Dark Matter tiles via `Leaflet`.
   * Overlay controls: Toggle/slider between **True RGB (`rgb_t2.png`)**, **Crop Stress (`stress_t2.png`)**, and **Confounder Mask (`confounder_mask.png`)** draped over exact `bounds`.
   * Clicking anywhere drops a crosshair marker and calls `GET /pixel?lat=...&lon=...`.
2. **Right Panel — Spectral Microscope (`SpectralChart.jsx`):**
   * Displays a badge showing `status` (e.g., `Valid Farmland` in green, or `Rejected: Cloud/Bright Roof` in gray/red) and live `latency_ms` (e.g., `18 ms`).
   * Plots **Wavelength (`nm`) vs. Reflectance (`0.0–1.0`)** with **two overlaid curves**: `T1` (dashed baseline) and `T2` (solid current), highlighting the **Red-Edge (`705–783 nm`)** and **SWIR (`1610 nm`)** stress zones.
   * Displays `NDVI`, `NDRE`, `NDMI`, and temporal delta cards.
3. **Bottom / Modal Panel — District Action Brief (`DistrictBrief.jsx`):**
   * Shows overall district severity score, % area affected, and plain-English intervention steps.
   * Includes an **"Export District Brief (.md / .txt)"** download button.

---

### Phase 6: Quantitative Evaluation & `EVAL_REPORT.md` (`pipeline/phase6_evaluate.py`)

**Goal:** Run automated verification against the hackathon rubric and write `EVAL_REPORT.md`.

**Script Outputs to `EVAL_REPORT.md`:**

1. **Dataset & Physics Provenance:** Exact Sentinel-2 STAC item IDs, capture dates (`T1`, `T2`), bounding box, and spectral formulas used.
2. **Confounder False-Positive Rejection:** Table comparing **Naive Single-Band Thresholding (`B08 < 0.25`)** vs. **SCL + Bright Roof + Multi-Temporal Pipeline**, reporting total confounder pixels tested and **False-Positive Rejection Rate (%)**.
3. **RGB Lead-Time / Early Detection Gain:** Count of farmland pixels that still appear green in RGB (`NDVI > 0.5` / high greenness) but are already flagged by **Red-Edge (`NDRE`)** and **SWIR (`NDMI`)** drops.
4. **Live Latency Benchmark:** Programmatically fire 100 random `(lat, lon)` requests against `GET /pixel` and report `min`, `median`, `p95`, and `max` latency in milliseconds (must confirm `< 500 ms`).

---

## 5. Live Stage Demo Checklist

Before presenting to judges, verify:

* \[ \] Local `.nc` cubes and `.png` overlays load with **zero internet dependency** during the live click test.
* \[ \] Clicking a **farm pixel** plots a real 12-band vegetation curve (dip at Red `665 nm`, steep Red-Edge cliff `705–842 nm`) in `< 500 ms`.
* \[ \] Clicking a **cloud or bright rooftop** immediately shows `Rejected (Confounder)` with a flat, high-reflectance curve.
* \[ \] Side-by-side **RGB vs. Crop Stress** toggle works smoothly.
* \[ \] `EVAL_REPORT.md` is populated with real computed numbers and the **Export District Brief** button downloads a clean report.