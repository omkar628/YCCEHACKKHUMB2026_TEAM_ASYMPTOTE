# Local satellite data pipeline

## Sentinel-2

[Planetary Computer Sentinel-2 L2A](https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a) provides the reflectance bands and scene classification. [ESA WorldCover](https://esa-worldcover.org/en/data-access) provides the separate v200 2021 cropland prior. Both are public. The browser reads prepared files locally.

Stop the application before rebuilding active memory-mapped products. Add a new area with a fresh identifier. Coordinates are west, south, east, north in WGS84. The accepted range is 0.002–0.4 degrees on each side. An example for a small nearby agricultural window follows.

```powershell
.\.venv\Scripts\python.exe -m pipeline.phase1_ingest --region west_fields --bbox 78.89 21.20 78.93 21.24 --end 2026-12-19
.\.venv\Scripts\python.exe -m pipeline.prepare
.\.venv\Scripts\python.exe -m pipeline.emit --region west_fields
```

1. Query the preceding 100 days with scene cloud fraction under 15%. Require bounding-box containment and the same MGRS tile. Prefer the same relative orbit, most recent second date and a 15–45 day gap closest to 30 days. Tile boxes may include empty swath edges. SCL and local checks handle this.
2. Sign the selected assets and read intersecting COG windows with rasterio. Use bilinear resampling for reflectance and nearest neighbor for SCL and land cover. The common geographic grid is about 0.0002° per cell, approximately 22.2 m north–south and 20.8 m east–west at Nagpur. Original 10 m detail is reduced for comparison.
3. Apply asset scale and offset, falling back to 0.0001 and an offset of −0.1 at processing baseline 04.00 or later, zero before. Preserve missing samples as NaN. Never clip new reflectance to display limits. The two new acquisitions use metadata band centers and ten channels. Legacy inputs have twelve channels, nominal wavelengths and original clipping. Their ten common channels are selected by identifier.
4. Reject acquisitions below 0.5% SCL vegetation. Store compressed xarray NetCDF4 arrays in `data/regions/<id>/s2_cube_t1.nc` and `s2_cube_t2.nc` with chunked spectral pixels, coordinates, timestamps, processing details and scene identifiers. The original Nagpur pair remains in `data/`.
5. Sample WorldCover class 40. Re-fetch failed masks with `python -m pipeline.phase1_ingest --region west_fields --cover-only`. Without a mask, the interface warns that the result covers vegetation as a proxy.
6. Preparation validates common grids, timestamps and channel ordering. It exports numeric arrays, browse images and versioned metadata to `data/analysis/<id>`. Input and logic modification times invalidate the cache. Use `python -m pipeline.prepare --force` after stopping the servers to regenerate everything. This step uses CPU and RAM proportional to one region at a time. The web process opens the prepared arrays on demand.
7. Start the local servers. The region dropdown reads all prepared folders. The application uses a two-date comparison per region. To examine another period, prepare another region ID using a different end date.

## NASA EMIT

The supported product is [EMITL2ARFL V001](https://doi.org/10.5067/EMIT/EMITL2ARFL.001). See [NASA data resources](https://github.com/nasa/EMIT-Data-Resources). The catalog query is public. The protected LP DAAC NetCDF assets require a NASA Earthdata Login with data access. Use an existing Earthdata netrc, or put a valid token in the ignored root `.env` using `.env.example` as a guide. Never put it in frontend variables. No credential is bundled.

```powershell
.\.venv\Scripts\python.exe -m pipeline.emit --region nagpur_same_orbit
Get-Content data/analysis/nagpur_same_orbit/emit.json
.\.venv\Scripts\python.exe -m pipeline.emit --region nagpur_same_orbit --index 0 --download
```

The CMR search returns up to 150 candidate granules, newest first. Choose a zero-based index based on acquisition time. A footprint intersection does not guarantee valid agricultural pixels. Only one selected granule is indexed per area. The downloader requests its matching reflectance, reflectance uncertainty and mask files. This can require substantial storage. The V001 path downloads the selected triplet as full files, then windows local reads. Existing files under `data/imports/<granule-id>/` are reused. Token access uses authenticated HTTPS. Username/password environment or netrc access uses earthaccess.

The adapter reads geotransform and one-based GLT sample and line arrays, rejects zero and out-of-bounds links, reads the required raw rectangle and gathers spectra onto the separate geographic GLT grid. It reads 285 wavelengths from the product, screens bad wavelengths, cloud, cirrus, water, spacecraft, dilated-cloud and aggregate flags, checks uncertainty and unpacks the band mask when present. Invalid values are omitted from curves. NetCDF originals remain available. The app stores the geolocated spectrum, uncertainty, flags and RGB view separately. In case of failure the status explains the limitation and a previously indexed observation is retained. No Sentinel-2 value enters the EMIT array.

After successful processing start the services again. Map coordinates select each sensor on its own grid. The roughly 60 m EMIT pixel may mix fields and land cover. Its acquisition is independent of Sentinel-2. Spectral comparisons are descriptive and never alter the Sentinel-2 score.