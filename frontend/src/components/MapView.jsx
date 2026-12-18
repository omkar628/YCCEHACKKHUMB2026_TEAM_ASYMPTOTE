import { useEffect, useState } from 'react'
import { MapContainer, TileLayer, ImageOverlay, useMapEvents, Marker } from 'react-leaflet'
import L from 'leaflet'
import { API_BASE } from '../api.js'

const DEFAULT_BOUNDS = [[21.0, 78.85], [21.25, 79.15]]
const layerOptions = [
  { id: 'rgb', label: 'True RGB', file: 'rgb_t2.png' },
  { id: 'stress', label: 'Crop stress', file: 'stress_t2.png' },
  { id: 'confounder', label: 'Confounders', file: 'confounder_mask.png' },
]
const crosshair = L.divIcon({ className: 'crosshair-icon', html: '<span></span>', iconSize: [26, 26], iconAnchor: [13, 13] })
const loadingCrosshair = L.divIcon({ className: 'crosshair-icon loading', html: '<span></span>', iconSize: [26, 26], iconAnchor: [13, 13] })

function MapClick({ onPick, setPosition, bounds }) {
  useMapEvents({ click(event) {
    const { lat, lng } = event.latlng
    setPosition([lat, lng])
    const [[south, west], [north, east]] = bounds
    onPick(lat, lng, lat < south || lat > north || lng < west || lng > east)
  } })
  return null
}

export default function MapView({ onPick, busy }) {
  const [layer, setLayer] = useState('stress')
  const [opacity, setOpacity] = useState(0.78)
  const [tileStyle, setTileStyle] = useState('dark')
  const [bounds, setBounds] = useState(DEFAULT_BOUNDS)
  const [overlayAvailable, setOverlayAvailable] = useState(false)
  const [position, setPosition] = useState(null)
  const selected = layerOptions.find((option) => option.id === layer)
  const overlayUrl = `${API_BASE}/layers/${selected.file}`

  useEffect(() => {
    let active = true
    fetch(`${API_BASE}/metadata`, { signal: AbortSignal.timeout(1800) })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((metadata) => {
        if (!active) return
        if (metadata.bounds?.length === 2) setBounds(metadata.bounds)
        setOverlayAvailable(true)
      })
      .catch(() => active && setOverlayAvailable(false))
    return () => { active = false }
  }, [])

  const handleOverlayError = () => setOverlayAvailable(false)

  return (
    <div className="map-canvas">
      <MapContainer center={[21.1458, 79.0882]} zoom={10} minZoom={8} maxZoom={17} scrollWheelZoom className="leaflet-map">
        <TileLayer
          attribution={tileStyle === 'dark' ? '&copy; OpenStreetMap contributors &copy; CARTO' : '&copy; OpenStreetMap contributors'}
          url={tileStyle === 'dark'
            ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
            : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'}
        />
        {overlayAvailable && <ImageOverlay key={overlayUrl} url={overlayUrl} bounds={bounds} opacity={opacity} eventHandlers={{ error: handleOverlayError }} />}
        <MapClick onPick={onPick} setPosition={setPosition} bounds={bounds} />
        {position && <Marker position={position} icon={busy ? loadingCrosshair : crosshair} />}
      </MapContainer>

      <div className="map-controls">
        <span className="control-label">IMAGERY LAYER</span>
        <div className="layer-switcher">{layerOptions.map((option) => <button key={option.id} onClick={() => setLayer(option.id)} className={layer === option.id ? 'selected' : ''}>{option.label}</button>)}</div>
        <label className="opacity-control"><span>Overlay opacity</span><strong>{Math.round(opacity * 100)}%</strong><input type="range" min="0" max="100" value={opacity * 100} onChange={(event) => setOpacity(Number(event.target.value) / 100)} /></label>
        <label className="map-style"><span>Base map</span><select value={tileStyle} onChange={(event) => setTileStyle(event.target.value)}><option value="dark">Dark Matter</option><option value="street">OpenStreetMap</option></select></label>
      </div>
      {!overlayAvailable && <div className="map-notice">Raster overlays appear when the imagery backend is available.</div>}
    </div>
  )
}
