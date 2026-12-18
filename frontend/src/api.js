const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '')

export const WAVELENGTHS = [443, 490, 560, 665, 705, 740, 783, 842, 865, 945, 1610, 2190]

const demoValid = {
  status: 'Valid Farmland', is_confounder: false, scl_class: 4,
  wavelengths_nm: WAVELENGTHS,
  reflectance_t1: [0.035, 0.047, 0.082, 0.055, 0.13, 0.24, 0.34, 0.46, 0.48, 0.37, 0.19, 0.1],
  reflectance_t2: [0.04, 0.052, 0.09, 0.083, 0.12, 0.19, 0.26, 0.39, 0.41, 0.33, 0.24, 0.14],
  indices: { ndvi_t1: 0.79, ndvi_t2: 0.65, ndre_t1: 0.57, ndre_t2: 0.52, ndmi_t1: 0.42, ndmi_t2: 0.24 },
  severity_score: 0.58, diagnosis: 'Demo estimate · red-edge and canopy moisture decline',
}

const demoRejected = {
  status: 'Rejected: Cloud/Bright Roof', is_confounder: true, scl_class: 8,
  wavelengths_nm: WAVELENGTHS,
  reflectance_t1: [0.31, 0.34, 0.37, 0.4, 0.42, 0.43, 0.44, 0.45, 0.45, 0.43, 0.39, 0.34],
  reflectance_t2: [0.42, 0.44, 0.46, 0.47, 0.48, 0.48, 0.49, 0.49, 0.49, 0.48, 0.46, 0.43],
  indices: { ndvi_t1: 0.06, ndvi_t2: 0.02, ndre_t1: 0.02, ndre_t2: 0.01, ndmi_t1: 0.08, ndmi_t2: 0.03 },
  severity_score: null, diagnosis: 'Demo estimate · confounder pixels are excluded from crop stress analysis',
}

export async function getPixel(lat, lon) {
  const started = performance.now()
  try {
    const response = await fetch(`${API_BASE}/pixel?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, { signal: AbortSignal.timeout(4500) })
    if (!response.ok) throw new Error(`Pixel API returned ${response.status}`)
    const data = await response.json()
    return { ...data, _source: 'backend', _roundTripMs: performance.now() - started }
  } catch {
    const rejected = ((Math.round((lat * 1e5 + lon * 1e5) / 3) % 4) === 0)
    return { ...(rejected ? demoRejected : demoValid), lat, lon, latency_ms: null, _source: 'demo', _roundTripMs: performance.now() - started }
  }
}

export async function getBrief() {
  for (const path of ['/brief', '/summary']) {
    try {
      const response = await fetch(`${API_BASE}${path}`, { signal: AbortSignal.timeout(1800) })
      if (response.ok) return { ...(await response.json()), _source: 'backend' }
    } catch { /* Try the alternate supported summary endpoint. */ }
  }
  return {
    severity_score: 58,
    area_affected_pct: 24.6,
    region: 'Nagpur & Vidarbha',
    recommendations: [
      'Prioritize field scouting in areas with falling NDRE and NDMI.',
      'Check soil moisture and irrigation access before the next dry spell.',
      'Confirm satellite alerts with local crop observations before intervention.',
    ],
    spectral_summary: 'Demo estimate: moderate red-edge and canopy moisture anomaly.',
    _source: 'demo',
  }
}

export { API_BASE }
