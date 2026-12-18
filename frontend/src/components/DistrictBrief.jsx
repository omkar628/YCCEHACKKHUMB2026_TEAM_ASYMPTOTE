import { useEffect, useState } from 'react'

function getValue(brief, keys, fallback) {
  for (const key of keys) if (brief?.[key] != null) return brief[key]
  return fallback
}

export default function DistrictBrief({ brief, expanded, onToggle }) {
  const [timestamp, setTimestamp] = useState('')
  useEffect(() => setTimestamp(new Date().toLocaleString()), [])
  const scoreValue = getValue(brief, ['severity_score', 'district_severity_score'], 58)
  const score = Number(scoreValue) <= 1 ? Math.round(Number(scoreValue) * 100) : Math.round(Number(scoreValue))
  const affected = getValue(brief, ['area_affected_pct', 'percent_affected', 'affected_area_pct'], 24.6)
  const steps = brief?.recommendations || brief?.intervention_steps || [
    'Prioritize field scouting where red-edge and moisture indices are declining.',
    'Review soil moisture and irrigation access in affected blocks.',
    'Verify alerts with local observations before taking action.',
  ]
  const exportBrief = () => {
    const content = `# District Crop Stress Brief\n\n- **Timestamp:** ${timestamp}\n- **Region:** ${brief?.region || 'Nagpur & Vidarbha'}\n- **Severity score:** ${score} / 100\n- **Area affected:** ${affected}% of valid farmland\n- **Source:** ${brief?._source === 'backend' ? 'Backend summary' : 'Demo fallback (illustrative only)'}\n\n## Spectral summary\n\n${brief?.spectral_summary || 'Monitor red-edge and SWIR indicators for early crop stress.'}\n\n## Recommended actions\n\n${steps.map((step) => `- ${step}`).join('\n')}\n`
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'nagpur-district-crop-stress-brief.md'
    link.click()
    URL.revokeObjectURL(url)
  }
  return (
    <section className={`district-brief ${expanded ? 'expanded' : ''}`}>
      <button className="brief-summary" onClick={onToggle} aria-expanded={expanded}>
        <div className="brief-title"><span className="brief-icon">↗</span><div><span className="section-kicker">DISTRICT ACTION BRIEF</span><strong>Nagpur &amp; Vidarbha</strong></div></div>
        <div className="brief-metric"><span>SEVERITY</span><strong>{score}<small> / 100</small></strong><div className="severity-track"><i style={{ width: `${Math.max(0, Math.min(100, score))}%` }} /></div></div>
        <div className="brief-metric affected"><span>AREA AFFECTED</span><strong>{Number(affected).toFixed(1)}<small>%</small></strong><small className="metric-caption">of valid farmland</small></div>
        <div className="brief-actions"><span>{brief?._source === 'backend' ? 'LIVE SUMMARY' : 'DEMO ESTIMATE'}</span><b>{expanded ? 'Close −' : 'Open brief +'}</b></div>
      </button>
      {expanded && <div className="brief-details"><div><span className="section-kicker">FIELD RECOMMENDATIONS</span><ul>{steps.map((step, index) => <li key={index}>{step}</li>)}</ul></div><button className="export-button" onClick={exportBrief}>↓&nbsp; Export brief (.md)</button></div>}
      {!brief && <span className="brief-loading">Loading district summary…</span>}
    </section>
  )
}
