import { useCallback, useEffect, useRef, useState } from 'react'
import { ImageOverlay, MapContainer, Rectangle, TileLayer, useMap } from 'react-leaflet'
import { MoveHorizontal } from 'lucide-react'
import { AVAILABLE_OVERLAY_LAYERS } from '../../constants/spectral.js'
import { getLayerUrl } from '../../services/api.js'
import { fmtNum, fmtSigned } from '../../utils/format.js'
import UnavailableState from '../common/UnavailableState.jsx'

function FitBounds({ bounds }) {
  const map = useMap()
  useEffect(() => {
    if (bounds) {
      map.fitBounds(bounds, { padding: [20, 20], animate: false })
    }
  }, [map, bounds?.[0]?.[0], bounds?.[0]?.[1], bounds?.[1]?.[0], bounds?.[1]?.[1]])
  return null
}

/**
 * Synchronizes a clipped top Leaflet ImageOverlay layer inside the exact same map pane
 * so geographic bounds, pan, and zoom stay strictly locked at all times.
 */
function ClippedLayerPair({ leftUrl, rightUrl, bounds, dividerPct }) {
  const map = useMap()
  const rightOverlayRef = useRef(null)

  const updateClip = useCallback(() => {
    const overlay = rightOverlayRef.current
    if (!overlay) return
    const el = overlay.getElement()
    if (!el) return
    const container = map.getContainer()
    const mapRect = container.getBoundingClientRect()
    const imgRect = el.getBoundingClientRect()
    if (imgRect.width <= 0 || mapRect.width <= 0) return
    const splitClientX = mapRect.left + (mapRect.width * dividerPct) / 100
    const leftPct = Math.max(0, Math.min(100, ((splitClientX - imgRect.left) / imgRect.width) * 100))
    el.style.clipPath = `inset(0 0 0 ${leftPct}%)`
    el.style.WebkitClipPath = `inset(0 0 0 ${leftPct}%)`
  }, [dividerPct, map])

  useEffect(() => {
    updateClip()
    map.on('move zoom viewreset resize', updateClip)
    const id = requestAnimationFrame(updateClip)
    return () => {
      cancelAnimationFrame(id)
      map.off('move zoom viewreset resize', updateClip)
    }
  }, [map, updateClip])

  return (
    <>
      <ImageOverlay url={leftUrl} bounds={bounds} opacity={1} zIndex={210} />
      <ImageOverlay
        ref={rightOverlayRef}
        url={rightUrl}
        bounds={bounds}
        opacity={1}
        zIndex={220}
        eventHandlers={{ load: updateClip }}
      />
    </>
  )
}

export default function SwipeCompareView({
  metadata,
  brief,
  pixel,
  regionId,
  leftLayer,
  rightLayer,
  onLeftLayerChange,
  onRightLayerChange,
}) {
  const [dividerPct, setDividerPct] = useState(50)
  const stageRef = useRef(null)
  const draggingRef = useRef(false)

  const bounds = metadata?.bounds
  const leftMeta = AVAILABLE_OVERLAY_LAYERS.find((l) => l.file === leftLayer) || AVAILABLE_OVERLAY_LAYERS[1]
  const rightMeta = AVAILABLE_OVERLAY_LAYERS.find((l) => l.file === rightLayer) || AVAILABLE_OVERLAY_LAYERS[0]

  const updateFromClientX = useCallback((clientX) => {
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return
    const pct = ((clientX - rect.left) / rect.width) * 100
    setDividerPct(Math.max(4, Math.min(96, pct)))
  }, [])

  useEffect(() => {
    function handleMove(e) {
      if (!draggingRef.current) return
      const clientX = e.touches ? e.touches[0]?.clientX : e.clientX
      if (clientX != null) updateFromClientX(clientX)
    }
    function handleUp() {
      draggingRef.current = false
    }
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
    window.addEventListener('touchmove', handleMove)
    window.addEventListener('touchend', handleUp)
    return () => {
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
      window.removeEventListener('touchmove', handleMove)
      window.removeEventListener('touchend', handleUp)
    }
  }, [updateFromClientX])

  const leftUrl = bounds ? getLayerUrl(leftLayer, regionId, metadata?.t2 || '') : null
  const rightUrl = bounds ? getLayerUrl(rightLayer, regionId, metadata?.t2 || '') : null
  const trend = brief?.temporal_trend

  return (
    <>
      <UnavailableState
        tone="warning"
        compact
        title="T1 baseline raster PNG overlays unavailable from current backend API"
        description="The /layers/{layer_name} endpoint only serves T2 overlays (rgb_t2.png, stress_t2.png, confounder_mask.png). Swipe compares two real T2 layers aligned to identical geographic bounds; real T1 vs T2 quantitative deltas are shown below."
      />

      <section className="panel">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-eyebrow">Synchronized Geographic Bounds · {metadata?.t2 || 'T2'}</span>
            <h2 className="panel-title">Split-Screen Layer Swipe Comparator</h2>
          </div>
          <span className="badge badge-cyan mono">SPLIT {Math.round(dividerPct)}%</span>
        </div>

        <div className="panel-body tight">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="mono text-muted" style={{ fontSize: 10 }}>LEFT:</span>
              <div className="segmented">
                {AVAILABLE_OVERLAY_LAYERS.map((l) => (
                  <button
                    key={`l-${l.file}`}
                    type="button"
                    className={leftLayer === l.file ? 'is-active' : ''}
                    onClick={() => onLeftLayerChange(l.file)}
                  >
                    {l.short}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="mono text-muted" style={{ fontSize: 10 }}>RIGHT:</span>
              <div className="segmented">
                {AVAILABLE_OVERLAY_LAYERS.map((l) => (
                  <button
                    key={`r-${l.file}`}
                    type="button"
                    className={rightLayer === l.file ? 'is-active' : ''}
                    onClick={() => onRightLayerChange(l.file)}
                  >
                    {l.short}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div ref={stageRef} className="swipe-stage">
            {bounds && leftUrl && rightUrl ? (
              <MapContainer center={[21.1, 79.0]} zoom={10} minZoom={4} maxZoom={17} className="leaflet-host">
                <TileLayer
                  attribution="Tiles © Esri"
                  url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
                  maxZoom={20}
                />
                <ClippedLayerPair
                  key={`${regionId}-${leftLayer}-${rightLayer}`}
                  leftUrl={leftUrl}
                  rightUrl={rightUrl}
                  bounds={bounds}
                  dividerPct={dividerPct}
                />
                <Rectangle
                  bounds={bounds}
                  pathOptions={{ color: '#06B6D4', weight: 1, dashArray: '4 4', fill: false, interactive: false }}
                />
                <FitBounds bounds={bounds} />
              </MapContainer>
            ) : (
              <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: '#64748B' }} className="mono">
                Waiting for geographic bounds…
              </div>
            )}

            <div className="swipe-label left">LEFT · {leftMeta.label}</div>
            <div className="swipe-label right">RIGHT · {rightMeta.label}</div>

            <div
              className="swipe-divider"
              style={{ left: `${dividerPct}%` }}
              role="slider"
              tabIndex={0}
              aria-label="Swipe comparison divider position"
              aria-valuemin={4}
              aria-valuemax={96}
              aria-valuenow={Math.round(dividerPct)}
              onMouseDown={() => { draggingRef.current = true }}
              onTouchStart={() => { draggingRef.current = true }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') setDividerPct((p) => Math.max(4, p - 3))
                if (e.key === 'ArrowRight') setDividerPct((p) => Math.min(96, p + 3))
              }}
            >
              <span className="swipe-handle">
                <MoveHorizontal size={15} />
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="grid-2">
        <article className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">Real Bi-Temporal Comparison · Region Mean</span>
              <h3 className="panel-title">T1 ({metadata?.t1 || '—'}) vs T2 ({metadata?.t2 || '—'})</h3>
            </div>
          </div>
          <div className="panel-body tight">
            {trend ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {['ndvi', 'ndre', 'ndmi'].map((key) => (
                  <div className="mini-stat" key={key}>
                    <span>{key.toUpperCase()} MEAN</span>
                    <strong className="mono" style={{ fontSize: 12 }}>
                      {fmtNum(trend[key].t1_mean, 3)} → {fmtNum(trend[key].t2_mean, 3)}
                    </strong>
                    <small className={`mono ${trend[key].delta < 0 ? 'text-amber' : 'text-emerald'}`} style={{ fontSize: 10 }}>
                      Δ {fmtSigned(trend[key].delta, 3)}
                    </small>
                  </div>
                ))}
              </div>
            ) : (
              <UnavailableState compact title="Region mean trend unavailable" />
            )}
          </div>
        </article>

        <article className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">Real Bi-Temporal Comparison · Active Pixel</span>
              <h3 className="panel-title">Selected Pixel T1 → T2</h3>
            </div>
          </div>
          <div className="panel-body tight">
            {pixel?.indices ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {['ndvi', 'ndre', 'ndmi'].map((key) => {
                  const t1 = pixel.indices[`${key}_t1`]
                  const t2 = pixel.indices[`${key}_t2`]
                  const d = t1 != null && t2 != null ? t2 - t1 : null
                  return (
                    <div className="mini-stat" key={key}>
                      <span>{key.toUpperCase()}</span>
                      <strong className="mono" style={{ fontSize: 12 }}>
                        {fmtNum(t1, 3)} → {fmtNum(t2, 3)}
                      </strong>
                      <small className={`mono ${d < 0 ? 'text-amber' : 'text-emerald'}`} style={{ fontSize: 10 }}>
                        Δ {fmtSigned(d, 3)}
                      </small>
                    </div>
                  )
                })}
              </div>
            ) : (
              <UnavailableState compact title="No pixel selected" />
            )}
          </div>
        </article>
      </section>
    </>
  )
}
