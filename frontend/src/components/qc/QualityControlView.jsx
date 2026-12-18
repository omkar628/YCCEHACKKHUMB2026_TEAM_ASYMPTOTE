import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { CheckCircle2, MapPin, ShieldAlert, ShieldCheck } from 'lucide-react'
import { BAND_BY_WAVELENGTH, REASON_COLORS, SCL_CLASSES } from '../../constants/spectral.js'
import { fmtArea, fmtCoord, fmtInt, fmtNum } from '../../utils/format.js'
import MetricCard from '../common/MetricCard.jsx'
import { PixelQualityBadge, SclBadge } from '../common/StatusBadge.jsx'
import UnavailableState from '../common/UnavailableState.jsx'

function QcTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const row = payload[0]?.payload
  if (!row) return null
  return (
    <div className="chart-tooltip-box mono">
      <div className="chart-tooltip-title">
        <span style={{ color: row.color }}>{row.label}</span>
      </div>
      <div className="chart-tooltip-row"><span>Code</span><strong>{row.code}</strong></div>
      <div className="chart-tooltip-row"><span>Pixels</span><strong>{fmtInt(row.pixel_count)}</strong></div>
      <div className="chart-tooltip-row"><span>Grid Share</span><strong>{fmtArea(row.percent_of_grid, 2)}%</strong></div>
    </div>
  )
}

export default function QualityControlView({ metadata, pixel, onOpenMaskMap }) {
  const confStats = metadata?.confounder_stats
  const physNaive = metadata?.physics_metrics?.naive_baseline
  const confNaive = confStats?.naive_baseline
  const categories = (confStats?.categories || []).map((cat) => ({
    ...cat,
    color: REASON_COLORS[cat.label] || '#64748B',
  }))

  const baselineCompareData = confNaive
    ? [
        {
          name: 'Naive Baseline (B08 < 0.25)',
          falsePositives: confNaive.naive_false_positives_on_nonfarmland ?? physNaive?.naive_confounder_false_positives ?? 0,
          color: '#EF4444',
        },
        {
          name: 'Phase-2 Filtered Pipeline',
          falsePositives: physNaive?.filtered_confounder_false_positives ?? 0,
          color: '#10B981',
        },
      ]
    : []

  const sclInfo = pixel ? SCL_CLASSES[pixel.scl_class] || { label: 'Unknown', color: '#64748B' } : null

  return (
    <>
      <section className="kpi-grid">
        <MetricCard
          label="Total Grid Pixels"
          value={confStats ? fmtInt(confStats.total_grid_pixels) : '—'}
          unit="px"
          sublabel={metadata?.shape ? `${metadata.shape[0]} × ${metadata.shape[1]} grid` : '—'}
          accent="cyan"
        />
        <MetricCard
          label="Valid Farmland Retained"
          value={metadata?.physics_metrics ? fmtInt(metadata.physics_metrics.valid_farmland_pixel_count) : '—'}
          unit="px"
          sublabel="Passed SCL & rooftop gates"
          accent="emerald"
        />
        <MetricCard
          label="Confounders Rejected"
          value={confNaive ? fmtInt(confNaive.phase2_rejected_pixels_total) : '—'}
          unit="px"
          sublabel={confStats?.total_grid_pixels && confNaive ? `${fmtArea((confNaive.phase2_rejected_pixels_total / confStats.total_grid_pixels) * 100, 1)}% of total grid` : '—'}
          accent="amber"
          actionLabel="MASK MAP"
          onClick={() => onOpenMaskMap('confounder_mask.png')}
        />
        <MetricCard
          label="False Positive Rejection"
          value={confNaive?.naive_confounder_rejection_rate_percent != null ? fmtArea(confNaive.naive_confounder_rejection_rate_percent, 1) : '—'}
          unit="%"
          sublabel={confNaive ? `${fmtInt(confNaive.naive_false_positive_pixels_rejected_by_phase2)} naive alarms blocked` : '—'}
          accent="emerald"
        />
      </section>

      <section className="grid-2-asym">
        <article className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">Phase-2 Mask Categories · confounder_stats</span>
              <h2 className="panel-title">Pixel Quality & Confounder Breakdown</h2>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => onOpenMaskMap('confounder_mask.png')}>
              <MapPin size={12} /> View Mask Layer
            </button>
          </div>
          <div className="panel-body">
            {categories.length > 0 ? (
              <>
                <div style={{ height: 240 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={categories} layout="vertical" margin={{ top: 4, right: 18, left: 24, bottom: 4 }}>
                      <CartesianGrid stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" horizontal={false} />
                      <XAxis type="number" tickFormatter={(v) => `${v}%`} tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }} axisLine={{ stroke: '#1C263B' }} />
                      <YAxis type="category" dataKey="label" width={118} tick={{ fill: '#CBD5E1', fontSize: 11, fontFamily: 'Inter' }} axisLine={false} tickLine={false} />
                      <Tooltip content={<QcTooltip />} cursor={{ fill: 'rgba(6,182,212,0.06)' }} />
                      <Bar dataKey="percent_of_grid" radius={[0, 4, 4, 0]} maxBarSize={22}>
                        {categories.map((cat) => (
                          <Cell key={cat.code} fill={cat.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Category</th>
                        <th>Pixel Count</th>
                        <th>Grid Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {categories.map((cat) => (
                        <tr key={cat.code}>
                          <td className="mono">{cat.code}</td>
                          <td>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: '#F1F5F9' }}>
                              <i className="swatch" style={{ background: cat.color }} />
                              {cat.label}
                            </span>
                          </td>
                          <td className="mono">{fmtInt(cat.pixel_count)}</td>
                          <td className="mono">{fmtArea(cat.percent_of_grid, 3)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <UnavailableState title="Confounder mask breakdown unavailable" description="The /metadata endpoint did not return confounder_stats.categories." />
            )}
          </div>
        </article>

        <article className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">Evaluation Benchmark</span>
              <h3 className="panel-title">Naive Baseline vs Filtered Pipeline</h3>
            </div>
            <ShieldCheck size={15} className="text-emerald" />
          </div>
          <div className="panel-body">
            {baselineCompareData.length > 0 ? (
              <>
                <div style={{ height: 190 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={baselineCompareData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                      <CartesianGrid stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" vertical={false} />
                      <XAxis dataKey="name" tick={{ fill: '#94A3B8', fontSize: 10, fontFamily: 'Inter' }} axisLine={{ stroke: '#1C263B' }} tickLine={false} />
                      <YAxis tickFormatter={(v) => v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}k` : v} tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        formatter={(val) => [`${fmtInt(val)} px`, 'Confounder False Positives']}
                        contentStyle={{ background: '#090E1B', border: '1px solid #273552', fontFamily: 'JetBrains Mono', fontSize: 11 }}
                      />
                      <Bar dataKey="falsePositives" radius={[4, 4, 0, 0]} maxBarSize={58}>
                        {baselineCompareData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="kv-grid" style={{ gridTemplateColumns: '1fr' }}>
                  <div className="kv-item">
                    <span>Naive Rule Evaluated</span>
                    <strong className="mono text-cyan">{physNaive?.rule || confNaive?.rule || '—'}</strong>
                  </div>
                  <div className="kv-item">
                    <span>Naive Total Flagged Pixels</span>
                    <strong className="mono">{fmtInt(confNaive?.naive_flagged_pixels_total)} px</strong>
                  </div>
                  <div className="kv-item">
                    <span>Naive Non-Farmland False Positives</span>
                    <strong className="mono text-red">{fmtInt(confNaive?.naive_false_positives_on_nonfarmland)} px</strong>
                  </div>
                  <div className="kv-item">
                    <span>Post-Filter False Positives</span>
                    <strong className="mono text-emerald">{fmtInt(physNaive?.filtered_confounder_false_positives ?? 0)} px</strong>
                  </div>
                </div>
              </>
            ) : (
              <UnavailableState title="Baseline evaluation metrics unavailable" />
            )}

            <UnavailableState
              compact
              title="Full-raster 12-class SCL histogram unavailable"
              description="Current backend returns pixel-level scl_class via /pixel and the 6-category Phase-2 summary via /metadata, not per-SCL-class grid counts."
            />
          </div>
        </article>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-eyebrow">Active Pixel Rejection & SCL Evidence</span>
            <h3 className="panel-title">Selected Pixel QC Inspector</h3>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <PixelQualityBadge pixel={pixel} />
            {pixel && <SclBadge sclClass={pixel.scl_class} />}
          </div>
        </div>
        <div className="panel-body">
          {pixel ? (
            <>
              <div className="kv-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                <div className="kv-item">
                  <span>Coordinate</span>
                  <strong className="mono">{fmtCoord(pixel.lat, pixel.lon, 5)}</strong>
                </div>
                <div className="kv-item">
                  <span>Gate Decision</span>
                  <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: pixel.is_confounder ? '#F59E0B' : '#10B981' }}>
                    {pixel.is_confounder ? <ShieldAlert size={13} /> : <CheckCircle2 size={13} />}
                    {pixel.is_confounder ? `Rejected · ${pixel.status}` : 'Accepted · Valid Farmland'}
                  </strong>
                </div>
                <div className="kv-item">
                  <span>T2 SCL Class</span>
                  <strong className="mono" style={{ color: sclInfo?.color }}>
                    {pixel.scl_class} — {sclInfo?.label}
                  </strong>
                </div>
                <div className="kv-item">
                  <span>Backend Diagnosis</span>
                  <strong style={{ fontSize: 11.5, fontWeight: 500, color: '#CBD5E1' }}>{pixel.diagnosis}</strong>
                </div>
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Band</th>
                      {(pixel.wavelengths_nm || []).map((wl) => (
                        <th key={`h-${wl}`}>{BAND_BY_WAVELENGTH[wl]?.code || wl}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="mono text-cyan">T1 Refl</td>
                      {(pixel.reflectance_t1 || []).map((v, i) => (
                        <td key={`t1-${i}`} className="mono">{v != null ? fmtNum(v, 3) : 'NaN'}</td>
                      ))}
                    </tr>
                    <tr>
                      <td className="mono text-emerald">T2 Refl</td>
                      {(pixel.reflectance_t2 || []).map((v, i) => (
                        <td key={`t2-${i}`} className="mono">{v != null ? fmtNum(v, 3) : 'NaN'}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
              <span className="text-muted" style={{ fontSize: 11 }}>
                Tip: Click any magenta or gray area on the Confounder Mask layer in the Orbital Map to inspect a rejected pixel&apos;s exact SCL class, rejection reason, and reflectance values here.
              </span>
            </>
          ) : (
            <UnavailableState title="No pixel selected" description="Click any location on the Orbital Map to inspect its QC classification and band values." />
          )}
        </div>
      </section>
    </>
  )
}
