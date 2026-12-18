import { useMemo, useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Crosshair, Eye, EyeOff, Pin, Trash2 } from 'lucide-react'
import { BAND_BY_WAVELENGTH, PIN_LABELS, SPECTRAL_REGIONS } from '../../constants/spectral.js'
import { fmtCoord, fmtNum } from '../../utils/format.js'
import UnavailableState from '../common/UnavailableState.jsx'

function CompareTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const row = payload[0]?.payload
  if (!row) return null
  return (
    <div className="chart-tooltip-box mono">
      <div className="chart-tooltip-title">
        <span>{row.code} · {row.name}</span>
        <span className="text-cyan">{row.wavelength} nm</span>
      </div>
      {payload.map((entry) => (
        <div className="chart-tooltip-row" key={entry.dataKey}>
          <span style={{ color: entry.color }}>{entry.name}</span>
          <strong>{entry.value != null ? fmtNum(entry.value, 4) : 'NaN'}</strong>
        </div>
      ))}
    </div>
  )
}

export default function MultiPixelCompareView({
  pixel,
  pinnedPixels,
  onPinCurrent,
  onRemovePin,
  onTogglePinVisibility,
  onClearPins,
  onInspectCoordinate,
}) {
  const [epoch, setEpoch] = useState('t2')

  const chartData = useMemo(() => {
    const baseWavelengths =
      pinnedPixels[0]?.pixel?.wavelengths_nm ||
      pixel?.wavelengths_nm ||
      [443, 490, 560, 665, 705, 740, 783, 842, 865, 945, 1610, 2190]

    return baseWavelengths.map((wl, i) => {
      const band = BAND_BY_WAVELENGTH[wl] || { code: 'B?', name: `${wl} nm` }
      const point = { wavelength: wl, code: band.code, name: band.name }
      for (const pin of pinnedPixels) {
        const arr = epoch === 't1' ? pin.pixel.reflectance_t1 : pin.pixel.reflectance_t2
        const v = arr?.[i]
        point[pin.slot] = v != null && Number.isFinite(Number(v)) ? Number(v) : null
      }
      return point
    })
  }, [epoch, pinnedPixels, pixel?.wavelengths_nm])

  const slots = PIN_LABELS.map((slot) => pinnedPixels.find((p) => p.slot === slot) || null)

  return (
    <>
      <section className="panel">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-eyebrow">Comparison Tray · Up to 3 Real Pixels</span>
            <h2 className="panel-title">Multi-Pixel Spectral Comparison</h2>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="segmented" role="group" aria-label="Select observation epoch">
              <button type="button" className={epoch === 't1' ? 'is-active' : ''} onClick={() => setEpoch('t1')}>
                T1 Baseline
              </button>
              <button type="button" className={epoch === 't2' ? 'is-active' : ''} onClick={() => setEpoch('t2')}>
                T2 Latest
              </button>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onPinCurrent}
              disabled={!pixel || pinnedPixels.length >= 3}
            >
              <Pin size={12} /> Pin Active Pixel
            </button>
            {pinnedPixels.length > 0 && (
              <button type="button" className="btn btn-sm" onClick={onClearPins}>
                Clear All
              </button>
            )}
          </div>
        </div>

        <div className="panel-body">
          <div className="pin-tray">
            {slots.map((entry, idx) => {
              const slotLabel = PIN_LABELS[idx]
              if (!entry) {
                return (
                  <div className="pin-card is-empty" key={slotLabel}>
                    <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>PIXEL {slotLabel}</span>
                    <span style={{ fontSize: 11 }}>Click map and press Pin to add</span>
                  </div>
                )
              }
              const eIdx = entry.pixel.indices || {}
              return (
                <div className="pin-card" key={entry.id} style={{ borderTop: `2px solid ${entry.color}` }}>
                  <div className="pin-card-head">
                    <span className="pin-slot-tag mono" style={{ color: entry.color }}>
                      <i className="pin-slot-dot" style={{ background: entry.color }} />
                      PIXEL {entry.slot}
                    </span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ padding: '0 6px', height: 24 }}
                        onClick={() => onTogglePinVisibility(entry.id)}
                        title={entry.visible ? 'Hide curve' : 'Show curve'}
                      >
                        {entry.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ padding: '0 6px', height: 24 }}
                        onClick={() => onRemovePin(entry.id)}
                        title={`Remove Pixel ${entry.slot}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="link-btn mono"
                    onClick={() => onInspectCoordinate({ lat: entry.pixel.lat, lon: entry.pixel.lon }, { navigateTo: 'map' })}
                  >
                    <Crosshair size={11} /> {fmtCoord(entry.pixel.lat, entry.pixel.lon, 4)}
                  </button>
                  <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: '#94A3B8' }}>
                    <span>{entry.pixel.status}</span>
                    <span>SCL {entry.pixel.scl_class}</span>
                  </div>
                  <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5 }}>
                    <span>NDVI {fmtNum(eIdx.ndvi_t2, 2)}</span>
                    <span>NDRE {fmtNum(eIdx.ndre_t2, 2)}</span>
                    <span>NDMI {fmtNum(eIdx.ndmi_t2, 2)}</span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-eyebrow">Overlaid Reflectance Curves · {epoch.toUpperCase()}</span>
            <h3 className="panel-title">Spectral Signature Overlay</h3>
          </div>
        </div>
        <div className="panel-body">
          {pinnedPixels.length > 0 ? (
            <div className="spectral-chart-stage compact">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 12, right: 16, left: -12, bottom: 16 }}>
                  <CartesianGrid stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" />
                  {SPECTRAL_REGIONS.map((region) => (
                    <ReferenceArea
                      key={region.id}
                      x1={region.start}
                      x2={region.end}
                      fill={region.fill}
                      fillOpacity={region.opacity}
                      strokeOpacity={0}
                      label={{ value: region.short, position: 'insideTop', fill: region.fill, fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    />
                  ))}
                  <XAxis
                    dataKey="wavelength"
                    type="number"
                    domain={[410, 2240]}
                    ticks={[443, 490, 560, 665, 705, 740, 783, 842, 865, 945, 1610, 2190]}
                    tick={{ fill: '#94A3B8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    axisLine={{ stroke: '#273552' }}
                  />
                  <YAxis
                    domain={[0, 1]}
                    ticks={[0, 0.2, 0.4, 0.6, 0.8, 1.0]}
                    tick={{ fill: '#94A3B8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    axisLine={{ stroke: '#273552' }}
                  />
                  <Tooltip content={<CompareTooltip />} />
                  {pinnedPixels.map(
                    (pin) =>
                      pin.visible && (
                        <Line
                          key={pin.id}
                          type="linear"
                          dataKey={pin.slot}
                          name={`Pixel ${pin.slot} (${epoch.toUpperCase()})`}
                          stroke={pin.color}
                          strokeWidth={2.3}
                          connectNulls={false}
                          dot={{ r: 3.5, fill: pin.color, stroke: '#070B14', strokeWidth: 1.2 }}
                          activeDot={{ r: 5.5 }}
                        />
                      ),
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <UnavailableState
              title="No pixels pinned yet"
              description='Click "Pin Active Pixel" above or use the Pin button in the Orbital Map / Header to compare up to 3 real pixel spectra side by side.'
            />
          )}
        </div>
      </section>

      {pinnedPixels.length > 0 && (
        <section className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">Side-by-Side Metrics</span>
              <h3 className="panel-title">Pinned Pixel Summary Table</h3>
            </div>
          </div>
          <div className="panel-body tight">
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Slot</th>
                    <th>Coordinates</th>
                    <th>Quality Status</th>
                    <th>SCL</th>
                    <th>Severity</th>
                    <th>NDVI (T1 → T2)</th>
                    <th>NDRE (T1 → T2)</th>
                    <th>NDMI (T1 → T2)</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {pinnedPixels.map((pin) => {
                    const idx = pin.pixel.indices || {}
                    return (
                      <tr key={pin.id}>
                        <td className="mono" style={{ color: pin.color, fontWeight: 700 }}>
                          ● Pixel {pin.slot}
                        </td>
                        <td className="mono">{fmtCoord(pin.pixel.lat, pin.pixel.lon, 4)}</td>
                        <td>{pin.pixel.is_confounder ? `Rejected (${pin.pixel.status})` : 'Valid Farmland'}</td>
                        <td className="mono">{pin.pixel.scl_class}</td>
                        <td className="mono">{pin.pixel.severity_score != null ? fmtNum(pin.pixel.severity_score, 3) : 'MASKED'}</td>
                        <td className="mono">{fmtNum(idx.ndvi_t1, 3)} → {fmtNum(idx.ndvi_t2, 3)}</td>
                        <td className="mono">{fmtNum(idx.ndre_t1, 3)} → {fmtNum(idx.ndre_t2, 3)}</td>
                        <td className="mono">{fmtNum(idx.ndmi_t1, 3)} → {fmtNum(idx.ndmi_t2, 3)}</td>
                        <td>
                          <button type="button" className="btn btn-sm" onClick={() => onRemovePin(pin.id)}>
                            <Trash2 size={11} /> Remove
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </>
  )
}
