# Pre-rebuild architecture audit
The working tree at 29186a5 contains uncommitted Python and React edits including the region search component. Preserve those together with tracked code before replacing any source. The raw data, environment and Git history stay in place.

- phase1_ingest searches Planetary Computer and uses signed raster windows. Retain the windowing, processing baseline conversion and NetCDF structure. Fix the hard-coded calendar, partial tile selection and reflectance clipping.
- phase2_confounders permits some class 5 pixels and calls vegetation farmland. phase3_physics computes three indices and a weighted score. Both are duplicated in region_streamer. No active wildfire engine was found. Replace both scoring paths with a single vegetation and cropland gate.
- FastAPI serves a mutable active region, overlays, manual scanning and pixel lookup. React and Vite include Leaflet, Recharts, stale duplicate screens and Markdown exports. Keep Vite and React, replace the UI and centralize per-region analysis.
- Local data includes a 1500-square Nagpur grid with 12 channels and SCL and two 500-square regions. Nagpur includes urban land. The existing Nov 18 and Dec 16 scenes use different relative orbits. No local EMIT granules or verified parcels were found.
