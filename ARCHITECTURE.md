# Local architecture

One laptop runs Vite on loopback port 3000 and FastAPI on loopback port 8000. Vite proxies /api. Browser assets, maps, fonts and Swagger are served locally. There is no hosted basemap or telemetry. Only ingestion and installation need outbound access.

The pipeline keeps the original xarray NetCDF layout and STAC window reads. A common geographic grid supports all dates for one region. The offline processor writes memory-mapped arrays, PNG previews, per-region JSON manifests and separate EMIT observations. FastAPI serves read-only region snapshots, XYZ tiles and point samples. Reports persist as PDFs with JSON metadata. No multi-user joins or database daemon are needed for a handful of local regions.

The UI uses a compact navigation rail, dark blue map canvas, restrained mint controls, amber warnings, local Manrope typography, tabular measurements and consistent legends across map and report. MapLibre handles navigation. ECharts displays observations without synthesizing intervening bands.
