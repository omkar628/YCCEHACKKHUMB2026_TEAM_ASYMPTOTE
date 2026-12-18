# Spectral methodology

## What a sample means

Each pixel uses reflected solar radiation after Sentinel-2 L2A processing. A band is a weighted average over an instrument response. Lines on the spectral plot are visual guides. No wavelength between two measured channels is inferred. New products use STAC center wavelengths, falling back to nominal centers for missing band metadata. Legacy cubes carry nominal centers. EMIT uses the granule wavelength vector and retains flagged gaps.

The ten operational bands are B02, B03, B04 and B08 at 10 m and B05, B06, B07, B8A, B11 and B12 at 20 m. All analysis uses the aligned grid described in [Data pipeline](DATA_PIPELINE.md). A 20 m band remains a 20 m measurement regardless of map zoom. Surface reflectance and the indices below are unitless.

## Eligibility

- Use SCL class 4 on each date. Exclude a two-iteration cross-shaped dilation of classes 3, 8, 9 and 10 to reduce shadow, cloud and cirrus edge effects. Other classes, including bare land, never enter that date's indices.
- Require all ten reflectance values to be finite, strictly above zero and below one, NDVI above 0.20 and finite values for all six indices. Denominators with absolute magnitude at most 0.000001 yield no result. These conservative screens can miss very sparse or badly damaged crops.
- Apply ESA WorldCover 2021 class 40 where present. All five currently indexed areas have it. The land-cover product can be stale, and delineates neither ownership nor crop type. Without the mask, interpret results as vegetation-only.
- Use the intersection of the two valid sets for all changes, with a positive gap of at most 45 days. Excluded pixels receive no score. A low score is not proof of healthy growth. No crop is inferred from a cloud or a transition to bare land.
- Point inspection can show raw Sentinel-2 reflectance over non-crop surfaces with its SCL label. Missing and saturated observations are blank. The paired screening status and selected date quality are separate.
- Row area uses a spherical Earth of radius 6,371,008.8 m. For pixel longitude width dλ in radians and latitude edges φN and φS, hectares equal R² × dλ × (sin φN − sin φS) / 10,000. Areas are estimates, unsuitable for cadastral surveys.

## Indices

Let N, R, B, RE, A and S denote B08, B04, B02, B05, B8A and B11.

| Index | Formula | Interpretation |
|---|---|---|
| NDVI | (N − R) / (N + R) | Red absorption relative to NIR scattering. Dense canopies saturate. |
| NDRE | (A − RE) / (A + RE) | Contrast across the red edge using two 20 m channels. Sensitive to pigment and structure. |
| EVI | 2.5 × (N − R) / (N + 6R − 7.5B + 1) | Blue and red adjustments affect aerosol sensitivity. |
| SAVI | 1.5 × (N − R) / (N + R + 0.5) | Fixed soil adjustment for sparse canopy. |
| NDMI | (N − S) / (N + S) | Canopy and background water response. |
| MSI | S / N | Higher ratios can accompany drying. Sensitive to small N. |

For each index, Δ is later minus earlier. Differences beyond ±0.05 are summarized as directional changes, reversed for MSI. This shared reporting convention has no calibrated statistical significance. Persistent low vigor requires NDVI below 0.50 and NDRE below 0.30 on both dates. The two-date persistent screen cannot establish chronic stress.

## Explainable anomaly score

For each row below, bound the expression to [0,1], then multiply by its points. The inspector displays each bounded quantity. Let L(X) be earlier minus later. Let D(X) be later reference minus later inspected index.

| Signal | Unbounded expression | Points |
|---|---|---:|
| NDVI loss | (L(NDVI) − 0.03) / 0.17 | 25 |
| NDRE loss | (L(NDRE) − 0.02) / 0.12 | 25 |
| NDMI loss | (L(NDMI) − 0.03) / 0.17 | 20 |
| NIR loss | (L(B08) − 0.02) / 0.12 | 10 |
| SWIR increase | (−L(B11) − 0.01) / 0.08 | 10 |
| Reference deficit | min((D(NDVI) − 0.10) / 0.35, (D(NDRE) − 0.05) / 0.25) | 10 |

**Healthy** is below 15, **mild stress** starts at 15, **moderate stress** at 35 and **severe anomaly** at 60. The fifth class is **insufficient data**. These are heuristics. Correlated components can amplify the same underlying change. The score is neither an estimated disease probability nor a measured yield loss.

Among paired pixels with later NDVI ≥ 0.50 and NDRE ≥ 0.20, take the top 15% by later NDVI and choose the one closest to the grid center. This reproducible high-vigor proxy is unverified. Without one, the deficit contributes zero and the reference trace is unavailable. The latest ten-band spectral angle in degrees uses arccos of the normalized dot product. It describes shape differences without adding a second reference term to the score.

The inspection queue retains the highest score at or above 15 in each spatial block and displays up to ten ranked coordinates. These are pixel centers, not detected farms. Evidence quality distinguishes clear paired samples from different orbits or absent crop masks. It is qualitative. Differences in view geometry, harvest, planting date and soil background remain confounders. Compare with field records and sample both flagged and unflagged locations before intervening.

## EMIT interpretation

Use the independent NASA curve for spectral context in the visible, red edge, NIR and SWIR. Reflectance minima near water-sensitive regions can reflect atmospheric effects or instrument masking. Interpret only retained bands and inspect uncertainty. Differing acquisition dates, spectral responses, geometry and roughly 60 m spatial support prevent a direct pixel-for-pixel diagnosis. See the [EMIT processing notes](DATA_PIPELINE.md).