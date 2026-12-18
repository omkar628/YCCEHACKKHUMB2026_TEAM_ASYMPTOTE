import { useEffect } from 'react'
import { ImageOverlay, MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { divIcon } from 'leaflet'
import { Layers3, MapPinned } from 'lucide-react'
import { API_BASE_URL } from '../hooks/useMicroscopeData.js'
import { OVERLAY_LAYERS } from '../data/consoleCopy.js'

const crosshairIcon = divIcon({
  className: 'crosshair-marker-shell',
  html: '<span class="crosshair-marker"><i></i><b></b></span>',
  iconSize: [34, 34],
  iconAnchor: [17, 17],
})

function MapInteraction({ onSelect, selectedLocation }) {
  const map = useMap()
  useMapEvents({ click(event) { onSelect({ lat: event.latlng.lat, lon: event.latlng.lng }) } })

  useEffect(() => {
    if (selectedLocation) map.panTo([selectedLocation.lat, selectedLocation.lon], { animate: false })
  }, [map, selectedLocation?.lat, selectedLocation?.lon])

  return null
}

export default function MapView({ bounds, selectedLocation, onSelect, activeLayer, onLayerChange, opacity, onOpacityChange }) {
  const layer = OVERLAY_LAYERS.find((entry) => entry.file === activeLayer) || OVERLAY_LAYERS[1]

  return (
    <section className="map-panel" aria-label="Sentinel-2 map and raster layers">
      <div className="map-toolbar">
        <div className="layer-segmented" role="group" aria-label="Raster layer">
          {OVERLAY_LAYERS.map((entry) => (
            <button key={entry.file} className={activeLayer === entry.file ? 'layer-button active' : 'layer-button'} onClick={() => onLayerChange(entry.file)} aria-pressed={activeLayer === entry.file} title={entry.label}>
              {entry.short}
            </button>
          ))}
        </div>
        <label className="opacity-control mono"><span>OPACITY</span><input type="range" min="0" max="100" value={opacity} onChange={(event) => onOpacityChange(Number(event.target.value))} aria-label="Overlay opacity" /><b>{opacity}%</b></label>
      </div>

      <div className="map-keyline"><span><Layers3 size={13} /> {layer.label}</span><span>CLICK TO SLICE SPECTRUM</span></div>
      <div className="map-canvas">
        {bounds ? (
          <MapContainer
            center={[(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2]}
            bounds={bounds}
            maxBounds={bounds}
            maxBoundsViscosity={1}
            zoom={11}
            minZoom={10}
            maxZoom={17}
            scrollWheelZoom
            zoomControl
            className="leaflet-map"
          >
            <TileLayer
              attribution='&copy; <a href="https://carto.com/attributions">CARTO</a> &copy; OpenStreetMap contributors'
              url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
              subdomains="abcd"
              maxZoom={20}
            />
            <ImageOverlay url={`${API_BASE_URL}/layers/${layer.file}`} bounds={bounds} opacity={opacity / 100} />
            <MapInteraction onSelect={onSelect} selectedLocation={selectedLocation} />
            {selectedLocation && <Marker position={[selectedLocation.lat, selectedLocation.lon]} icon={crosshairIcon} interactive={false} />}
          </MapContainer>
        ) : (
          <div className="map-unavailable"><MapPinned size={24} /><span>WAITING FOR GEOGRAPHIC EXTENT</span></div>
        )}
        <div className="map-stamp mono"><span>●</span> 20M GRID / WGS84</div>
        <div className="map-north mono">N <i>↑</i></div>
      </div>

      <div className="map-legend mono">
        <div className="stress-scale"><span className="legend-title">STRESS SCORE</span><div className="stress-gradient" /><div className="stress-labels"><span>0.00 HEALTHY</span><span>0.50 EARLY STRESS</span><span>1.00 SEVERE</span></div></div>
        <div className="mask-legend"><span><i className="legend-swatch magenta" /> CLOUD / SHADOW / ROOF</span><span><i className="legend-swatch gray" /> BARE SOIL / WATER</span></div>
      </div>
    </section>
  )
}
