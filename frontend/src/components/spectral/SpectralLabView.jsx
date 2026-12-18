import { useMemo, useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Eye,
  EyeOff,
  Pin,
  RotateCcw,
  ZoomIn,
} from 'lucide-react'
import { BAND_BY_WAVELENGTH, SPECTRAL_BANDS, SPECTRAL_REGIONS } from '../../constants/spectral.js'
import { fmtCoord, fmtNum, fmtSigned, getStressTone } from '../../utils/format.js'
import { PixelQualityBadge, SclBadge } from '../common/StatusBadge.jsx'
import UnavailableState from '../common/UnavailableState.jsx'

const DEFAULT_DOMAIN = [410, 2240]

function SpectralTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const row = payload[0]?.payload
  if (!row) return null
  const delta = row.t1 != null && row.t2 != null ? row.t2 - row.t1 : null
  return (
    <div className="chart-tooltip-box mono">
      <div className="chart-tooltip-title">
        <span>{row.code} · {row.name}</span>
        <span className="text-cyan">{row.wavelength} nm</span>
      </div>
      <div className="chart-tooltip-row">
        <span className="text-muted">Region</span>
        <span>{row.region}</span>
      </div>
      <div className="chart-tooltip-row">
        <span style={{ color: '#06B6D4' }}>T1 Baseline</span>
        <strong>{row.t1 != null ? fmtNum(row.t1, 4) : 'MISSING / NaN'}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span style={{ color: '#10B981' }}>T2 Latest</span>
        <strong>{row.t2 != null ? fmtNum(row.t2, 4) : 'MISSING / NaN'}</strong>
      </div>
      <div className="chart-tooltip-row" style={{ borderTop: '1px solid #1C263B', paddingTop: 4, marginTop: 4 }}>
        <span className="text-muted">Δ (T2 − T1)</span>
        <strong className={delta == null ? 'text-muted' : delta < 0 ? 'text-amber' : 'text-emerald'}>
          {delta != null ? fmtSigned(delta, 4) : '—'}
        </strong>
      </div>
      <div style={{ fontSize: 9.5, color: '#64748B', marginTop: 5 }}>Click point to inspect physics</div>
    </div>
  )
}

export default function SpectralLabView({
  metadata,
  pixel,
  pixelLoading,
  selectedWavelength,
  onSelectWavelength,
  pinnedPixels,
  onPinCurrent,
}) {
  const [showT1, setShowT1] = useState(true)
  const [showT2, setShowT2] = useState(true)
  const [domain, setDomain] = useState(DEFAULT_DOMAIN)
  const [refAreaLeft, setRefAreaLeft] = useState(null)
  const [refAreaRight, setRefAreaRight] = useState(null)

  const chartData = useMemo(() => {
    if (!pixel?.wavelengths_nm) return []
    return pixel.wavelengths_nm.map((wl, i) => {
      const band = BAND_BY_WAVELENGTH[wl] || { code: `B?`, name: `${wl} nm`, region: 'Unknown' }
      const rawT1 = pixel.reflectance_t1?.[i]
      const rawT2 = pixel.reflectance_t2?.[i]
      const t1 = rawT1 != null && Number.isFinite(Number(rawT1)) ? Number(rawT1) : null
      const t2 = rawT2 != null && Number.isFinite(Number(rawT2)) ? Number(rawT2) : null
      return {
        wavelength: wl,
        code: band.code,
        name: band.name,
        region: band.region,
        t1,
        t2,
        delta: t1 != null && t2 != null ? t2 - t1 : null,
        missing: t1 == null || t2 == null,
      }
    })
  }, [pixel])

  const missingBands = useMemo(() => chartData.filter((row) => row.missing), [chartData])
  const selectedBandMeta = BAND_BY_WAVELENGTH[selectedWavelength] || SPECTRAL_BANDS[4]
  const selectedBandData = chartData.find((d) => d.wavelength === selectedBandMeta.wavelength)
  const stressTone = getStressTone(pixel?.severity_score, pixel?.is_confounder)
  const t2Color = pixel?.is_confounder ? '#E879F9' : stressTone.color

  const isZoomed = domain[0] !== DEFAULT_DOMAIN[0] || domain[1] !== DEFAULT_DOMAIN[1]

  function handleMouseDown(e) {
    if (e?.activeLabel != null) {
      setRefAreaLeft(Number(e.activeLabel))
      setRefAreaRight(null)
    }
  }

  function handleMouseMove(e) {
    if (refAreaLeft != null && e?.activeLabel != null) {
      setRefAreaRight(Number(e.activeLabel))
    }
  }

  function handleMouseUp() {
    if (refAreaLeft != null && refAreaRight != null && Math.abs(refAreaRight - refAreaLeft) >= 25) {
      const left = Math.min(refAreaLeft, refAreaRight)
      const right = Math.max(refAreaLeft, refAreaRight)
      setDomain([Math.max(400, left - 20), Math.min(2260, right + 20)])
    }
    setRefAreaLeft(null)
    setRefAreaRight(null)
  }

  function handleChartClick(e) {
    if (e?.activeLabel != null) {
      onSelectWavelength(Number(e.activeLabel))
    }
  }

  function panDomain(direction) {
    const span = domain[1] - domain[0]
    const step = span * 0.28 * direction
    let nextMin = domain[0] + step
    let nextMax = domain[1] + step
    if (nextMin < DEFAULT_DOMAIN[0]) {
      nextMin = DEFAULT_DOMAIN[0]
      nextMax = Math.min(DEFAULT_DOMAIN[1], nextMin + span)
    }
    if (nextMax > DEFAULT_DOMAIN[1]) {
      nextMax = DEFAULT_DOMAIN[1]
      nextMin = Math.max(DEFAULT_DOMAIN[0], nextMax - span)
    }
    setDomain([Math.round(nextMin), Math.round(nextMax)])
  }

  if (!pixel) {
    return (
      <UnavailableState
        title="No pixel selected for Spectral Lab"
        description="Click any coordinate in the Orbital Map or a hotspot in Overview to retrieve its real 12-band Sentinel-2 reflectance signature."
      />
    )
  }

  return (
    <div className="grid-spectral">
      <section className="panel">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-eyebrow">
              12-BAND SURFACE REFLECTANCE · {metadata?.t1 || 'T1'} → {metadata?.t2 || 'T2'}
            </span>
            <h2 className="panel-title">Interactive Spectral Signature Lab</h2>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className={`btn btn-sm ${showT1 ? 'btn-emerald' : ''}`}
              style={showT1 ? { borderColor: 'rgba(6,182,212,0.45)', background: 'rgba(6,182,212,0.12)', color: '#22D3EE' } : undefined}
              onClick={() => setShowT1((v) => !v)}
            >
              {showT1 ? <Eye size={12} /> : <EyeOff size={12} />} T1
            </button>
            <button
              type="button"
              className={`btn btn-sm`}
              style={showT2 ? { borderColor: `${t2Color}70`, background: `${t2Color}1F`, color: t2Color } : undefined}
              onClick={() => setShowT2((v) => !v)}
            >
              {showT2 ? <Eye size={12} /> : <EyeOff size={12} />} T2
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onPinCurrent}
              disabled={pinnedPixels.length >= 3}
              title="Pin current pixel to Multi-Pixel Compare"
            >
              <Pin size={12} /> Pin
            </button>
          </div>
        </div>

        <div className="panel-body">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <PixelQualityBadge pixel={pixel} />
              <SclBadge sclClass={pixel.scl_class} />
              <span className="badge badge-neutral mono">
                <Crosshair size={11} className="text-cyan" />
                {fmtCoord(pixel.lat, pixel.lon, 5)}
              </span>
            </div>

            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="mono text-muted" style={{ fontSize: 10, marginRight: 2 }}>
                <ZoomIn size={11} style={{ display: 'inline', verticalAlign: -1, marginRight: 3 }} />
                ZOOM:
              </span>
              {[
                { label: 'Full', range: DEFAULT_DOMAIN },
                { label: 'VIS+RE', range: [420, 810] },
                { label: 'Red Edge', range: [640, 890] },
                { label: 'SWIR', range: [1480, 2240] },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="btn btn-sm mono"
                  onClick={() => setDomain(preset.range)}
                >
                  {preset.label}
                </button>
              ))}
              {isZoomed && (
                <>
                  <button type="button" className="btn btn-sm" onClick={() => panDomain(-1)} title="Pan left" aria-label="Pan wavelength range left">
                    <ChevronLeft size={13} />
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => panDomain(1)} title="Pan right" aria-label="Pan wavelength range right">
                    <ChevronRight size={13} />
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setDomain(DEFAULT_DOMAIN)} title="Reset zoom">
                    <RotateCcw size={12} /> Reset
                  </button>
                </>
              )}
            </div>
          </div>

          {missingBands.length > 0 && (
            <div className="alert-banner is-info" role="status">
              <div className="alert-banner-left">
                <AlertTriangle size={14} />
                <span>
                  {missingBands.length} band(s) returned missing/NaN reflectance ({missingBands.map((b) => `${b.code} ${b.wavelength}nm`).join(', ')}). Gaps are left uninterpolated.
                </span>
              </div>
            </div>
          )}

          <div className="spectral-chart-stage" style={{ opacity: pixelLoading ? 0.6 : 1, transition: 'opacity 0.2s ease' }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={chartData}
                margin={{ top: 14, right: 16, left: -12, bottom: 18 }}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onClick={handleChartClick}
              >
                <CartesianGrid stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" />
                {SPECTRAL_REGIONS.map((region) => (
                  <ReferenceArea
                    key={region.id}
                    x1={region.start}
                    x2={region.end}
                    fill={region.fill}
                    fillOpacity={region.opacity}
                    stroke={region.fill}
                    strokeOpacity={0.18}
                    label={{
                      value: region.short,
                      position: 'insideTop',
                      fill: region.fill,
                      fontSize: 10,
                      fontFamily: 'JetBrains Mono',
                    }}
                  />
                ))}
                {refAreaLeft != null && refAreaRight != null && (
                  <ReferenceArea
                    x1={Math.min(refAreaLeft, refAreaRight)}
                    x2={Math.max(refAreaLeft, refAreaRight)}
                    fill="#06B6D4"
                    fillOpacity={0.16}
                    stroke="#06B6D4"
                    strokeOpacity={0.5}
                  />
                )}
                <ReferenceLine
                  x={selectedBandMeta.wavelength}
                  stroke="#06B6D4"
                  strokeDasharray="3 3"
                  strokeOpacity={0.7}
                />
                <XAxis
                  dataKey="wavelength"
                  type="number"
                  domain={domain}
                  allowDataOverflow
                  ticks={[443, 490, 560, 665, 705, 740, 783, 842, 865, 945, 1610, 2190]}
                  tick={{ fill: '#94A3B8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  axisLine={{ stroke: '#273552' }}
                  tickLine={{ stroke: '#273552' }}
                  label={{
                    value: 'Sentinel-2 Central Wavelength (nm) — drag across chart to zoom',
                    position: 'insideBottom',
                    offset: -12,
                    fill: '#64748B',
                    fontSize: 10,
                    fontFamily: 'JetBrains Mono',
                  }}
                />
                <YAxis
                  type="number"
                  domain={[0, 1]}
                  ticks={[0, 0.2, 0.4, 0.6, 0.8, 1.0]}
                  tick={{ fill: '#94A3B8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  axisLine={{ stroke: '#273552' }}
                  tickLine={false}
                  label={{
                    value: 'Reflectance',
                    angle: -90,
                    position: 'insideLeft',
                    offset: 20,
                    fill: '#64748B',
                    fontSize: 10,
                    fontFamily: 'JetBrains Mono',
                  }}
                />
                <Tooltip content={<SpectralTooltip />} />
                {showT1 && (
                  <Line
                    type="linear"
                    dataKey="t1"
                    name="T1"
                    stroke="#06B6D4"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                    connectNulls={false}
                    isAnimationActive
                    animationDuration={320}
                    dot={{ r: 3.5, fill: '#0D1322', stroke: '#06B6D4', strokeWidth: 1.5 }}
                    activeDot={{ r: 6, fill: '#06B6D4', stroke: '#070B14', strokeWidth: 2 }}
                  />
                )}
                {showT2 && (
                  <Line
                    type="linear"
                    dataKey="t2"
                    name="T2"
                    stroke={t2Color}
                    strokeWidth={2.5}
                    connectNulls={false}
                    isAnimationActive
                    animationDuration={320}
                    dot={{ r: 4, fill: t2Color, stroke: '#070B14', strokeWidth: 1.5 }}
                    activeDot={{ r: 6.5, fill: '#F1F5F9', stroke: t2Color, strokeWidth: 2 }}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="spectral-region-pills mono">
            {SPECTRAL_REGIONS.map((region) => (
              <span className="region-pill" key={region.id}>
                <i style={{ background: region.fill }} />
                <strong>{region.label}</strong>
                <span className="text-muted">{region.start}–{region.end} nm</span>
              </span>
            ))}
          </div>

          <div className="band-strip">
            {chartData.map((row) => (
              <button
                key={row.wavelength}
                type="button"
                className={`band-chip ${selectedBandMeta.wavelength === row.wavelength ? 'is-selected' : ''} ${row.missing ? 'is-missing' : ''}`}
                onClick={() => onSelectWavelength(row.wavelength)}
              >
                <div className="band-chip-top mono">
                  <span>{row.code}</span>
                  <span className="band-chip-wl">{row.wavelength}</span>
                </div>
                <span className={`band-chip-delta mono ${row.delta == null ? 'text-amber' : row.delta < 0 ? 'text-amber' : 'text-emerald'}`}>
                  {row.missing ? 'NaN' : fmtSigned(row.delta, 3)}
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <aside className="panel">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-eyebrow">Wavelength Inspector</span>
            <h3 className="panel-title">
              {selectedBandMeta.code} · {selectedBandMeta.name}
            </h3>
          </div>
          <span className="badge badge-cyan mono">{selectedBandMeta.wavelength} nm</span>
        </div>
        <div className="panel-body">
          <div className="wavelength-inspector-meta">
            <div className="mini-stat">
              <span>Spectral Region</span>
              <strong>{selectedBandMeta.region}</strong>
            </div>
            <div className="mini-stat">
              <span>Native Resolution</span>
              <strong className="mono">{selectedBandMeta.resolutionM} m</strong>
            </div>
            <div className="mini-stat">
              <span>T1 Reflectance</span>
              <strong className="mono text-cyan">
                {selectedBandData?.t1 != null ? fmtNum(selectedBandData.t1, 4) : 'MISSING'}
              </strong>
            </div>
            <div className="mini-stat">
              <span>T2 Reflectance</span>
              <strong className="mono" style={{ color: t2Color }}>
                {selectedBandData?.t2 != null ? fmtNum(selectedBandData.t2, 4) : 'MISSING'}
              </strong>
            </div>
          </div>

          <div className="mini-stat">
            <span>Delta (T2 − T1)</span>
            <strong className={`mono ${selectedBandData?.delta == null ? 'text-muted' : selectedBandData.delta < 0 ? 'text-amber' : 'text-emerald'}`}>
              {selectedBandData?.delta != null ? fmtSigned(selectedBandData.delta, 4) : 'Unavailable (missing band)'}
            </strong>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="panel-eyebrow">Biophysical Role</span>
            <strong style={{ fontSize: 12.5, color: '#F1F5F9' }}>{selectedBandMeta.role}</strong>
            <p style={{ margin: 0, fontSize: 12, color: '#94A3B8', lineHeight: 1.6 }}>
              {selectedBandMeta.description}
            </p>
          </div>

          <div className="kv-item">
            <span>Bandwidth (FWHM)</span>
            <strong className="mono">{selectedBandMeta.bandwidthNm} nm centered at {selectedBandMeta.wavelength} nm</strong>
          </div>

          <div style={{ borderTop: '1px solid #1C263B', paddingTop: 10 }}>
            <span className="panel-eyebrow">Pixel Diagnosis (Backend)</span>
            <p style={{ margin: '6px 0 0', fontSize: 11.5, color: '#CBD5E1', lineHeight: 1.55 }}>
              {pixel.diagnosis}
            </p>
          </div>
        </div>
      </aside>
    </div>
  )
}
