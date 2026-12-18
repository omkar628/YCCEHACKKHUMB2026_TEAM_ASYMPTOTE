import { useCallback, useEffect, useState } from 'react'
import { API_BASE, getBrief, getPixel } from './api.js'
import MapView from './components/MapView.jsx'
import SpectralChart from './components/SpectralChart.jsx'
import DistrictBrief from './components/DistrictBrief.jsx'

const initialPixel = { status: 'Select a map location', indices: {}, _source: 'demo' }

export default function Dashboard({ onHome }) {
  const [pixel, setPixel] = useState(initialPixel)
  const [brief, setBrief] = useState(null)
  const [backend, setBackend] = useState('checking')
  const [busy, setBusy] = useState(false)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    let active = true
    fetch(`${API_BASE}/metadata`, { signal: AbortSignal.timeout(1800) })
      .then((response) => { if (!response.ok) throw new Error(); return response.json() })
      .then(() => active && setBackend('online'))
      .catch(() => active && setBackend('demo'))
    getBrief().then((data) => active && setBrief(data))
    return () => { active = false }
  }, [])

  const handlePick = useCallback(async (lat, lon, outsideBounds = false) => {
    if (outsideBounds) {
      setPixel({ status: 'Outside analysis bounds', lat, lon, diagnosis: 'This location is outside the current Sentinel-2 analysis area.', _source: 'demo' })
      return
    }
    setBusy(true)
    const data = await getPixel(lat, lon)
    setPixel(data)
    setBackend(data._source === 'backend' ? 'online' : 'demo')
    setBusy(false)
  }, [])

  return (
    <main className="dashboard-shell">
      <header className="topbar">
        <button className="back-button" onClick={onHome}><span aria-hidden="true">←</span> Home</button>
        <div className="brand-lockup"><span className="brand-mark">O</span><div><strong>Orbital Planet Health Monitor</strong><small>Nagpur &amp; Vidarbha · Mission A</small></div></div>
        <div className={`backend-status ${backend}`}><i />{backend === 'checking' ? 'Connecting' : backend === 'online' ? 'Backend online' : 'Demo mode'}</div>
      </header>

      <section className="workspace">
        <div className="map-panel panel">
          <div className="panel-heading"><div><span className="section-kicker">GEOSPATIAL VIEW</span><h2>Field overview</h2></div><span className="live-tag"><i /> SENTINEL-2</span></div>
          <div className="map-wrap"><MapView onPick={handlePick} busy={busy} /></div>
          <div className="map-footer"><span>Click the map to inspect a pixel</span><span>WGS 84 · Nagpur, IN</span></div>
        </div>
        <div className="right-column panel"><SpectralChart pixel={pixel} busy={busy} /></div>
      </section>
      <DistrictBrief brief={brief} expanded={expanded} onToggle={() => setExpanded((value) => !value)} />
      <footer className="dashboard-footer"><span>EARLY SIGNALS FOR RESILIENT AGRICULTURE</span><span>Sentinel-2 L2A · 12 spectral bands</span></footer>
    </main>
  )
}
