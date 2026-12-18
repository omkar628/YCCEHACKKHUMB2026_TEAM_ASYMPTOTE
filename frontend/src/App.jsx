import { lazy, Suspense, useState } from 'react'
import { Activity, ArrowDown, Crosshair, Radio, Satellite } from 'lucide-react'
import HomeHero from './components/HomeHero.jsx'
import DistrictBrief from './components/DistrictBrief.jsx'
import Footer from './components/Footer.jsx'
import { OVERLAY_LAYERS } from './data/consoleCopy.js'
import { useMicroscopeData } from './hooks/useMicroscopeData.js'

const MapView = lazy(() => import('./components/MapView.jsx'))
const SpectralChart = lazy(() => import('./components/SpectralChart.jsx'))

export default function App() {
  const { metadata, brief, pixel, selectedLocation, apiOnline, loading, error, inspectPixel, scanning, regionId } = useMicroscopeData()
  const [activeLayer, setActiveLayer] = useState('stress_t2.png')
  const [opacity, setOpacity] = useState(84)
  const activeLayerInfo = OVERLAY_LAYERS.find((layer) => layer.file === activeLayer)

  const jumpToWorkspace = () => document.getElementById('microscope-workspace')?.scrollIntoView({ behavior: 'smooth' })

  return (
    <main>
      <HomeHero metadata={metadata} brief={brief} apiOnline={apiOnline} onLaunch={jumpToWorkspace} />

      <section className="workspace-section page-shell" id="microscope-workspace">
        <div className="section-heading">
          <div>
            <p className="eyebrow"><span className="eyebrow-line" /> LIVE ORBITAL ANALYSIS / 01</p>
            <h2>2D Spectral Microscope</h2>
          </div>
          <div className="workspace-coordinates mono">
            <span><Crosshair size={13} /> {selectedLocation ? `${selectedLocation.lat.toFixed(4)}° N / ${selectedLocation.lon.toFixed(4)}° E` : 'AWAITING PIXEL'}</span>
            <span className={apiOnline ? 'connection-state online' : 'connection-state'}><i /> {apiOnline ? 'API LINK ACTIVE' : 'API LINK OFFLINE'}</span>
          </div>
        </div>

        {error && <div className="api-alert" role="status"><Radio size={15} /> {error} <span>Start the FastAPI service at localhost:8000 to connect.</span></div>}
        {scanning && <div className="stream-banner mono"><Radio size={15} /> STREAMING SENTINEL-2 PATCH FOR {selectedLocation?.lat.toFixed(4)}°N, {selectedLocation?.lon.toFixed(4)}°E...</div>}
        {loading && <div className="loading-line mono"><Activity size={15} /> Initializing in-memory spectral cache…</div>}

        <div className="workspace-frame">
          <div className="workspace-topbar">
            <div className="workspace-region"><Satellite size={16} /><span>{metadata?.region_name?.toUpperCase() || 'NAGPUR, MH'}</span><b>·</b><span>{metadata?.t1 || 'T1'} <em>→</em> {metadata?.t2 || 'T2'}</span></div>
            <div className="active-layer-name"><span className="orange-dot" /> {activeLayerInfo?.label || 'CROP STRESS HEATMAP'}</div>
            <div className="frame-coordinate mono">EPSG:4326 <span>·</span> {metadata?.shape?.[0] || '—'} × {metadata?.shape?.[1] || '—'}</div>
          </div>

          <Suspense fallback={<div className="workspace-loading mono"><Activity size={15} /> Loading map and spectral chart modules…</div>}>
            <div className="workspace-grid">
              <MapView
                bounds={metadata?.bounds}
                selectedLocation={selectedLocation}
                onSelect={inspectPixel}
                activeLayer={activeLayer}
                onLayerChange={setActiveLayer}
                opacity={opacity}
                onOpacityChange={setOpacity}
                regionId={regionId}
                t2Date={metadata?.t2}
                scanning={scanning}
              />
              <SpectralChart pixel={pixel} loading={loading} selectedLocation={selectedLocation} />
            </div>
          </Suspense>
        </div>

        <div className="workspace-caption mono">
          <span><span className="caption-index">FIG. 01</span> Multi-temporal radiometric differencing · T1 baseline / T2 comparison</span>
          <span>SUB-50 MS SPECTRAL SLICING</span>
        </div>

        <DistrictBrief brief={brief} onSelectHotspot={inspectPixel} />

        <div className="validation-strip" id="validation">
          <div><span className="eyebrow">PHYSICS VALIDATION</span><strong>Deterministic radiometry</strong></div>
          <p>Red-Edge chlorophyll inflection <b>705–783 nm</b>, SWIR canopy-water absorption at <b>1610 nm</b>, and SCL confounder suppression. No model training; every score resolves from the cached Sentinel-2 L2A reflectance cube.</p>
          <a href={`${import.meta.env.VITE_API_URL || 'http://localhost:8000'}/metadata`} target="_blank" rel="noreferrer">API METADATA <ArrowDown size={13} className="arrow-diagonal" /></a>
        </div>
      </section>

      <Footer />
    </main>
  )
}
