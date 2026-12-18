import { useEffect, useState } from 'react'
import { ImageOverlay, MapContainer, Marker, Rectangle, TileLayer, Tooltip as LeafletTooltip, useMap, useMapEvents } from 'react-leaflet'
import { divIcon } from 'leaflet'
import {
  Activity,
  Clock3,
  Crosshair,
  LocateFixed,
  MapPin,
  Pin,
  Radio,
  ScanSearch,
  ShieldCheck,
} from 'lucide-react'
import { AVAILABLE_OVERLAY_LAYERS, INDIA_BOUNDS, UNAVAILABLE_OVERLAY_LAYERS } from '../../constants/spectral.js'
import { getLayerUrl } from '../../services/api.js'
import { fmtCoord, fmtNum, fmtSigned, getStressTone } from '../../utils/format.js'
import { PixelQualityBadge, SclBadge } from '../common/StatusBadge.jsx'

const crosshairIcon = divIcon({
  className: 'crosshair-icon-root',
  html: '<span class="map-crosshair"><i></i></span>',
  iconSize: [30, 30],
  iconAnchor: [15, 15],
})

const hotspotIcon = divIcon({
  className: 'hotspot-icon-root',
  html: '<span class="map-hotspot-dot"></span>',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
})

function makePinIcon(slot, color) {
  return divIcon({
    className: 'pin-icon-root',
    html: `<span class="map-pin-badge" style="background:${color}">${slot}</span>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  })
}

function MapEvents({ onSelect, onCursorMove, scanning }) {
  useMapEvents({
    click(event) {
      if (!scanning) {
        onSelect({ lat: event.latlng.lat, lon: event.latlng.lng })
      }
    },
    mousemove(event) {
      onCursorMove({ lat: event.latlng.lat, lon: event.latlng.lng })
    },
    mouseout() {
      onCursorMove(null)
    },
  })
  return null
}

function MapViewportSync({ bounds, selectedLocation, fitTrigger }) {
  const map = useMap()
  useEffect(() => {
    if (bounds) {
      map.fitBounds(bounds, { padding: [24, 24], animate: false })
    }
  }, [map, bounds?.[0]?.[0], bounds?.[0]?.[1], bounds?.[1]?.[0], bounds?.[1]?.[1], fitTrigger])

  useEffect(() => {
    if (selectedLocation && bounds) {
      const [[s, w], [n, e]] = bounds
      const inside =
        selectedLocation.lat >= s && selectedLocation.lat <= n &&
        selectedLocation.lon >= w && selectedLocation.lon <= e
      if (inside) {
        map.panTo([selectedLocation.lat, selectedLocation.lon], { animate: true, duration: 0.35 })
      }
    }
  }, [map, selectedLocation?.lat, selectedLocation?.lon])

  return null
}

function MapControls({ bounds, showHotspots, onToggleHotspots, onFocusPatch }) {
  const map = useMap()
  return (
    <div className="map-overlay-controls">
      <button
        type="button"
        className={`map-ctrl-btn ${showHotspots ? 'is-active' : ''}`}
        onClick={(e) => {
          e.stopPropagation()
          onToggleHotspots()
        }}
      >
        {showHotspots ? 'HOTSPOTS: ON' : 'HOTSPOTS: OFF'}
      </button>
      <button
        type="button"
        className="map-ctrl-btn"
        onClick={(e) => {
          e.stopPropagation()
          map.setView([22.5, 79.0], 5)
        }}
      >
        INDIA VIEW
      </button>
      <button
        type="button"
        className="map-ctrl-btn"
        disabled={!bounds}
        onClick={(e) => {
          e.stopPropagation()
          onFocusPatch()
        }}
      >
        FOCUS PATCH
      </button>
    </div>
  )
}

export default function OrbitalMapView({
  metadata,
  brief,
  pixel,
  selectedLocation,
  regionId,
  activeLayer,
  onLayerChange,
  opacity,
  onOpacityChange,
  cursorCoords,
  onCursorMove,
  showHotspots,
  onToggleHotspots,
  pinnedPixels,
  onPinCurrent,
  pixelLoading,
  scanning,
  lastQueryLatencyMs,
  onSelect,
  onNavigate,
}) {
  const [fitTrigger, setFitTrigger] = useState(0)
  const [scanLat, setScanLat] = useState('')
  const [scanLon, setScanLon] = useState('')
  const [scanFormError, setScanFormError] = useState('')

  const bounds = metadata?.bounds
  const hotspots = brief?.top_stressed_coordinates || []
  const layerUrl = bounds ? getLayerUrl(activeLayer, regionId, metadata?.t2 || '') : null
  const stressTone = getStressTone(pixel?.severity_score, pixel?.is_confounder)
  const idx = pixel?.indices || {}
  const canPin = Boolean(pixel) && pinnedPixels.length < 3

  function handleScanSubmit(e) {
    e.preventDefault()
    const lat = Number(scanLat)
    const lon = Number(scanLon)
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setScanFormError('Enter valid numeric latitude and longitude.')
      return
    }
    if (lat < INDIA_BOUNDS.minLat || lat > INDIA_BOUNDS.maxLat || lon < INDIA_BOUNDS.minLon || lon > INDIA_BOUNDS.maxLon) {
      setScanFormError(`Coordinates must be inside India (${INDIA_BOUNDS.minLat}–${INDIA_BOUNDS.maxLat}°N, ${INDIA_BOUNDS.minLon}–${INDIA_BOUNDS.maxLon}°E).`)
      return
    }
    setScanFormError('')
    onSelect({ lat, lon }, { forceScan: true })
  }

  return (
    <div className="grid-map">
      <section className="panel">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-eyebrow">SENTINEL-2 L2A · EPSG:4326</span>
            <h2 className="panel-title">Interactive Orbital Map</h2>
          </div>
          <label className="opacity-slider mono">
            <span>OPACITY</span>
            <input
              type="range"
              min="0"
              max="100"
              value={opacity}
              onChange={(e) => onOpacityChange(Number(e.target.value))}
              aria-label="Overlay layer opacity"
            />
            <strong style={{ minWidth: 32, textAlign: 'right' }}>{opacity}%</strong>
          </label>
        </div>

        <div className="panel-body tight">
          <div className="map-toolbar-row">
            <div className="segmented" role="group" aria-label="Backend raster overlays">
              {AVAILABLE_OVERLAY_LAYERS.map((layer) => (
                <button
                  key={layer.file}
                  type="button"
                  className={activeLayer === layer.file ? 'is-active' : ''}
                  onClick={() => onLayerChange(layer.file)}
                  aria-pressed={activeLayer === layer.file}
                >
                  {layer.label}
                </button>
              ))}
            </div>
          </div>

          <div className="unavailable-layer-strip mono" title="These raster layers are not generated by the current FastAPI backend.">
            <span>UNAVAILABLE OVERLAYS:</span>
            {UNAVAILABLE_OVERLAY_LAYERS.map((l) => (
              <span key={l.file} className="unavailable-layer-chip" title={l.reason}>
                {l.short} (no API raster)
              </span>
            ))}
          </div>

          <div className="map-viewport">
            {bounds ? (
              <MapContainer
                center={[22.5, 79.0]}
                zoom={6}
                minZoom={4}
                maxZoom={17}
                scrollWheelZoom
                className="leaflet-host"
              >
                <TileLayer
                  attribution="Tiles © Esri"
                  url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
                  maxZoom={20}
                />
                <TileLayer
                  attribution="Labels © Esri"
                  url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
                  opacity={0.55}
                  maxZoom={20}
                />
                {layerUrl && (
                  <ImageOverlay
                    key={`${regionId}-${metadata?.t2}-${activeLayer}`}
                    url={layerUrl}
                    bounds={bounds}
                    opacity={opacity / 100}
                  />
                )}
                <Rectangle
                  bounds={bounds}
                  pathOptions={{ color: '#06B6D4', weight: 1.5, dashArray: '5 4', fill: false, interactive: false }}
                />

                {showHotspots &&
                  hotspots.map((pt, i) => (
                    <Marker
                      key={`hs-${i}-${pt.lat}-${pt.lon}`}
                      position={[pt.lat, pt.lon]}
                      icon={hotspotIcon}
                      eventHandlers={{ click: () => onSelect({ lat: pt.lat, lon: pt.lon }) }}
                    >
                      <LeafletTooltip direction="top" offset={[0, -6]}>
                        <span className="mono" style={{ fontSize: 10 }}>
                          Hotspot #{i + 1} · Stress {fmtNum(pt.severity_score, 3)}
                        </span>
                      </LeafletTooltip>
                    </Marker>
                  ))}

                {pinnedPixels.map((pin) => (
                  <Marker
                    key={pin.id}
                    position={[pin.pixel.lat, pin.pixel.lon]}
                    icon={makePinIcon(pin.slot, pin.color)}
                    eventHandlers={{ click: () => onSelect({ lat: pin.pixel.lat, lon: pin.pixel.lon }) }}
                  >
                    <LeafletTooltip direction="top" offset={[0, -10]}>
                      <span className="mono" style={{ fontSize: 10 }}>
                        Pixel {pin.slot} · {pin.pixel.status}
                      </span>
                    </LeafletTooltip>
                  </Marker>
                ))}

                {selectedLocation && (
                  <Marker
                    position={[selectedLocation.lat, selectedLocation.lon]}
                    icon={crosshairIcon}
                    interactive={false}
                  />
                )}

                <MapEvents onSelect={onSelect} onCursorMove={onCursorMove} scanning={scanning} />
                <MapViewportSync bounds={bounds} selectedLocation={selectedLocation} fitTrigger={fitTrigger} />
                <MapControls
                  bounds={bounds}
                  showHotspots={showHotspots}
                  onToggleHotspots={onToggleHotspots}
                  onFocusPatch={() => setFitTrigger((c) => c + 1)}
                />
              </MapContainer>
            ) : (
              <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: '#64748B' }} className="mono">
                <span><MapPin size={18} style={{ display: 'inline', marginRight: 6 }} /> Waiting for backend geographic bounds…</span>
              </div>
            )}

            {(pixelLoading || scanning) && (
              <div className="map-loading-pill mono">
                <Radio size={12} className="spin" />
                {scanning ? 'STREAMING SENTINEL-2 PATCH…' : 'QUERYING /pixel…'}
              </div>
            )}

            <div className="map-cursor-readout mono">
              <span>
                <Crosshair size={11} style={{ display: 'inline', marginRight: 4, verticalAlign: -1, color: '#06B6D4' }} />
                {cursorCoords ? fmtCoord(cursorCoords.lat, cursorCoords.lon, 5) : 'Move cursor over map'}
              </span>
              {metadata?.shape && (
                <span className="text-muted">GRID {metadata.shape[0]}×{metadata.shape[1]}</span>
              )}
            </div>
          </div>

          <div className="map-legend-bar mono">
            {activeLayer === 'stress_t2.png' && (
              <div className="legend-gradient-wrap">
                <span>0.00 Healthy</span>
                <div className="legend-gradient-bar" />
                <span>0.35 Mod</span>
                <span>0.65–1.00 Severe</span>
              </div>
            )}
            {activeLayer === 'confounder_mask.png' && (
              <div className="legend-swatches">
                <span><i className="swatch" style={{ background: '#FF2D91' }} /> Cloud / Shadow / Bright Roof</span>
                <span><i className="swatch" style={{ background: '#8C94A0' }} /> Bare Soil / Urban / Water</span>
                <span><i className="swatch" style={{ background: 'transparent', border: '1px solid #334155' }} /> Valid Farmland (Transparent)</span>
              </div>
            )}
            {activeLayer === 'rgb_t2.png' && (
              <div className="legend-swatches">
                <span><i className="swatch" style={{ background: '#10B981' }} /> 2–98% Percentile Stretch True-Color (B04 / B03 / B02)</span>
              </div>
            )}
            <span className="text-muted">Click outside patch (within India) to stream live via POST /scan</span>
          </div>
        </div>
      </section>

      <aside style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <section className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">Live Pixel Telemetry</span>
              <h3 className="panel-title">Selected Location</h3>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onPinCurrent}
              disabled={!canPin}
              title={pinnedPixels.length >= 3 ? 'Maximum 3 pinned pixels' : 'Pin for Multi-Pixel Compare'}
            >
              <Pin size={11} /> {pinnedPixels.length >= 3 ? 'Tray Full' : 'Pin'}
            </button>
          </div>
          <div className="panel-body tight">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <PixelQualityBadge pixel={pixel} />
              {pixel && <SclBadge sclClass={pixel.scl_class} />}
            </div>

            <div className="kv-grid">
              <div className="kv-item">
                <span>Coordinate</span>
                <strong className="mono">{selectedLocation ? fmtCoord(selectedLocation.lat, selectedLocation.lon, 5) : '—'}</strong>
              </div>
              <div className="kv-item">
                <span>Query Latency</span>
                <strong className="mono">
                  {lastQueryLatencyMs != null ? `${lastQueryLatencyMs.toFixed(1)} ms RTT` : '—'}
                </strong>
              </div>
              <div className="kv-item">
                <span>Severity Score</span>
                <strong className="mono" style={{ color: stressTone.color }}>
                  {pixel?.severity_score != null ? `${pixel.severity_score.toFixed(3)} · ${stressTone.label}` : 'MASKED'}
                </strong>
              </div>
              <div className="kv-item">
                <span>Backend Calc</span>
                <strong className="mono">
                  {pixel?.calc_ms != null ? `${Number(pixel.calc_ms).toFixed(2)} ms` : '—'}
                  {pixel?.stream_s ? ` / ${Number(pixel.stream_s).toFixed(1)} s` : ' / cached'}
                </strong>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {[
                ['NDVI', idx.ndvi_t1, idx.ndvi_t2],
                ['NDRE', idx.ndre_t1, idx.ndre_t2],
                ['NDMI', idx.ndmi_t1, idx.ndmi_t2],
              ].map(([name, t1, t2]) => {
                const delta = t1 != null && t2 != null ? t2 - t1 : null
                return (
                  <div className="mini-stat" key={name}>
                    <span>{name} T2</span>
                    <strong className="mono">{fmtNum(t2, 3)}</strong>
                    <small className={`mono ${delta < 0 ? 'text-amber' : 'text-emerald'}`} style={{ fontSize: 10 }}>
                      {fmtSigned(delta, 3)}
                    </small>
                  </div>
                )
              })}
            </div>

            {pixel?.diagnosis && (
              <p style={{ margin: 0, fontSize: 11.5, color: '#94A3B8', lineHeight: 1.5, padding: '8px 10px', background: '#090E1B', border: '1px solid #1C263B', borderRadius: 6 }}>
                {pixel.diagnosis}
              </p>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button type="button" className="btn btn-sm" onClick={() => onNavigate('spectral')}>
                <Activity size={12} /> Spectral Lab
              </button>
              <button type="button" className="btn btn-sm" onClick={() => onNavigate('detective')}>
                <ShieldCheck size={12} /> Change Detective
              </button>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">On-Demand Patch Streaming</span>
              <h3 className="panel-title">Scan Region (POST /scan)</h3>
            </div>
            <ScanSearch size={14} className="text-cyan" />
          </div>
          <div className="panel-body tight">
            <form className="scan-form" onSubmit={handleScanSubmit}>
              <div className="field-group">
                <label htmlFor="scan-lat">LAT (°N)</label>
                <input
                  id="scan-lat"
                  type="number"
                  step="0.001"
                  placeholder="25.318"
                  value={scanLat}
                  onChange={(e) => setScanLat(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label htmlFor="scan-lon">LON (°E)</label>
                <input
                  id="scan-lon"
                  type="number"
                  step="0.001"
                  placeholder="82.974"
                  value={scanLon}
                  onChange={(e) => setScanLon(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={scanning}>
                <LocateFixed size={13} /> Scan
              </button>
            </form>
            {scanFormError && <span style={{ fontSize: 11, color: '#FCA5A5' }}>{scanFormError}</span>}
            <p className="text-muted" style={{ margin: 0, fontSize: 11 }}>
              Queries cached patches first or streams a real 500×500 Sentinel-2 L2A pair from Planetary Computer (lat 6.0–37.5, lon 68.0–97.5).
            </p>
            {hotspots.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, borderTop: '1px solid #1C263B', paddingTop: 8 }}>
                <span className="panel-eyebrow">Quick Hotspot Jump</span>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {hotspots.map((pt, i) => (
                    <button
                      key={`jump-${i}`}
                      type="button"
                      className="btn btn-sm mono"
                      onClick={() => onSelect({ lat: pt.lat, lon: pt.lon })}
                    >
                      #{i + 1} ({fmtNum(pt.severity_score, 2)})
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </aside>
    </div>
  )
}
