import { CartesianGrid, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { WAVELENGTHS } from '../api.js'

function format(value) { return Number.isFinite(Number(value)) ? Number(value).toFixed(2) : '—' }

export default function SpectralChart({ pixel, busy }) {
  const wavelengths = pixel.wavelengths_nm || WAVELENGTHS
  const t1 = pixel.reflectance_t1 || []
  const t2 = pixel.reflectance_t2 || []
  const chartData = wavelengths.map((nm, index) => ({ nm, t1: t1[index], t2: t2[index] }))
  const indices = pixel.indices || {}
  const rejected = Boolean(pixel.is_confounder) || String(pixel.status || '').toLowerCase().includes('reject')
  const latency = pixel.latency_ms ?? pixel._roundTripMs
  const values = [
    { name: 'NDVI', t1: indices.ndvi_t1, t2: indices.ndvi_t2 },
    { name: 'NDRE', t1: indices.ndre_t1, t2: indices.ndre_t2 },
    { name: 'NDMI', t1: indices.ndmi_t1, t2: indices.ndmi_t2 },
  ]
  return (
    <div className="spectral-content">
      <div className="panel-heading spectral-heading"><div><span className="section-kicker">PIXEL INSPECTOR</span><h2>Spectral microscope</h2></div><span className="chart-icon">⌁</span></div>
      <div className="pixel-status-row"><span className={`status-badge ${rejected ? 'rejected' : pixel.status === 'Select a map location' || pixel.status === 'Outside analysis bounds' ? 'idle' : 'valid'}`}><i />{pixel.status || 'Awaiting pixel'}</span><span className="latency-badge">{pixel._source === 'demo' ? 'DEMO' : latency == null ? '— ms' : `${Number(latency).toFixed(0)} ms`}</span></div>
      <div className="coordinates-row"><span>COORDINATES</span><strong>{Number.isFinite(pixel.lat) ? `${pixel.lat.toFixed(5)}°, ${pixel.lon.toFixed(5)}°` : 'Click anywhere on the map'}</strong>{busy && <span className="spinner" aria-label="Loading pixel" />}</div>
      <div className="chart-title-row"><span>Surface reflectance</span><span>Reflectance <b>0–1</b></span></div>
      <div className="chart-wrap">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 19, right: 7, bottom: 2, left: -18 }}>
            <CartesianGrid stroke="#273246" strokeDasharray="3 5" vertical={false} />
            <ReferenceArea x1={705} x2={783} fill="#18b88a" fillOpacity={0.09} label={{ value: 'RED EDGE', position: 'insideTop', fill: '#69d5b1', fontSize: 8 }} />
            <ReferenceArea x1={1565} x2={1655} fill="#f3a84b" fillOpacity={0.09} label={{ value: 'SWIR', position: 'insideTop', fill: '#e5b773', fontSize: 8 }} />
            <XAxis dataKey="nm" type="number" domain={[400, 2200]} ticks={[443, 665, 783, 842, 1610, 2190]} tick={{ fill: '#78869c', fontSize: 9 }} axisLine={{ stroke: '#344055' }} tickLine={false} />
            <YAxis domain={[0, 0.65]} ticks={[0, 0.2, 0.4, 0.6]} tick={{ fill: '#78869c', fontSize: 9 }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={{ background: '#101826', border: '1px solid #29364b', borderRadius: 8, fontSize: 11 }} labelFormatter={(label) => `${label} nm`} formatter={(value, name) => [format(value), name === 't1' ? 'T1 baseline' : 'T2 current']} />
            <Line type="monotone" dataKey="t1" name="T1 baseline" stroke="#69aebc" strokeWidth={1.6} strokeDasharray="5 4" dot={{ r: 2, fill: '#69aebc' }} connectNulls />
            <Line type="monotone" dataKey="t2" name="T2 current" stroke={rejected ? '#e19a88' : '#49d7a3'} strokeWidth={2.2} dot={{ r: 2.5, fill: rejected ? '#e19a88' : '#49d7a3', strokeWidth: 0 }} connectNulls />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="chart-legend"><span><i className="legend-t1" /> T1 baseline</span><span><i className="legend-t2" /> T2 current</span></div>
      <div className="index-section"><div className="index-head"><span>VEGETATION INDICES</span><span>T2 · Δ VS T1</span></div><div className="index-grid">{values.map((item) => { const delta = Number(item.t2) - Number(item.t1); return <article className="index-card" key={item.name}><span>{item.name}</span><strong>{format(item.t2)}</strong><small className={delta < 0 ? 'delta-down' : 'delta-up'}>{Number.isFinite(delta) ? `${delta > 0 ? '+' : ''}${delta.toFixed(2)}` : '—'} <em>Δ</em></small></article> })}</div></div>
      <div className="diagnosis-note"><span>ASSESSMENT</span><p>{pixel.diagnosis || (pixel._source === 'demo' ? 'Demo data · select a map pixel to inspect the spectrum.' : 'Pixel returned without a diagnosis.')}</p><small>{pixel._source === 'demo' ? 'DEMO FALLBACK · NOT SATELLITE OBSERVATION' : 'LIVE BACKEND RESPONSE'}</small></div>
    </div>
  )
}
