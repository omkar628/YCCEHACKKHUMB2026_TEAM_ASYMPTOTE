# Evaluation report

**19 December 2026 · Local Windows run · Nagpur**

The pipeline retrieved two real Sentinel-2B L2A observations from Microsoft Planetary Computer. Both cover the same 1,500 × 1,500 analysis grid and share relative orbit R019 and MGRS tile 44QKJ. The original mixed-orbit Nagpur pair remains independently selectable. Its 16 December acquisition contains 1,006,452 SCL no-data cells, which motivated reacquisition on a common orbit.

## Provenance and findings

| Acquisition | Scene | Local cloud fraction | Eligible cropland |
|---|---|---:|---:|
| 18 Nov 2026 | S2B_MSIL2A_20261118T051109_R019_T44QKJ_20261118T084845 | 3.085% | 15,785.99 ha |
| 18 Dec 2026 | S2B_MSIL2A_20261218T051229_R019_T44QKJ_20261218T071131 | 0.062% | 4,002.05 ha |

The rectangular study area covers 103,818.12 ha. The ESA WorldCover 2021 crop mask covers 44,835.39 ha. Requiring clear vegetation and valid reflectance on both dates leaves **61,941 samples or 2,857.31 ha**, about 6.4% of that historical crop mask. The reported change applies only to this subset. In particular, SCL assigns 2,101,354 pixels to bare or built surfaces on the later date. Excluding them prevents bare-soil alerts but may omit harvested or severely damaged fields.

Mean NDVI among paired samples fell from 0.67997 to 0.55185. Paired NDRE fell from 0.48377 to 0.37812. NDMI fell by 0.07272. These movements are consistent with changes in canopy structure, pigments and water content. Seasonal maturation, harvest timing, crop mix and atmospheric residuals can also produce the observed pattern.

| Screening class | Pixels | Approximate ha |
|---|---:|---:|
| Healthy / low change | 10,169 | 468.98 |
| Mild stress | 10,981 | 506.43 |
| Moderate stress | 20,341 | 938.31 |
| Severe anomaly | 20,450 | 943.59 |
| Insufficient data or outside mask | 2,188,059 | 100,960.81 |

The moderate and severe groups together represent about 65.9% of comparable hectares. Treat this high fraction as a reason to check normal crop calendars before dispatching scouts. The stricter two-date low-vigor screen covers just 0.23 ha. The change score and the low-vigor screen answer different questions.

## Baseline and false positives

The baseline flags any finite later B08 reflectance above zero and below 0.25. The implemented method uses the [six-component screen](SPECTRAL_METHODOLOGY.md), with a flag at 15 points or higher. SCL rejects non-vegetation on either date and a two-cell dilation excludes adjacent clouds and shadows. Indices, evidence terms and the WorldCover gate are computed from the local arrays.

| Measurement | Pixel count |
|---|---:|
| Raw single-band flags across the entire window | 1,813,349 |
| Raw flags outside paired eligibility | 1,803,651 |
| Single-band flags within the common mask | 9,698 |
| Multisignal flags within the common mask | 51,772 |
| Flagged by both on the common mask | 7,586 |
| Only the single-band screen | 2,112 |
| Only the multisignal screen | 44,186 |

The excluded raw flags are **potentially confounded observations**, not verified false positives. Within common coverage the change screen triggers much more often. High relative losses from initially bright vegetation can pass a fixed NIR cutoff while triggering the change rule. A stable low-NIR field can behave in the opposite way. No independent crop labels were available. Precision, recall and superiority remain unknown.

Validate with a stratified field survey across the four agreement groups, multiple crop stages and farms. Record field observations close to overpass time, include unflagged controls and keep entire farms and seasons out of calibration. Estimate precision, recall, confidence intervals and lead time at equal scouting capacity. Check for systematic errors near SCL boundaries and recent land-use changes.

## Performance

Measurements are local runs, not service guarantees. No GPU was needed for the pipeline. Chrome ran headless with WebGL software rendering enabled.

| Stage | Recorded result | Scope |
|---|---:|---|
| Sentinel-2 catalog query | 2.67 s | Nagpur, 100-day search |
| Sentinel-2 ingestion | 1,591.47 s | Instrumented elapsed time for both Nagpur windows, signing, reprojection and NetCDF writes. Excludes land cover and an earlier timed-out attempt |
| Smaller area ingestion | 345.44 s | Kalmeshwar, 200 × 200 output cells, two dates, separate 3.14 s query |
| NASA CMR discovery | 0.873 s | 10 Nagpur V001 catalog candidates. No protected transfer |
| Index calculation | 594 ms | Six indices on two Nagpur arrays, excluding I/O, masks and scoring |
| Offline preparation | 6.38 s | Nagpur, uncached products including index stage |
| Map initialization | 469 ms | MapLibre creation to first idle with raster source, excluding module fetch |
| Pixel HTTP retrieval | 6.10 ms median, 8.46 ms p95, 10.57 ms maximum | 100 loopback requests with JSON decoding after 10 warm-ups, rotating among priority pixels |
| ECharts update | 7.7–16.6 ms | Synchronous setOption time, nine browser interactions |
| Cached map click to curve update | **55 ms median, 101 ms maximum** | Nine map events, through API response, React chart update and two animation frames |
| API working set | 174.3 MiB current, 285.4 MiB peak | Windows server process after browser and report testing, excludes browser and offline ingestion |

Browser click samples in milliseconds were 101, 57, 55, 55, 48, 45, 58, 42 and 43. All nine were below the 500 ms target on cached Sentinel-2 data. These observations do not establish performance for a 285-band EMIT product, cold downloads or other hardware. Run `benchmark.py` and `frontend/verify.mjs` as explained in the README.

## Verification and limitations

- **20 tests passed** with three dependency warnings. Coverage includes formulas, zero denominators, scaling, band order, coordinate bounds, spatial and temporal alignment, cloud and soil masking, masked scores, point-to-array agreement, availability, bad inputs and endpoints. The isolated EMIT NetCDF test uses an artificial structure in pytest temporary storage solely to verify indexing, quality flags, uncertainty and bad wavelengths.
- TypeScript and the production build passed. Vite reports large lazy-loaded map and chart bundles. Browser checks exercised six screens, geospatial raster requests, zoom and fit, opacity, index and date switches, spectral selection, date and reference toggles, CSV export, PDF download, Varanasi's empty paired coverage, a deliberately intercepted 503 response, desktop and 390 px mobile layouts, and rendering of the Swagger operation list.
- The two-page PDF was rendered for visual review. A subsequent download matched the local file byte-for-byte. Startup, shutdown and restart preserved the generated report list. No external hosting or database service is required.
- **NASA limitation.** Discovery succeeded. The protected EMIT V001 data could not be downloaded without an Earthdata login. A catalog record cannot establish usable coverage. The real-data GLT path, EMIT overlay, 285-band display, uncertainty values and hyperspectral timing therefore remain unverified. Sentinel-2 supplies all measured results in this report.
- Each prepared area contains two acquisitions. Longer seasonally adjusted series, contemporary parcel boundaries, field validation, additional viewing-angle normalization and an authenticated NASA integration test are the highest-value next improvements.