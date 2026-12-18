/**
 * Centralized read-only HTTP API layer for the FastAPI Sentinel-2 Spectral Microscope backend.
 * Consumes ONLY existing backend endpoints defined in backend/main.py.
 */

export const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/$/, '')

async function fetchJson(url, options = {}) {
  const start = performance.now()
  const response = await fetch(url, options)
  const rttMs = Math.round((performance.now() - start) * 100) / 100
  let payload = null
  try {
    payload = await response.json()
  } catch {
    throw new Error(`Invalid JSON response from ${url} (HTTP ${response.status})`)
  }
  if (!response.ok) {
    throw new Error(payload?.detail || `Request failed (HTTP ${response.status})`)
  }
  return { data: payload, rttMs }
}

/**
 * GET /metadata?region_id=<id>
 * Returns bounds, t1, t2, region_name, shape, layers, confounder_stats, physics_metrics.
 */
export function getMetadata(regionId, signal) {
  const qs = regionId ? `?${new URLSearchParams({ region_id: regionId })}` : ''
  return fetchJson(`${API_BASE_URL}/metadata${qs}`, { signal })
}

/**
 * GET /brief?region_id=<id>
 * Returns district/region summary, stress distribution, T1→T2 temporal trend, hotspots, recommendations.
 */
export function getBrief(regionId, signal) {
  const qs = regionId ? `?${new URLSearchParams({ region_id: regionId })}` : ''
  return fetchJson(`${API_BASE_URL}/brief${qs}`, { signal })
}

/**
 * GET /pixel?lat=<f>&lon=<f>&region_id=<id>
 * Returns 12-band T1/T2 reflectance, indices, SCL class, confounder status, severity, latency.
 */
export function getPixel({ lat, lon, regionId }, signal) {
  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
    ...(regionId ? { region_id: regionId } : {}),
  })
  return fetchJson(`${API_BASE_URL}/pixel?${params}`, { signal })
}

/**
 * POST /scan?lat=<f>&lon=<f>
 * Streams or loads a cached Sentinel-2 patch within India bounds (lat 6.0–37.5, lon 68.0–97.5).
 */
export function scanRegion({ lat, lon }, signal) {
  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
  })
  return fetchJson(`${API_BASE_URL}/scan?${params}`, { method: 'POST', signal })
}

/**
 * GET /layers/{layer_name}?region_id=<id>
 * Only serves: rgb_t2.png, stress_t2.png, confounder_mask.png
 */
export function getLayerUrl(layerName, regionId, cacheBust = '') {
  const params = new URLSearchParams({
    region_id: regionId || 'nagpur_default',
    ...(cacheBust ? { v: String(cacheBust) } : {}),
  })
  return `${API_BASE_URL}/layers/${encodeURIComponent(layerName)}?${params}`
}
