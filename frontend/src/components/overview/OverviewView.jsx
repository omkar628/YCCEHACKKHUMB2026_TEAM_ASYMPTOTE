import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Calendar, Clock3, Crosshair, Layers, MapPin, ShieldCheck, Activity } from 'lucide-react'
import MetricCard from '../common/MetricCard.jsx'
import UnavailableState from '../common/UnavailableState.jsx'
import { fmtArea, fmtCoord, fmtInt, fmtNum, fmtSigned } from '../../utils/format.js'

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div className="chart-tooltip-box mono">
      <div className="chart-tooltip-title">
        <span>{label}</span>
      </div>
      {payload.map((entry) => (
        <div className="chart-tooltip-row" key={entry.name}>
          <span style={{ color: entry.color || entry.fill }}>{entry.name}</span>
          <strong>{fmtNum(entry.value, 3)}</strong>
        </div>
      ))}
    </div>
  )
}

function PieTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const item = payload[0]?.payload
  if (!item) return null
  return (
    <div className="chart-tooltip-box mono">
      <div className="chart-tooltip-title">
        <span style={{ color: item.color }}>{item.name}</span>
      </div>
      <div className="chart-tooltip-row">
        <span>Share</span>
        <strong>{fmtArea(item.percent, 2)}%</strong>
      </div>
      <div className="chart-tooltip-row">
        <span>Area</span>
        <strong>{fmtArea(item.area_ha, 1)} ha</strong>
      </div>
      <div className="chart-tooltip-row">
        <span>Pixels</span>
        <strong>{fmtInt(item.pixels)}</strong>
      </div>
    </div>
  )
}

export default function OverviewView({
  metadata,
  brief,
  pixel,
  loading,
  lastQueryLatencyMs,
  lastMetaLatencyMs,
  onNavigate,
  onInspectHotspot,
  onOpenLayer,
}) {
  if (loading && !brief && !metadata) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="skeleton" style={{ height: 84 }} />
        <div className="kpi-grid cols-5">
          {[...Array(5)].map((_, i) => <div key={i} className="skeleton" style={{ height: 108 }} />)}
        </div>
        <div className="grid-2">
          <div className="skeleton" style={{ height: 280 }} />
          <div className="skeleton" style={{ height: 280 }} />
        </div>
      </div>
    )
  }

  if (!brief && !metadata) {
    return (
      <UnavailableState
        tone="warning"
        title="Backend telemetry unavailable"
        description="Unable to load /metadata or /brief from the FastAPI server. Verify the backend is running at http://localhost:8000 and retry."
      />
    )
  }

  const dist = brief?.stress_distribution
  const trend = brief?.temporal_trend
  const confStats = metadata?.confounder_stats
  const totalGridPx = confStats?.total_grid_pixels
  const rejectedPx = confStats?.naive_baseline?.phase2_rejected_pixels_total
  const validPx = metadata?.physics_metrics?.valid_farmland_pixel_count ?? (
    dist ? dist.healthy.pixel_count + dist.early_moderate_stress.pixel_count + dist.severe_stress.pixel_count : null
  )
  const haPerPx = brief?.hectares_per_pixel
  const analysedAreaHa = totalGridPx != null && haPerPx != null ? totalGridPx * haPerPx : null
  const rejectedAreaHa = rejectedPx != null && haPerPx != null ? rejectedPx * haPerPx : null

  const pieData = dist
    ? [
        { name: 'Healthy', value: dist.healthy.percent, percent: dist.healthy.percent, area_ha: dist.healthy.area_ha, pixels: dist.healthy.pixel_count, color: '#10B981' },
        { name: 'Early / Moderate', value: dist.early_moderate_stress.percent, percent: dist.early_moderate_stress.percent, area_ha: dist.early_moderate_stress.area_ha, pixels: dist.early_moderate_stress.pixel_count, color: '#F59E0B' },
        { name: 'Severe Stress', value: dist.severe_stress.percent, percent: dist.severe_stress.percent, area_ha: dist.severe_stress.area_ha, pixels: dist.severe_stress.pixel_count, color: '#EF4444' },
      ]
    : []

  const trendBarData = trend
    ? [
        { index: 'NDVI', T1: trend.ndvi?.t1_mean, T2: trend.ndvi?.t2_mean, delta: trend.ndvi?.delta },
        { index: 'NDRE', T1: trend.ndre?.t1_mean, T2: trend.ndre?.t2_mean, delta: trend.ndre?.delta },
        { index: 'NDMI', T1: trend.ndmi?.t1_mean, T2: trend.ndmi?.t2_mean, delta: trend.ndmi?.delta },
      ]
    : []

  const hotspots = brief?.top_stressed_coordinates || []
  const recommendations = brief?.recommendations || []

  return (
    <>
      <section className="overview-hero-strip">
        <div className="overview-region-title">
          <span className="panel-eyebrow">ACTIVE SATELLITE PATCH · {metadata?.region_id || brief?.region_id}</span>
          <h2>{metadata?.region_name || brief?.region_name}</h2>
          <div className="overview-meta-row mono">
            <span><Calendar size={12} className="text-cyan" /> T1 {metadata?.t1 || brief?.t1_date || '—'} → T2 {metadata?.t2 || brief?.t2_date || '—'}</span>
            <span><Layers size={12} className="text-emerald" /> {metadata?.shape ? `${metadata.shape[0]} × ${metadata.shape[1]} px` : '—'}</span>
            <span><Clock3 size={12} className="text-amber" /> API {lastMetaLatencyMs != null ? `${lastMetaLatencyMs.toFixed(0)} ms` : '—'} · Pixel {lastQueryLatencyMs != null ? `${lastQueryLatencyMs.toFixed(0)} ms` : pixel?.calc_ms != null ? `${Number(pixel.calc_ms).toFixed(1)} ms` : '—'}</span>
          </div>
        </div>
        <div className="overview-actions">
          <button type="button" className="btn" onClick={() => onNavigate('spectral')}>
            <Activity size={13} /> Open Spectral Lab
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onOpenLayer('stress_t2.png')}>
            <MapPin size={13} /> Inspect on Map
          </button>
        </div>
      </section>

      <section className="kpi-grid cols-5" aria-label="District summary metrics">
        <MetricCard
          label="Analysed Area"
          value={analysedAreaHa != null ? fmtArea(analysedAreaHa, 0) : '—'}
          unit="ha"
          sublabel={totalGridPx != null ? `${fmtInt(totalGridPx)} total grid px` : 'Grid unavailable'}
          accent="cyan"
          actionLabel="MAP"
          onClick={() => onOpenLayer('rgb_t2.png')}
        />
        <MetricCard
          label="Valid Farmland"
          value={brief ? fmtArea(brief.total_farmland_area_ha, 1) : '—'}
          unit="ha"
          sublabel={validPx != null ? `${fmtInt(validPx)} valid px` : '—'}
          accent="emerald"
          actionLabel="MAP"
          onClick={() => onOpenLayer('stress_t2.png')}
        />
        <MetricCard
          label="Healthy Canopy"
          value={dist ? fmtArea(dist.healthy.percent, 1) : '—'}
          unit="%"
          sublabel={dist ? `${fmtArea(dist.healthy.area_ha, 1)} ha` : '—'}
          accent="emerald"
          actionLabel="STRESS MAP"
          onClick={() => onOpenLayer('stress_t2.png')}
        />
        <MetricCard
          label="Early / Mod Stress"
          value={dist ? fmtArea(dist.early_moderate_stress.percent, 1) : '—'}
          unit="%"
          sublabel={dist ? `${fmtArea(dist.early_moderate_stress.area_ha, 1)} ha` : '—'}
          accent="amber"
          actionLabel="HOTSPOTS"
          onClick={() => onOpenLayer('stress_t2.png')}
        />
        <MetricCard
          label="Severe Stress"
          value={dist ? fmtArea(dist.severe_stress.percent, 1) : '—'}
          unit="%"
          sublabel={dist ? `${fmtArea(dist.severe_stress.area_ha, 1)} ha` : '—'}
          accent="red"
          actionLabel="QUALITY"
          onClick={() => onNavigate('qc')}
        />
      </section>

      <section className="kpi-grid cols-3" aria-label="Validation and lead-time metrics">
        <MetricCard
          label="Rejected / Confounder Area"
          value={rejectedAreaHa != null ? fmtArea(rejectedAreaHa, 0) : '—'}
          unit="ha"
          sublabel={rejectedPx != null && totalGridPx ? `${fmtInt(rejectedPx)} px (${fmtArea((rejectedPx / totalGridPx) * 100, 1)}% of grid)` : 'Confounder stats unavailable'}
          actionLabel="VIEW QC"
          onClick={() => onNavigate('qc')}
        />
        <MetricCard
          label="Early RGB Stealth Stress"
          value={trend?.early_rgb_stealth_percent != null ? fmtArea(trend.early_rgb_stealth_percent, 1) : '—'}
          unit="%"
          sublabel="Stressed farmland still NDVI > 0.45"
          accent="amber"
          actionLabel="SPECTRAL LAB"
          onClick={() => onNavigate('spectral')}
        />
        <MetricCard
          label="Naive False Positives Filtered"
          value={trend?.confounder_false_positives_rejected != null ? fmtInt(trend.confounder_false_positives_rejected) : '—'}
          unit="px"
          sublabel={`${fmtArea(metadata?.physics_metrics?.naive_baseline?.confounder_rejection_rate_percent, 1)}% rejection vs B08 < 0.25`}
          accent="cyan"
          actionLabel="OPEN QC"
          onClick={() => onNavigate('qc')}
        />
      </section>

      <section className="grid-2">
        <article className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">Valid Farmland Breakdown</span>
              <h3 className="panel-title">District Stress Distribution</h3>
            </div>
            <span className="badge badge-neutral mono">
              {haPerPx != null ? `${fmtNum(haPerPx, 5)} ha / px` : '—'}
            </span>
          </div>
          <div className="panel-body">
            {dist ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 220px) 1fr', gap: 18, alignItems: 'center' }}>
                <div style={{ height: 210 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={56}
                        outerRadius={82}
                        paddingAngle={2}
                        stroke="#0D1322"
                        strokeWidth={2}
                      >
                        {pieData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip content={<PieTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {pieData.map((row) => (
                    <div className="bar-row" key={row.name}>
                      <div className="bar-row-head">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 500 }}>
                          <i className="swatch" style={{ background: row.color, borderRadius: '50%' }} />
                          {row.name}
                        </span>
                        <span className="mono" style={{ color: '#E2E8F0' }}>
                          {fmtArea(row.percent, 1)}% <span className="text-muted">· {fmtArea(row.area_ha, 1)} ha</span>
                        </span>
                      </div>
                      <div className="bar-track">
                        <div className="bar-fill" style={{ width: `${Math.min(100, row.percent)}%`, background: row.color }} />
                      </div>
                      <span className="mono text-muted" style={{ fontSize: 10 }}>
                        {fmtInt(row.pixels)} pixels
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <UnavailableState title="Stress distribution unavailable" description="The /brief endpoint did not return stress_distribution." />
            )}
          </div>
        </article>

        <article className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">Bi-Temporal Mean Shift · T1 → T2</span>
              <h3 className="panel-title">Valid Farmland Index Trend</h3>
            </div>
            <span className="badge badge-cyan mono">2 OBSERVATION DATES</span>
          </div>
          <div className="panel-body">
            {trendBarData.length > 0 ? (
              <>
                <div style={{ height: 195 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trendBarData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }} barGap={6}>
                      <CartesianGrid stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" vertical={false} />
                      <XAxis dataKey="index" tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono' }} axisLine={{ stroke: '#1C263B' }} tickLine={false} />
                      <YAxis domain={[0, 1]} tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }} axisLine={false} tickLine={false} />
                      <Tooltip content={<CustomTooltip />} cursor={{ fill: 'rgba(6,182,212,0.06)' }} />
                      <Legend wrapperStyle={{ fontSize: 11, fontFamily: 'JetBrains Mono' }} />
                      <Bar dataKey="T1" name={`T1 (${brief.t1_date})`} fill="#06B6D4" radius={[3, 3, 0, 0]} maxBarSize={36} />
                      <Bar dataKey="T2" name={`T2 (${brief.t2_date})`} fill="#10B981" radius={[3, 3, 0, 0]} maxBarSize={36} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                  {trendBarData.map((row) => (
                    <div className="mini-stat" key={row.index}>
                      <span>Δ {row.index}</span>
                      <strong className={`mono ${row.delta < 0 ? 'text-amber' : 'text-emerald'}`}>
                        {fmtSigned(row.delta, 3)}
                      </strong>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <UnavailableState title="Temporal index data unavailable" description="No T1/T2 mean indices returned by /brief." />
            )}
            <UnavailableState
              compact
              title="Multi-date (>2 scenes) time series unavailable"
              description="Current backend caches two dates per region (T1 and T2 only)."
            />
          </div>
        </article>
      </section>

      <section className="grid-2-asym">
        <article className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">50 × 50 px Block Ranking</span>
              <h3 className="panel-title">Top Stressed Coordinates</h3>
            </div>
            <span className="badge badge-severe mono">{hotspots.length} HOTSPOTS</span>
          </div>
          <div className="panel-body tight">
            {hotspots.length > 0 ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Coordinate</th>
                      <th>Severity</th>
                      <th>Block Mean</th>
                      <th>NDRE T2</th>
                      <th>NDMI T2</th>
                      <th>ΔNDMI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hotspots.map((pt, i) => (
                      <tr key={`${pt.lat}-${pt.lon}`}>
                        <td className="mono text-amber">0{i + 1}</td>
                        <td>
                          <button
                            type="button"
                            className="link-btn mono"
                            onClick={() => onInspectHotspot({ lat: pt.lat, lon: pt.lon }, { navigateTo: 'map' })}
                          >
                            <Crosshair size={12} />
                            {fmtCoord(pt.lat, pt.lon, 4)}
                          </button>
                        </td>
                        <td className={`mono ${pt.severity_score >= 0.65 ? 'text-red' : 'text-amber'}`}>{fmtNum(pt.severity_score, 3)}</td>
                        <td className="mono">{fmtNum(pt.block_mean_stress, 3)}</td>
                        <td className="mono">{fmtNum(pt.ndre_t2, 3)}</td>
                        <td className="mono">{fmtNum(pt.ndmi_t2, 3)}</td>
                        <td className={`mono ${pt.delta_ndmi < 0 ? 'text-amber' : 'text-emerald'}`}>{fmtSigned(pt.delta_ndmi, 3)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <UnavailableState title="No stressed hotspots reported" description="No 50×50 blocks exceeded the 0.35 stress threshold in this patch." />
            )}
          </div>
        </article>

        <article className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">Backend Action Summary</span>
              <h3 className="panel-title">Field Recommendations</h3>
            </div>
            <ShieldCheck size={15} className="text-emerald" />
          </div>
          <div className="panel-body">
            {recommendations.length > 0 ? (
              <ol className="recommendation-list">
                {recommendations.map((rec, i) => (
                  <li key={i}>
                    <span className="recommendation-idx mono">0{i + 1}</span>
                    <p>{rec}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <UnavailableState title="No recommendations returned" />
            )}
          </div>
        </article>
      </section>
    </>
  )
}
