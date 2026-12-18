import { ArrowDownToLine, ArrowUpRight, Crosshair, Droplets, MapPin, Sprout } from 'lucide-react'

const fmt = (value, digits = 1) => Number.isFinite(Number(value)) ? Number(value).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—'

function makeMarkdown(brief) {
  const distribution = brief.stress_distribution
  const trend = brief.temporal_trend
  const hotspots = brief.top_stressed_coordinates || []
  return `# District Crop Stress Brief\n\n**Region:** ${brief.region_name}\n\n**Acquisition window:** ${brief.t1_date} → ${brief.t2_date}\n\n**Validated farmland:** ${fmt(brief.total_farmland_area_ha)} ha\n\n## Stress distribution\n\n| Class | Share | Area | Pixels |\n|---|---:|---:|---:|\n| Healthy | ${fmt(distribution.healthy.percent)}% | ${fmt(distribution.healthy.area_ha)} ha | ${fmt(distribution.healthy.pixel_count, 0)} |\n| Early / moderate stress | ${fmt(distribution.early_moderate_stress.percent)}% | ${fmt(distribution.early_moderate_stress.area_ha)} ha | ${fmt(distribution.early_moderate_stress.pixel_count, 0)} |\n| Severe stress | ${fmt(distribution.severe_stress.percent)}% | ${fmt(distribution.severe_stress.area_ha)} ha | ${fmt(distribution.severe_stress.pixel_count, 0)} |\n\n## Mean index shifts (T1 → T2)\n\n- NDVI: ${fmt(trend.ndvi.t1_mean, 3)} → ${fmt(trend.ndvi.t2_mean, 3)} (${fmt(trend.ndvi.delta, 3)})\n- NDRE: ${fmt(trend.ndre.t1_mean, 3)} → ${fmt(trend.ndre.t2_mean, 3)} (${fmt(trend.ndre.delta, 3)})\n- NDMI: ${fmt(trend.ndmi.t1_mean, 3)} → ${fmt(trend.ndmi.t2_mean, 3)} (${fmt(trend.ndmi.delta, 3)})\n- Stressed crops still green by NDVI: ${fmt(trend.early_rgb_stealth_percent)}%\n- Naive B08 false positives rejected: ${fmt(trend.confounder_false_positives_rejected, 0)} px\n\n## Stressed farm hotspots\n\n${hotspots.map((point, index) => `${index + 1}. ${point.lat.toFixed(4)}° N, ${point.lon.toFixed(4)}° E — severity ${fmt(point.severity_score, 2)}, NDRE ${fmt(point.ndre_t2, 3)}, NDMI ${fmt(point.ndmi_t2, 3)}, ΔNDMI ${fmt(point.delta_ndmi, 3)}`).join('\n')}\n\n## Recommendations\n\n${brief.recommendations.map((item) => `- ${item}`).join('\n')}\n`
}

export default function DistrictBrief({ brief, onSelectHotspot }) {
  if (!brief) return <section className="district-loading mono">DISTRICT BRIEF AWAITING BACKEND TELEMETRY…</section>
  const distribution = brief.stress_distribution
  const trend = brief.temporal_trend
  const stressedPercent = distribution.early_moderate_stress.percent + distribution.severe_stress.percent

  function exportMarkdown() {
    const file = new Blob([makeMarkdown(brief)], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(file)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `nagpur-crop-stress-brief-${brief.t2_date}.md`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="district-section" id="district-brief">
      <div className="district-heading">
        <div><p className="eyebrow"><span className="eyebrow-line" /> FIELD RESPONSE / 02</p><h2>District Action Brief</h2></div>
        <span className="brief-window mono">T1 {brief.t1_date} <b>→</b> T2 {brief.t2_date}</span>
      </div>

      <div className="district-top-grid">
        <article className="area-card">
            <div className="area-card-top"><span className="mono">{(brief.region_name || 'NAGPUR').toUpperCase()} / VALIDATED AGRICULTURAL AREA</span><Sprout size={17} /></div>
          <strong className="area-value">{fmt(brief.total_farmland_area_ha)}<i>ha</i></strong>
          <p>Scene-classification gate: SCL-4 vegetation in T1, with cloud, shadow, water, roof, and static non-crop suppression.</p>
          <div className="area-card-bottom"><span><b>{fmt(stressedPercent)}%</b> showing early or severe stress</span><button onClick={exportMarkdown}>EXPORT BRIEF <ArrowDownToLine size={14} /></button></div>
        </article>

        <article className="validation-card">
          <div className="validation-card-head"><span className="mono">RADIOMETRIC VALIDATION</span><ArrowUpRight size={15} /></div>
          <div className="validation-metrics">
            <div><span>NAIVE FALSE ALARMS REJECTED</span><strong className="mono">{fmt(trend.confounder_false_positives_rejected, 0)} <small>px</small></strong><em>100% filtered from crop stress scoring</em></div>
            <div><span>RGB LEAD-TIME ADVANTAGE</span><strong className="mono">{fmt(trend.early_rgb_stealth_percent)}<small>%</small></strong><em>Stressed farmland remains green in NDVI</em></div>
            <div><span>INFERENCE PATH</span><strong className="mono">12 <small>BANDS</small></strong><em>Local in-memory spectral slice</em></div>
          </div>
          <div className="validation-rule mono"><Droplets size={14} /> RED-EDGE + SWIR + MULTI-TEMPORAL SCL GATE</div>
        </article>
      </div>

      <div className="distribution-panel">
        <div className="distribution-title"><div><span className="eyebrow">CROP CONDITION / PIXEL-AREA SHARE</span><h3>Stress Distribution</h3></div><span className="mono area-note">{fmt(brief.hectares_per_pixel, 5)} ha / grid cell</span></div>
        <div className="distribution-bars">
          {[
            ['healthy', 'HEALTHY', 'healthy'],
            ['early_moderate_stress', 'EARLY / MODERATE', 'early'],
            ['severe_stress', 'SEVERE STRESS', 'severe'],
          ].map(([key, label, tone]) => {
            const row = distribution[key]
            return <div className={`distribution-row ${tone}`} key={key}>
              <div className="distribution-row-head"><span>{label}</span><span className="mono">{fmt(row.percent)}% <i>·</i> {fmt(row.area_ha)} ha</span></div>
              <div className="distribution-track"><i style={{ width: `${row.percent}%` }} /></div>
            </div>
          })}
        </div>
        <div className="index-trend-row">
          {['ndvi', 'ndre', 'ndmi'].map((index) => <div key={index} className="index-trend mono"><span>{index.toUpperCase()} MEAN</span><strong>{fmt(trend[index].t1_mean, 3)} <i>→</i> {fmt(trend[index].t2_mean, 3)}</strong><small className={trend[index].delta < 0 ? 'trend-negative' : ''}>{fmt(trend[index].delta, 3)} T2 − T1</small></div>)}
        </div>
      </div>

      <div className="hotspots-recommendations">
        <section className="hotspots-panel">
          <div className="subpanel-heading"><div><span className="eyebrow">COARSE-BLOCK RANKING / 50 × 50 PX</span><h3>Top Stressed Farm Hotspots</h3></div><MapPin size={16} /></div>
          <div className="hotspot-table-wrap">
            <table className="hotspot-table">
              <thead><tr><th>#</th><th>COORDINATE</th><th>STRESS</th><th>NDRE</th><th>NDMI</th></tr></thead>
              <tbody>{brief.top_stressed_coordinates.map((point, index) => <tr key={`${point.lat}-${point.lon}`}>
                <td className="mono hotspot-rank">0{index + 1}</td>
                <td><button className="hotspot-link mono" onClick={() => onSelectHotspot({ lat: point.lat, lon: point.lon })}>{point.lat.toFixed(4)}°N, {point.lon.toFixed(4)}°E <Crosshair size={12} /></button></td>
                <td className="mono stress-value">{fmt(point.severity_score, 3)}</td><td className="mono">{fmt(point.ndre_t2, 3)}</td><td className="mono">{fmt(point.ndmi_t2, 3)}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <p className="hotspot-note">Select a farm cluster to pan the raster and inspect its live 12-band signature.</p>
        </section>
        <section className="recommendations-panel">
          <div className="subpanel-heading"><div><span className="eyebrow">FIELD OPERATIONS / {(brief.region_name || 'NAGPUR').toUpperCase()}</span><h3>Recommended Response</h3></div><span className="recommendation-index mono">{String(brief.recommendations.length).padStart(2, '0')} ACTIONS</span></div>
          <ol>{brief.recommendations.map((recommendation, index) => <li key={recommendation}><span className="mono">0{index + 1}</span><p>{recommendation}</p></li>)}</ol>
        </section>
      </div>
    </section>
  )
}
