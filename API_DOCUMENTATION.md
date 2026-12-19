# Local API

Open [Swagger UI](http://localhost:8000/docs) or [OpenAPI JSON](http://localhost:8000/openapi.json). The browser uses the Vite proxy at /api. Only loopback access is intended. There is no user authentication. Only eligible farmer advice requests use an external AI service.

Use the region key returned by GET /api/regions. The default is `nagpur_same_orbit` when prepared. The older `nagpur` key refers to the original mixed-orbit cubes. All coordinates use WGS84 decimal degrees. The date index t is 0 for the earlier acquisition or 1 for the later acquisition. Missing numerical values are JSON null.

| Method and route | Input | Result |
|---|---|---|
| GET /api/health | none | Readiness and number of indexed regions |
| GET /api/regions | none | Region keys, titles and bounding boxes |
| GET /api/data/status | region | Complete view model, source IDs, dates, mask counts, formulas, score weights, thresholds, color ranges, EMIT status and available timings |
| GET /api/satellite/observations | region | Acquisition records, wavelengths, native source and mean indices |
| GET /api/satellite/coverage | region | Study bounds, comparable hectares, total hectares and EMIT availability |
| GET /api/crop/health | region | Region analysis manifest with quality, evidence and revision |
| GET /api/crop/indices | region, t | Formulas and observation means |
| GET /api/crop/stress | region | Class counts and areas, ranked observations |
| GET /api/crop/change-detection | region | Days, paired mean deltas, improvement, decline and persistent low vigor in hectares |
| GET /api/spectral/pixel | region, lat, lon | Pixel center, two Sentinel-2 vectors, masks, deltas, component strengths, reference angle and optional independent EMIT vector with uncertainty |
| POST /api/spectral/farmer-advice | JSON lat, lon, optional region and language (`en` or `mr`) | Paired observations, eligibility, source, summary, signals and next_step |
| GET /api/spectral/reference | region | Same structure at the high-vigor reference, or null |
| GET /api/temporal/history | region | Two date records with both individual and matched means |
| GET /api/preview/{region}/{t} | path | JPEG browse image |
| GET /api/tiles/{region}/{layer}/{t}/{z}/{x}/{y}.png | path | 256 px XYZ PNG in Web Mercator. Transparent outside coverage |
| GET /api/reports | region | Persistent report list, newest first |
| POST /api/reports/generate | JSON region and t | New report ID, focus date and version. Computes both dates |
| GET /api/reports/{region}/{rid} | path | PDF download for an existing entry |

Layer names are `rgb`, `stress`, `persistent`, each of the six uppercase index names, and `delta` followed by an index such as `deltaNDRE`. The paired layers ignore t. The `emit` layer is available only for an indexed, quality-checked granule. A valid location outside the agricultural mask returns evidence of exclusion. An out-of-bounds location or invalid date returns 422. Unknown regions, layers and report IDs return 404.

## Farmer advice

Send a WGS84 point. The server samples the same prepared rasters as the pixel route. It rejects extra input fields, including client-provided readings. Example from the prepared Nagpur pair, which uses Groq quota when configured.

```json
{"region":"nagpur_same_orbit","lat":21.0159,"lon":78.9903,"language":"en"}
```

The response identifies the pixel center, region name, `t1_date`, `t2_date`, both `scl_class` values, `is_valid_farmland`, `rejection_reason`, `stress_class` and `indices`. Each index carries `t1`, `t2` and `delta` (later minus earlier). Nulls stay null. A successful response includes `language`, `source` (`groq` or `local`) and three plain text fields.

Mapped cropland, clear vegetation on both dates, complete indices and a valid paired score are required. Mild and moderate flags share the Early / Moderate Stress label. Severe anomaly maps to Severe Stress. Exclusions return HTTP 200 and Suppressed Confounder without contacting Groq. Missing configuration returns 503, quota limits 429, provider timeouts 504 and other unusable responses 502.

## PowerShell example

```powershell
$api = 'http://localhost:8000/api'
$region = 'nagpur_same_orbit'
$meta = Invoke-RestMethod "$api/data/status?region=$region"
$p = $meta.points[0]
Invoke-RestMethod "$api/spectral/pixel?region=$region&lat=$($p.lat)&lon=$($p.lon)"
$body = @{region=$region; t=1} | ConvertTo-Json
$report = Invoke-RestMethod "$api/reports/generate" -Method Post -ContentType application/json -Body $body
Invoke-WebRequest "$api/reports/$region/$($report.id)" -OutFile ".\$($report.id).pdf" -UseBasicParsing
```