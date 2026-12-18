import { Activity, ChevronRight, Clock3, Crosshair, ScanLine } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

const fmt = (value) => Number.isFinite(Number(value)) ? Number(value).toFixed(3) : '—'
const signed = (value) => Number.isFinite(Number(value)) ? `${Number(value) > 0 ? '+' : ''}${Number(value).toFixed(3)}` : '—'

function IndexCard({ label, name, t1, t2, accent }) {
  const delta = t1 == null || t2 == null ? null : t2 - t1
  return (
    <article className="index-card">
      <span className="index-name mono">{name}</span>
      <span className="index-label">{label}</span>
      <strong className="mono" style={{ color: accent }}>{fmt(t2)}</strong>
      <div className="index-compare mono"><span>{fmt(t1)} <ChevronRight size={11} /> {fmt(t2)}</span><b className={delta < 0 ? 'delta negative' : 'delta'}>{signed(delta)}</b></div>
    </article>
  )
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return <div className="chart-tooltip mono"><span>{label} nm</span>{payload.map((entry) => <b key={entry.dataKey} style={{ color: entry.color }}>{entry.dataKey === 't1' ? 'T1' : 'T2'} {fmt(entry.value)}</b>)}</div>
}

export default function SpectralChart({ pixel, loading, selectedLocation }) {
  const data = pixel?.wavelengths_nm?.map((wavelength, index) => ({
    wavelength,
    t1: pixel.reflectance_t1?.[index],
    t2: pixel.reflectance_t2?.[index],
  })) || []
  const isValid = pixel && !pixel.is_confounder
  const score = pixel?.severity_score

  return (
    <aside className="inspector-panel" aria-label="Live spectral pixel inspector">
      <div className="inspector-topline">
        <div className="inspector-title"><span className="instrument-icon"><ScanLine size={16} /></span><div><span className="eyebrow">PIXEL SPECTRAL SLICE</span><h3>Radiometric Signature</h3></div></div>
        <span className="response-target mono"><Activity size={12} /> &lt;500 MS</span>
      </div>

      <div className="pixel-status-row">
        <div className={`status-badge ${pixel ? (isValid ? 'status-valid' : 'status-rejected') : ''}`}><i />{pixel ? (isValid ? 'VALID FARMLAND' : `REJECTED · ${pixel.status.toUpperCase()}`) : 'NO PIXEL SELECTED'}</div>
        {pixel && <span className="scl-badge mono">SCL CLASS {pixel.scl_class}</span>}
      </div>
      <div className="pixel-coordinate mono"><Crosshair size={13} /> {selectedLocation ? `${selectedLocation.lat.toFixed(4)}° N, ${selectedLocation.lon.toFixed(4)}° E` : '—'} <span className="latency-badge"><Clock3 size={12} /> {pixel ? `CALC ${Number(pixel.calc_ms ?? pixel.latency_ms).toFixed(2)} ms` : 'CALC — ms'}</span><span className="latency-badge stream-latency">{pixel?.stream_s === 0 ? 'CACHED' : `STREAM ${Number(pixel?.stream_s ?? 0).toFixed(2)} s`}</span></div>

      <div className="chart-heading"><div><span className="eyebrow">12-BAND REFLECTANCE</span><span className="chart-subtitle">Surface reflectance · 0.0–1.0</span></div><div className="chart-legend mono"><span><i className="line-key line-t1" /> T1 BASELINE</span><span><i className="line-key line-t2" /> T2 CURRENT</span></div></div>
      <div className="chart-wrap">
        {loading && <div className="chart-loading mono">FETCHING IN-MEMORY SPECTRAL SLICE…</div>}
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="3 5" vertical={false} />
            <ReferenceArea x1={705} x2={783} fill="#FF4D00" fillOpacity={0.08} strokeOpacity={0} />
            <ReferenceArea x1={1580} x2={1640} fill="#C29263" fillOpacity={0.10} strokeOpacity={0} />
            <XAxis dataKey="wavelength" type="number" scale="linear" domain={[400, 2200]} ticks={[443, 560, 665, 705, 783, 842, 945, 1610, 2190]} tick={{ fill: '#737373', fontSize: 9, fontFamily: 'JetBrains Mono' }} axisLine={{ stroke: '#2E2E2E' }} tickLine={false} allowDataOverflow />
            <YAxis type="number" domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tick={{ fill: '#737373', fontSize: 10, fontFamily: 'JetBrains Mono' }} axisLine={false} tickLine={false} />
            <Tooltip content={<ChartTooltip />} />
            <Line type="monotone" dataKey="t1" name="t1" stroke="#737373" strokeWidth={1.5} strokeDasharray="5 4" dot={{ r: 2.5, fill: '#0D0D0D', stroke: '#8A8A8A', strokeWidth: 1.2 }} activeDot={{ r: 4 }} connectNulls />
            <Line type="monotone" dataKey="t2" name="t2" stroke="#FF4D00" strokeWidth={2.2} dot={{ r: 2.8, fill: '#FF4D00', stroke: '#000000', strokeWidth: 1 }} activeDot={{ r: 4, fill: '#F5F5F5', stroke: '#FF4D00', strokeWidth: 2 }} connectNulls />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="chart-annotations mono"><span><i className="annotation-marker red-edge" /> RED-EDGE CHLOROPHYLL SLOPE <b>705–783 nm</b></span><span><i className="annotation-marker swir" /> SWIR WATER ABSORPTION <b>1610 nm</b></span></div>

      <div className="index-grid">
        <IndexCard name="NDVI" label="GREENNESS" t1={pixel?.indices?.ndvi_t1} t2={pixel?.indices?.ndvi_t2} accent="#F5F5F5" />
        <IndexCard name="NDRE" label="CHLOROPHYLL" t1={pixel?.indices?.ndre_t1} t2={pixel?.indices?.ndre_t2} accent="#FF8A52" />
        <IndexCard name="NDMI" label="CANOPY WATER" t1={pixel?.indices?.ndmi_t1} t2={pixel?.indices?.ndmi_t2} accent="#C29263" />
      </div>

      <div className={`severity-callout ${isValid ? 'severity-valid' : ''}`}>
        <div className="severity-score"><span className="eyebrow">COMPOSITE STRESS</span><strong className="mono">{score == null ? 'MASKED' : score.toFixed(2)}</strong></div>
        <p>{pixel?.diagnosis || 'Select a point on the raster to inspect its Red-Edge and SWIR response.'}</p>
      </div>
      <div className="inspector-foot mono"><span>T1 → T2 / MULTI-TEMPORAL RADIOMETRIC DIFFERENCE</span><span>12 BANDS <b>·</b> 443–2190 NM</span></div>
    </aside>
  )
}
