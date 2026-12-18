import { BAND_BY_WAVELENGTH, SCL_CLASSES } from '../constants/spectral.js'

export function fmtNum(value, digits = 3) {
  const n = Number(value)
  return Number.isFinite(n) ? n.toFixed(digits) : '—'
}

export function fmtInt(value) {
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n).toLocaleString('en-IN') : '—'
}

export function fmtArea(value, digits = 1) {
  const n = Number(value)
  return Number.isFinite(n)
    ? n.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : '—'
}

export function fmtSigned(value, digits = 3) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  const sign = n > 0 ? '+' : ''
  return `${sign}${n.toFixed(digits)}`
}

export function fmtCoord(lat, lon, digits = 4) {
  if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) return '—'
  const latDir = lat >= 0 ? 'N' : 'S'
  const lonDir = lon >= 0 ? 'E' : 'W'
  return `${Math.abs(lat).toFixed(digits)}°${latDir}, ${Math.abs(lon).toFixed(digits)}°${lonDir}`
}

export function getStressTone(score, isConfounder) {
  if (isConfounder || score == null || !Number.isFinite(Number(score))) {
    return { label: 'Masked', color: '#94A3B8', className: 'tone-masked' }
  }
  const s = Number(score)
  if (s >= 0.65) return { label: 'Severe Stress', color: '#EF4444', className: 'tone-severe' }
  if (s >= 0.35) return { label: 'Early / Moderate', color: '#F59E0B', className: 'tone-moderate' }
  return { label: 'Healthy', color: '#10B981', className: 'tone-healthy' }
}

/**
 * Computes approximate ground pixel spacing (meters) directly from backend bounds and raster shape.
 */
export function computePixelSpacingMeters(bounds, shape) {
  if (!bounds || !shape || shape.length < 2 || !shape[0] || !shape[1]) return null
  const [[south, west], [north, east]] = bounds
  const [rows, cols] = shape
  const midLatRad = (((south + north) / 2) * Math.PI) / 180
  const latM = (Math.abs(north - south) * 111320) / rows
  const lonM = (Math.abs(east - west) * 111320 * Math.cos(midLatRad)) / cols
  if (!Number.isFinite(latM) || !Number.isFinite(lonM)) return null
  return { latM, lonM }
}

/**
 * Generates an objective, deterministic interpretation derived strictly from backend pixel values.
 * Never diagnoses specific crop diseases or invents external causes.
 */
export function buildDeterministicInterpretation(pixel, t1Date, t2Date) {
  if (!pixel) return null
  const sclInfo = SCL_CLASSES[pixel.scl_class] || { label: `Class ${pixel.scl_class}` }
  const parts = []
  const windowText = t1Date && t2Date ? `between ${t1Date} and ${t2Date}` : 'between T1 and T2'

  if (pixel.scl_class === 0) {
    return 'Coordinate falls outside the Sentinel-2 orbital swath (SCL 0 — No Data). No valid surface reflectance is recorded for this pixel.'
  }

  if (pixel.is_confounder) {
    parts.push(
      `Quality gate rejected this pixel under category "${pixel.status}" (T2 SCL ${pixel.scl_class}: ${sclInfo.label}).`,
    )
    parts.push('It is excluded from crop stress scoring to prevent non-agricultural false positives.')
    return parts.join(' ')
  }

  const idx = pixel.indices || {}
  const dNdvi = idx.ndvi_t1 != null && idx.ndvi_t2 != null ? idx.ndvi_t2 - idx.ndvi_t1 : null
  const dNdre = idx.ndre_t1 != null && idx.ndre_t2 != null ? idx.ndre_t2 - idx.ndre_t1 : null
  const dNdmi = idx.ndmi_t1 != null && idx.ndmi_t2 != null ? idx.ndmi_t2 - idx.ndmi_t1 : null
  const score = pixel.severity_score

  parts.push(
    `Passed multi-temporal farmland masking (T2 SCL ${pixel.scl_class}: ${sclInfo.label}, valid vegetation candidate).`,
  )

  if (score != null) {
    const bandLabel =
      score >= 0.65 ? 'severe stress (≥ 0.65)' : score >= 0.35 ? 'early-to-moderate stress (0.35–0.64)' : 'healthy range (< 0.35)'
    parts.push(`Composite stress score is ${score.toFixed(3)}, placing this pixel in the ${bandLabel}.`)
  }

  const signals = []
  if (dNdre != null) {
    signals.push(`NDRE ${dNdre < -0.02 ? 'declined' : dNdre > 0.02 ? 'increased' : 'remained stable'} (${fmtSigned(dNdre)})`)
  }
  if (dNdmi != null) {
    signals.push(`NDMI ${dNdmi < -0.02 ? 'declined' : dNdmi > 0.02 ? 'increased' : 'remained stable'} (${fmtSigned(dNdmi)})`)
  }
  if (dNdvi != null) {
    signals.push(`NDVI ${dNdvi < -0.02 ? 'declined' : dNdvi > 0.02 ? 'increased' : 'remained stable'} (${fmtSigned(dNdvi)})`)
  }
  if (signals.length) {
    parts.push(`Observed index shifts ${windowText}: ${signals.join(', ')}.`)
  }

  if (idx.ndvi_t2 != null && idx.ndvi_t2 > 0.45 && score != null && score >= 0.35) {
    parts.push(
      'Broad-band NDVI remains above 0.45 (visually green canopy) while Red-Edge / SWIR stress score exceeds 0.35, consistent with early sub-visible spectral divergence.',
    )
  }

  const missingBands = (pixel.wavelengths_nm || []).filter(
    (_, i) => pixel.reflectance_t1?.[i] == null || pixel.reflectance_t2?.[i] == null,
  )
  if (missingBands.length > 0) {
    parts.push(
      `Note: ${missingBands.length} band(s) reported missing/non-finite reflectance (${missingBands.map((w) => BAND_BY_WAVELENGTH[w]?.code || `${w}nm`).join(', ')}).`,
    )
  }

  return parts.join(' ')
}

export function buildMarkdownReport({ metadata, brief, pixel, pinnedPixels = [], lastQueryLatencyMs }) {
  const lines = []
  const nowIso = new Date().toISOString()
  lines.push(`# Orbital Health Monitor — Analytical Report`)
  lines.push(``)
  lines.push(`- **Generated:** ${nowIso}`)
  lines.push(`- **Region:** ${metadata?.region_name || brief?.region_name || 'Unknown'}`)
  lines.push(`- **Region ID:** \`${metadata?.region_id || brief?.region_id || '—'}\``)
  lines.push(`- **Acquisition Window:** ${metadata?.t1 || brief?.t1_date || '—'} → ${metadata?.t2 || brief?.t2_date || '—'}`)
  lines.push(`- **Raster Grid:** ${metadata?.shape ? `${metadata.shape[0]} × ${metadata.shape[1]} px (EPSG:4326)` : '—'}`)
  if (metadata?.bounds) {
    const [[s, w], [n, e]] = metadata.bounds
    lines.push(`- **Bounding Box:** [${s.toFixed(4)}°N, ${w.toFixed(4)}°E] to [${n.toFixed(4)}°N, ${e.toFixed(4)}°E]`)
  }
  lines.push(`- **Client RTT (last query):** ${lastQueryLatencyMs != null ? `${lastQueryLatencyMs.toFixed(1)} ms` : 'Unavailable'}`)
  lines.push(``)

  if (brief) {
    const d = brief.stress_distribution
    const t = brief.temporal_trend
    lines.push(`## Region Stress Summary`)
    lines.push(``)
    lines.push(`- **Validated Farmland Area:** ${fmtArea(brief.total_farmland_area_ha)} ha (${fmtNum(brief.hectares_per_pixel, 5)} ha/pixel)`)
    lines.push(``)
    lines.push(`| Class | Share | Area (ha) | Pixels |`)
    lines.push(`|---|---:|---:|---:|`)
    lines.push(`| Healthy | ${fmtArea(d.healthy.percent)}% | ${fmtArea(d.healthy.area_ha)} | ${fmtInt(d.healthy.pixel_count)} |`)
    lines.push(`| Early / Moderate Stress | ${fmtArea(d.early_moderate_stress.percent)}% | ${fmtArea(d.early_moderate_stress.area_ha)} | ${fmtInt(d.early_moderate_stress.pixel_count)} |`)
    lines.push(`| Severe Stress | ${fmtArea(d.severe_stress.percent)}% | ${fmtArea(d.severe_stress.area_ha)} | ${fmtInt(d.severe_stress.pixel_count)} |`)
    lines.push(``)
    lines.push(`### Mean Vegetation Index Shifts (T1 → T2)`)
    lines.push(``)
    lines.push(`- **NDVI:** ${fmtNum(t.ndvi.t1_mean)} → ${fmtNum(t.ndvi.t2_mean)} (${fmtSigned(t.ndvi.delta)})`)
    lines.push(`- **NDRE:** ${fmtNum(t.ndre.t1_mean)} → ${fmtNum(t.ndre.t2_mean)} (${fmtSigned(t.ndre.delta)})`)
    lines.push(`- **NDMI:** ${fmtNum(t.ndmi.t1_mean)} → ${fmtNum(t.ndmi.t2_mean)} (${fmtSigned(t.ndmi.delta)})`)
    lines.push(`- **Early RGB Stealth Share (NDVI > 0.45 among stressed):** ${fmtArea(t.early_rgb_stealth_percent)}%`)
    lines.push(`- **Naive Baseline False Positives Rejected:** ${fmtInt(t.confounder_false_positives_rejected)} px`)
    lines.push(``)
  }

  if (metadata?.confounder_stats) {
    const cs = metadata.confounder_stats
    lines.push(`## Quality Control & Confounder Masking`)
    lines.push(``)
    lines.push(`- **Total Grid Pixels:** ${fmtInt(cs.total_grid_pixels)}`)
    lines.push(`- **Naive Rule:** \`${cs.naive_baseline?.rule || '—'}\``)
    lines.push(`- **Naive Flagged Total:** ${fmtInt(cs.naive_baseline?.naive_flagged_pixels_total)}`)
    lines.push(`- **Naive False Positives Rejected:** ${fmtInt(cs.naive_baseline?.naive_false_positive_pixels_rejected_by_phase2)} (${fmtArea(cs.naive_baseline?.naive_confounder_rejection_rate_percent)}%)`)
    lines.push(`- **Total Phase-2 Rejected:** ${fmtInt(cs.naive_baseline?.phase2_rejected_pixels_total)}`)
    lines.push(``)
    lines.push(`| Code | Category | Pixels | Grid Share |`)
    lines.push(`|---:|---|---:|---:|`)
    for (const cat of cs.categories || []) {
      lines.push(`| ${cat.code} | ${cat.label} | ${fmtInt(cat.pixel_count)} | ${fmtArea(cat.percent_of_grid, 2)}% |`)
    }
    lines.push(``)
  }

  if (pixel) {
    const idx = pixel.indices || {}
    lines.push(`## Active Pixel Spectral Evidence`)
    lines.push(``)
    lines.push(`- **Coordinate:** ${fmtCoord(pixel.lat, pixel.lon, 5)}`)
    lines.push(`- **Quality Status:** ${pixel.status} (${pixel.is_confounder ? 'Confounder Rejected' : 'Valid Farmland'})`)
    lines.push(`- **SCL Class:** ${pixel.scl_class} (${SCL_CLASSES[pixel.scl_class]?.label || 'Unknown'})`)
    lines.push(`- **Severity Score:** ${pixel.severity_score != null ? pixel.severity_score.toFixed(4) : 'MASKED'}`)
    lines.push(`- **Backend Diagnosis:** ${pixel.diagnosis}`)
    lines.push(`- **Indices:** NDVI ${fmtNum(idx.ndvi_t1)}→${fmtNum(idx.ndvi_t2)}, NDRE ${fmtNum(idx.ndre_t1)}→${fmtNum(idx.ndre_t2)}, NDMI ${fmtNum(idx.ndmi_t1)}→${fmtNum(idx.ndmi_t2)}`)
    lines.push(``)
    lines.push(`| Band | Wavelength (nm) | T1 Reflectance | T2 Reflectance | Δ (T2 − T1) |`)
    lines.push(`|---|---:|---:|---:|---:|`)
    for (let i = 0; i < (pixel.wavelengths_nm || []).length; i++) {
      const wl = pixel.wavelengths_nm[i]
      const band = BAND_BY_WAVELENGTH[wl]
      const t1 = pixel.reflectance_t1?.[i]
      const t2 = pixel.reflectance_t2?.[i]
      const delta = t1 != null && t2 != null ? t2 - t1 : null
      lines.push(`| ${band?.code || '—'} ${band?.name || ''} | ${wl} | ${fmtNum(t1, 4)} | ${fmtNum(t2, 4)} | ${fmtSigned(delta, 4)} |`)
    }
    lines.push(``)
  }

  if (pinnedPixels.length > 0) {
    lines.push(`## Pinned Pixel Comparison`)
    lines.push(``)
    lines.push(`| Slot | Coordinate | Status | SCL | Severity | NDVI T2 | NDRE T2 | NDMI T2 |`)
    lines.push(`|---|---|---|---|---:|---:|---:|---:|`)
    for (const p of pinnedPixels) {
      const idx = p.pixel.indices || {}
      lines.push(
        `| ${p.slot} | ${fmtCoord(p.pixel.lat, p.pixel.lon, 4)} | ${p.pixel.status} | ${p.pixel.scl_class} | ${p.pixel.severity_score != null ? p.pixel.severity_score.toFixed(3) : 'MASKED'} | ${fmtNum(idx.ndvi_t2)} | ${fmtNum(idx.ndre_t2)} | ${fmtNum(idx.ndmi_t2)} |`,
      )
    }
    lines.push(``)
  }

  if (brief?.top_stressed_coordinates?.length) {
    lines.push(`## Top Stressed Hotspots (50 × 50 px blocks)`)
    lines.push(``)
    lines.push(`| # | Coordinate | Severity | NDRE T2 | NDMI T2 | ΔNDMI |`)
    lines.push(`|---:|---|---:|---:|---:|---:|`)
    brief.top_stressed_coordinates.forEach((h, i) => {
      lines.push(`| ${i + 1} | ${fmtCoord(h.lat, h.lon, 4)} | ${fmtNum(h.severity_score, 4)} | ${fmtNum(h.ndre_t2)} | ${fmtNum(h.ndmi_t2)} | ${fmtSigned(h.delta_ndmi)} |`)
    })
    lines.push(``)
  }

  if (brief?.recommendations?.length) {
    lines.push(`## Recommendations`)
    lines.push(``)
    brief.recommendations.forEach((rec) => lines.push(`- ${rec}`))
    lines.push(``)
  }

  lines.push(`---`)
  lines.push(`*Data unavailable from current backend API: STAC Item IDs, exact UTC acquisition timestamps, scene cloud cover %, T1 raster PNG overlays, and full-raster 12-class SCL histogram.*`)
  return lines.join('\n')
}

export function buildPlainTextReport(args) {
  return buildMarkdownReport(args)
    .replace(/^#{1,3}\s+/gm, '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
}

export function downloadTextFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
