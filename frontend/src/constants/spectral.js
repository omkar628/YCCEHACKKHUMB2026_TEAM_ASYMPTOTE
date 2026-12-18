/**
 * Static Sentinel-2 L2A scientific reference definitions.
 * Contains ONLY physical sensor specifications and official ESA SCL class definitions —
 * zero synthetic measurements, fabricated curves, or mock satellite data.
 */

export const SPECTRAL_BANDS = [
  {
    code: 'B01',
    name: 'Coastal Aerosol',
    wavelength: 443,
    resolutionM: 60,
    region: 'Visible',
    bandwidthNm: 20,
    role: 'Aerosol scattering & atmospheric correction reference',
    description:
      'Strongly affected by Rayleigh and aerosol scattering in the atmosphere. In land monitoring it primarily serves as an indicator of atmospheric haze and thin aerosol contamination rather than direct canopy biochemistry.',
  },
  {
    code: 'B02',
    name: 'Blue',
    wavelength: 490,
    resolutionM: 10,
    region: 'Visible',
    bandwidthNm: 65,
    role: 'Chlorophyll-a/b & carotenoid absorption; bright-surface screening',
    description:
      'Both chlorophylls and carotenoids absorb strongly in the blue domain, keeping healthy vegetation reflectance low (< 0.10). High reflectance across B02/B03/B04 (> 0.25) is used by the backend confounder gate to mask bright rooftops and clouds.',
  },
  {
    code: 'B03',
    name: 'Green',
    wavelength: 560,
    resolutionM: 10,
    region: 'Visible',
    bandwidthNm: 35,
    role: 'Visible reflectance peak of healthy foliage',
    description:
      'Healthy leaves reflect slightly more green light than blue or red light, producing the characteristic green peak (~0.08–0.15). True-color RGB rendering pairs B04, B03, and B02.',
  },
  {
    code: 'B04',
    name: 'Red',
    wavelength: 665,
    resolutionM: 10,
    region: 'Visible',
    bandwidthNm: 30,
    role: 'Primary chlorophyll absorption trough; NDVI numerator/denominator',
    description:
      'Peak absorption band for chlorophyll-a in photosynthetically active canopies. Stress that reduces leaf pigment raises B04 reflectance. Used with B08 to compute NDVI = (B08 − B04) / (B08 + B04).',
  },
  {
    code: 'B05',
    name: 'Red Edge 1',
    wavelength: 705,
    resolutionM: 20,
    region: 'Red Edge',
    bandwidthNm: 15,
    role: 'Steep red-edge inflection onset; NDRE chlorophyll sensitivity',
    description:
      'Marks the base of the rapid reflectance transition between red absorption and NIR scattering. Subtle chlorophyll declines shift the red-edge toward shorter wavelengths and increase B05 before broad-band NDVI reacts. Used in NDRE = (B8A − B05) / (B8A + B05).',
  },
  {
    code: 'B06',
    name: 'Red Edge 2',
    wavelength: 740,
    resolutionM: 20,
    region: 'Red Edge',
    bandwidthNm: 15,
    role: 'Mid red-edge slope tracking chlorophyll & canopy LAI',
    description:
      'Sensitive to both total canopy chlorophyll content and leaf area index (LAI). Because it sits mid-transition, it saturates much later than visible red (B04) in dense agricultural canopies.',
  },
  {
    code: 'B07',
    name: 'Red Edge 3',
    wavelength: 783,
    resolutionM: 20,
    region: 'Red Edge',
    bandwidthNm: 20,
    role: 'Upper red-edge shoulder entering the NIR plateau',
    description:
      'Tracks canopy structure and biomass near the top of the red-edge slope. A flattening between B05 (705 nm) and B07 (783 nm) indicates reduced pigment density or sparse leaf coverage.',
  },
  {
    code: 'B08',
    name: 'NIR (Broad)',
    wavelength: 842,
    resolutionM: 10,
    region: 'NIR',
    bandwidthNm: 115,
    role: 'Mesophyll cellular scattering plateau; NDVI & NDMI input',
    description:
      'Healthy spongy mesophyll cell walls strongly scatter near-infrared light, producing high reflectance (0.35–0.65). Structural collapse, wilting, or bare soil lowers B08. Used in both NDVI and NDMI.',
  },
  {
    code: 'B8A',
    name: 'NIR (Narrow)',
    wavelength: 865,
    resolutionM: 20,
    region: 'NIR',
    bandwidthNm: 20,
    role: 'Water-vapor-free narrow NIR plateau; NDRE reference',
    description:
      'Avoids atmospheric water-vapor absorption wings present in broad B08, providing a cleaner 20 m NIR reference matched to B05 for NDRE = (B8A − B05) / (B8A + B05).',
  },
  {
    code: 'B09',
    name: 'Water Vapour',
    wavelength: 945,
    resolutionM: 60,
    region: 'NIR',
    bandwidthNm: 20,
    role: 'Atmospheric column water-vapor estimation',
    description:
      'Centered on a strong atmospheric water-vapor absorption feature. Used primarily in L2A atmospheric correction; low surface-retrieved values reflect residual column moisture effects rather than leaf chemistry alone.',
  },
  {
    code: 'B11',
    name: 'SWIR 1',
    wavelength: 1610,
    resolutionM: 20,
    region: 'SWIR',
    bandwidthNm: 90,
    role: 'Canopy water absorption & dry-soil separation; NDMI input',
    description:
      'Liquid water in leaf tissues absorbs strongly around 1610 nm. When canopy moisture drops, B11 reflectance increases sharply while B08 drops or holds steady, lowering NDMI = (B08 − B11) / (B08 + B11). Values > 0.45 also help flag bright built surfaces.',
  },
  {
    code: 'B12',
    name: 'SWIR 2',
    wavelength: 2190,
    resolutionM: 20,
    region: 'SWIR',
    bandwidthNm: 180,
    role: 'Deep leaf-water absorption, bare soil & senescent residue',
    description:
      'Exhibits even stronger liquid-water absorption than B11 and discriminates exposed mineral soils, urban materials, and dry crop residue from hydrated living foliage.',
  },
]

export const BAND_BY_WAVELENGTH = Object.fromEntries(
  SPECTRAL_BANDS.map((band) => [band.wavelength, band]),
)

export const SPECTRAL_REGIONS = [
  { id: 'visible', label: 'Visible', short: 'VIS', start: 443, end: 665, fill: '#38BDF8', opacity: 0.06, description: 'Pigment absorption (443–665 nm)' },
  { id: 'red-edge', label: 'Red Edge', short: 'RE', start: 705, end: 783, fill: '#10B981', opacity: 0.09, description: 'Chlorophyll inflection (705–783 nm)' },
  { id: 'nir', label: 'Near Infrared', short: 'NIR', start: 842, end: 945, fill: '#06B6D4', opacity: 0.07, description: 'Cellular structure plateau (842–945 nm)' },
  { id: 'swir', label: 'Shortwave IR', short: 'SWIR', start: 1610, end: 2190, fill: '#F59E0B', opacity: 0.07, description: 'Canopy water absorption (1610–2190 nm)' },
]

export const SCL_CLASSES = {
  0: { label: 'No Data', category: 'Invalid', color: '#475569' },
  1: { label: 'Saturated / Defective', category: 'Invalid', color: '#EF4444' },
  2: { label: 'Dark Area Pixels', category: 'Shadow/Dark', color: '#64748B' },
  3: { label: 'Cloud Shadows', category: 'Confounder', color: '#F43F5E' },
  4: { label: 'Vegetation', category: 'Valid Candidate', color: '#10B981' },
  5: { label: 'Not Vegetated (Bare Soil)', category: 'Bare / Urban', color: '#D97706' },
  6: { label: 'Water', category: 'Confounder', color: '#3B82F6' },
  7: { label: 'Unclassified', category: 'Invalid', color: '#64748B' },
  8: { label: 'Cloud Medium Probability', category: 'Confounder', color: '#E879F9' },
  9: { label: 'Cloud High Probability', category: 'Confounder', color: '#F472B6' },
  10: { label: 'Thin Cirrus', category: 'Confounder', color: '#C084FC' },
  11: { label: 'Snow / Ice', category: 'Confounder', color: '#38BDF8' },
}

export const AVAILABLE_OVERLAY_LAYERS = [
  { file: 'stress_t2.png', label: 'Crop Stress Heatmap (T2)', short: 'Crop Stress', temporal: 'T2', available: true },
  { file: 'rgb_t2.png', label: 'True-Color RGB (T2)', short: 'RGB', temporal: 'T2', available: true },
  { file: 'confounder_mask.png', label: 'Confounder Mask (T2)', short: 'Confounder', temporal: 'T2', available: true },
]

export const UNAVAILABLE_OVERLAY_LAYERS = [
  { file: 'ndvi_t2.png', label: 'NDVI Raster', short: 'NDVI', reason: 'Not exposed by /layers/{layer_name}' },
  { file: 'ndre_t2.png', label: 'NDRE Raster', short: 'NDRE', reason: 'Not exposed by /layers/{layer_name}' },
  { file: 'ndmi_t2.png', label: 'NDMI Raster', short: 'NDMI', reason: 'Not exposed by /layers/{layer_name}' },
  { file: 'rgb_t1.png', label: 'RGB T1 Baseline', short: 'RGB T1', reason: 'T1 PNG overlays are not generated by backend' },
]

export const REASON_COLORS = {
  'Valid Farmland': '#10B981',
  'Cloud/Cirrus': '#E879F9',
  'Cloud Shadow': '#F43F5E',
  'Bare Soil/Urban': '#94A3B8',
  'Bright Rooftop': '#F59E0B',
  'Water': '#3B82F6',
}

export const PIN_COLORS = ['#06B6D4', '#10B981', '#F59E0B']

export const PIN_LABELS = ['A', 'B', 'C']

export const INDIA_BOUNDS = {
  minLat: 6.0,
  maxLat: 37.5,
  minLon: 68.0,
  maxLon: 97.5,
}
