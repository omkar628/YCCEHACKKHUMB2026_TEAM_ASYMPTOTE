import { useMemo } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { CheckCircle2, ChevronRight, Crosshair, Microscope, ShieldAlert } from 'lucide-react'
import { BAND_BY_WAVELENGTH, SCL_CLASSES } from '../../constants/spectral.js'
import { buildDeterministicInterpretation, fmtCoord, fmtNum, fmtSigned, getStressTone } from '../../utils/format.js'
import { PixelQualityBadge, SclBadge } from '../common/StatusBadge.jsx'
import UnavailableState from '../common/UnavailableState.jsx'

function DeltaTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const row = payload[0]?.payload
  if (!row) return null
  return (
    <div className="chart-tooltip-box mono">
      <div className="chart-tooltip-title">
        <span>{row.code} · {row.name}</span>
        <span className="text-cyan">{row.wavelength} nm</span>
      </div>
      <div className="chart-tooltip-row"><span>T1</span><strong>{fmtNum(row.t1, 4)}</strong></div>
      <div className="chart-tooltip-row"><span>T2</span><strong>{fmtNum(row.t2, 4)}</strong></div>
      <div className="chart-tooltip-row">
        <span>Δ (T2 − T1)</span>
        <strong className={row.delta < 0 ? 'text-amber' : 'text-emerald'}>{fmtSigned(row.delta, 4)}</strong>
      </div>
    </div>
  )
}

export default function ChangeDetectiveView({ metadata, brief, pixel, onNavigate }) {
  const t1Date = metadata?.t1 || brief?.t1_date || 'T1'
  const t2Date = metadata?.t2 || brief?.t2_date || 'T2'

  const bandRows = useMemo(() => {
    if (!pixel?.wavelengths_nm) return []
    return pixel.wavelengths_nm.map((wl, i) => {
      const band = BAND_BY_WAVELENGTH[wl] || { code: 'B?', name: `${wl}nm`, region: '—' }
      const t1 = pixel.reflectance_t1?.[i]
      const t2 = pixel.reflectance_t2?.[i]
      const validT1 = t1 != null && Number.isFinite(Number(t1)) ? Number(t1) : null
      const validT2 = t2 != null && Number.isFinite(Number(t2)) ? Number(t2) : null
      const delta = validT1 != null && validT2 != null ? validT2 - validT1 : null
      return {
        wavelength: wl,
        code: band.code,
        name: band.name,
        region: band.region,
        t1: validT1,
        t2: validT2,
        delta,
        significant: delta != null && Math.abs(delta) >= 0.04,
      }
    })
  }, [pixel])

  if (!pixel) {
    return (
      <UnavailableState
        title="No pixel selected for forensic inspection"
        description="Select a coordinate on the Orbital Map or Overview hotspot table to inspect T1 → T2 changes."
      />
    )
  }

  const idx = pixel.indices || {}
  const sclInfo = SCL_CLASSES[pixel.scl_class] || { label: 'Unknown', category: 'Unknown', color: '#64748B' }
  const stressTone = getStressTone(pixel.severity_score, pixel.is_confounder)
  const interpretation = buildDeterministicInterpretation(pixel, t1Date, t2Date)

  const indexCards = [
    { name: 'NDVI', desc: 'Broad-band Canopy Greenness', t1: idx.ndvi_t1, t2: idx.ndvi_t2, formula: '(B08−B04)/(B08+B04)' },
    { name: 'NDRE', desc: 'Red-Edge Chlorophyll Content', t1: idx.ndre_t1, t2: idx.ndre_t2, formula: '(B8A−B05)/(B8A+B05)' },
    { name: 'NDMI', desc: 'SWIR Canopy Water Content', t1: idx.ndmi_t1, t2: idx.ndmi_t2, formula: '(B08−B11)/(B08+B11)' },
  ]

  const gates = [
    { label: 'Orbital Swath Coverage (SCL ≠ 0)', pass: pixel.scl_class !== 0, detail: pixel.scl_class === 0 ? 'Outside Swath' : 'Covered' },
    { label: 'Cloud / Cirrus Flag (SCL 8,9,10)', pass: ![8, 9, 10].includes(pixel.scl_class) && pixel.status !== 'Cloud/Cirrus', detail: pixel.status === 'Cloud/Cirrus' ? 'Flagged' : 'Clear (T2)' },
    { label: 'Cloud Shadow Flag (SCL 3)', pass: pixel.scl_class !== 3 && pixel.status !== 'Cloud Shadow', detail: pixel.status === 'Cloud Shadow' ? 'Flagged' : 'Clear (T2)' },
    { label: 'Valid Farmland Mask', pass: !pixel.is_confounder, detail: pixel.is_confounder ? `Rejected (${pixel.status})` : 'Passed' },
  ]

  return (
    <>
      <section className="panel">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-eyebrow">Forensic Observation Metadata</span>
            <h2 className="panel-title">Spectral Change Detective</h2>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <PixelQualityBadge pixel={pixel} />
            <SclBadge sclClass={pixel.scl_class} />
          </div>
        </div>
        <div className="panel-body">
          <div className="kv-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
            <div className="kv-item">
              <span>Coordinate</span>
              <strong className="mono"><Crosshair size={11} style={{ display: 'inline', marginRight: 4, color: '#06B6D4' }} />{fmtCoord(pixel.lat, pixel.lon, 5)}</strong>
            </div>
            <div className="kv-item">
              <span>Acquisition Dates</span>
              <strong className="mono">{t1Date} → {t2Date}</strong>
            </div>
            <div className="kv-item">
              <span>SCL Classification (T2)</span>
              <strong className="mono" style={{ color: sclInfo.color }}>{pixel.scl_class} · {sclInfo.label}</strong>
            </div>
            <div className="kv-item">
              <span>Composite Severity</span>
              <strong className="mono" style={{ color: stressTone.color }}>
                {pixel.severity_score != null ? `${pixel.severity_score.toFixed(4)} (${stressTone.label})` : 'MASKED'}
              </strong>
            </div>
          </div>

          <div className="interpretation-box">
            <div className="mono" style={{ fontSize: 10, color: '#06B6D4', marginBottom: 4, letterSpacing: '0.08em' }}>
              <Microscope size={12} style={{ display: 'inline', verticalAlign: -2, marginRight: 5 }} />
              DETERMINISTIC RULE-BASED INTERPRETATION (DERIVED STRICTLY FROM BACKEND VALUES)
            </div>
            {interpretation}
          </div>
        </div>
      </section>

      <section className="index-delta-grid">
        {indexCards.map((card) => {
          const delta = card.t1 != null && card.t2 != null ? card.t2 - card.t1 : null
          return (
            <article className="index-delta-card" key={card.name}>
              <div className="index-delta-head">
                <strong className="mono" style={{ fontSize: 13 }}>{card.name}</strong>
                <span className={`badge mono ${delta == null ? 'badge-neutral' : delta < 0 ? 'badge-moderate' : 'badge-healthy'}`}>
                  {fmtSigned(delta, 4)}
                </span>
              </div>
              <span className="text-muted" style={{ fontSize: 11 }}>{card.desc}</span>
              <div className="index-delta-values mono">
                <span className="text-cyan">{fmtNum(card.t1, 3)}</span>
                <ChevronRight size={14} className="text-muted" />
                <span>{fmtNum(card.t2, 3)}</span>
              </div>
              <div className="index-delta-sub mono">
                <span>{t1Date} → {t2Date}</span>
                <span>{card.formula}</span>
              </div>
            </article>
          )
        })}
      </section>

      <section className="grid-2-asym">
        <article className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">Band-by-Band Reflectance Shift</span>
              <h3 className="panel-title">Δ Reflectance (T2 − T1)</h3>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => onNavigate('spectral')}>
              View Full Curves
            </button>
          </div>
          <div className="panel-body">
            <div style={{ height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={bandRows} margin={{ top: 8, right: 10, left: -14, bottom: 4 }}>
                  <CartesianGrid stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" vertical={false} />
                  <XAxis dataKey="code" tick={{ fill: '#94A3B8', fontSize: 10, fontFamily: 'JetBrains Mono' }} axisLine={{ stroke: '#1C263B' }} tickLine={false} />
                  <YAxis tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }} axisLine={false} tickLine={false} />
                  <ReferenceLine y={0} stroke="#475569" />
                  <Tooltip content={<DeltaTooltip />} cursor={{ fill: 'rgba(6,182,212,0.06)' }} />
                  <Bar dataKey="delta" radius={[3, 3, 0, 0]} maxBarSize={30}>
                    {bandRows.map((row) => (
                      <Cell
                        key={row.code}
                        fill={
                          row.region === 'Red Edge'
                            ? '#10B981'
                            : row.region === 'SWIR'
                              ? '#F59E0B'
                              : row.region === 'NIR'
                                ? '#06B6D4'
                                : '#64748B'
                        }
                        fillOpacity={row.significant ? 1 : 0.65}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="spectral-region-pills mono">
              <span className="region-pill"><i style={{ background: '#64748B' }} /> Visible</span>
              <span className="region-pill"><i style={{ background: '#10B981' }} /> Red Edge</span>
              <span className="region-pill"><i style={{ background: '#06B6D4' }} /> NIR</span>
              <span className="region-pill"><i style={{ background: '#F59E0B' }} /> SWIR</span>
            </div>
          </div>
        </article>

        <article className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">Confounder & Mask Checks</span>
              <h3 className="panel-title">Quality Gate Status</h3>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => onNavigate('qc')}>
              Open QC
            </button>
          </div>
          <div className="panel-body">
            <div className="gate-grid" style={{ gridTemplateColumns: '1fr' }}>
              {gates.map((gate) => (
                <div className="gate-item" key={gate.label}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, color: '#CBD5E1' }}>
                    {gate.pass ? (
                      <CheckCircle2 size={14} className="text-emerald" />
                    ) : (
                      <ShieldAlert size={14} className="text-red" />
                    )}
                    {gate.label}
                  </span>
                  <span className={`mono ${gate.pass ? 'text-emerald' : 'text-red'}`} style={{ fontSize: 10.5 }}>
                    {gate.detail}
                  </span>
                </div>
              ))}
            </div>
            <div className="kv-item">
              <span>Confounder Rejection Reason (Backend)</span>
              <strong className={pixel.is_confounder ? 'text-amber' : 'text-emerald'}>
                {pixel.is_confounder ? pixel.status : 'None — Valid Farmland'}
              </strong>
            </div>
            <div className="kv-item">
              <span>Backend Diagnosis String</span>
              <strong style={{ fontWeight: 500, color: '#CBD5E1' }}>{pixel.diagnosis}</strong>
            </div>
          </div>
        </article>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-eyebrow">Exact Numerical Values</span>
            <h3 className="panel-title">12-Band Reflectance Delta Table</h3>
          </div>
        </div>
        <div className="panel-body tight">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Band</th>
                  <th>Name</th>
                  <th>Region</th>
                  <th>Wavelength</th>
                  <th>T1 ({t1Date})</th>
                  <th>T2 ({t2Date})</th>
                  <th>Δ (T2 − T1)</th>
                  <th>Flag</th>
                </tr>
              </thead>
              <tbody>
                {bandRows.map((row) => (
                  <tr key={row.code} className={row.significant ? 'is-highlighted' : ''}>
                    <td className="mono" style={{ color: '#F1F5F9', fontWeight: 600 }}>{row.code}</td>
                    <td>{row.name}</td>
                    <td>{row.region}</td>
                    <td className="mono">{row.wavelength} nm</td>
                    <td className="mono text-cyan">{row.t1 != null ? fmtNum(row.t1, 4) : 'NaN'}</td>
                    <td className="mono">{row.t2 != null ? fmtNum(row.t2, 4) : 'NaN'}</td>
                    <td className={`mono ${row.delta == null ? 'text-muted' : row.delta < 0 ? 'text-amber' : 'text-emerald'}`}>
                      {row.delta != null ? fmtSigned(row.delta, 4) : '—'}
                    </td>
                    <td>
                      {row.delta == null ? (
                        <span className="badge badge-moderate mono">MISSING</span>
                      ) : row.significant ? (
                        <span className="badge badge-cyan mono">Δ ≥ 0.04</span>
                      ) : (
                        <span className="badge badge-neutral mono">STABLE</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </>
  )
}
