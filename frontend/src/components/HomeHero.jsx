import { ArrowDown, ArrowUpRight, Radio, Satellite } from 'lucide-react'
import heroImage from '../assets/hero-bg.webp'

function formatMetric(value, digits = 1) {
  return Number.isFinite(Number(value)) ? Number(value).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—'
}

export default function HomeHero({ metadata, brief, apiOnline, onLaunch }) {
  const metrics = metadata?.physics_metrics
  const confounderCount = metrics?.naive_baseline?.naive_confounder_false_positives
  const rejectionRate = metrics?.naive_baseline?.confounder_rejection_rate_percent
  const pixelCount = metrics?.valid_farmland_pixel_count
  const leadPercent = metrics?.early_rgb_lead_time_advantage?.percentage_of_stressed_farmland
  const heroStyle = { '--hero-image': `url("${heroImage}")` }

  return (
    <>
      <header className="hero" style={heroStyle}>
        <div className="hero-scrim" />
        <nav className="hero-nav">
          <a className="wordmark" href="#top" aria-label="Orbital SDG-01 home"><span className="wordmark-mark"><Satellite size={16} strokeWidth={1.5} /></span><span>ORBITAL <i>//</i> SDG-01</span></a>
          <div className="nav-center mono"><span className="nav-live-dot" /> SENTINEL-2 L2A <b>·</b> 10–20M MULTISPECTRAL</div>
          <div className="nav-right">
            <span className={`backend-pulse mono ${apiOnline ? 'is-online' : ''}`}><i /> {apiOnline ? 'BACKEND LIVE' : 'LINK STANDBY'}</span>
            <button className="launch-button" onClick={onLaunch}>LAUNCH MICROSCOPE <ArrowDown size={14} /></button>
          </div>
        </nav>

        <div className="hero-copy" id="top">
          <p className="hero-kicker mono"><span /> ESA SENTINEL-2 L2A <b>·</b> NAGPUR AGRICULTURAL BELT</p>
          <h1>Sub-Visible Crop Stress,<br /><em>Resolved from Orbit.</em></h1>
          <p className="hero-subhead">Red-Edge chlorophyll inflection and SWIR canopy-water absorption expose physiological dehydration before visible RGB yellowing across the Nagpur Agricultural Belt <span>(20.95°N–21.25°N, 78.85°E–79.15°E)</span>.</p>
          <button className="hero-cta" onClick={onLaunch}>OPEN SPECTRAL MICROSCOPE <ArrowDown size={15} /></button>
        </div>

        <div className="hero-foot mono"><span>20.95°N / 78.85°E</span><span className="hero-foot-center"><span className="signal-bar" /> RADIOMETRIC FIELD // NAGPUR, MAHARASHTRA</span><span>21.25°N / 79.15°E</span></div>
      </header>

      <section className="telemetry-strip page-shell" aria-label="Live mission telemetry">
        <article className="telemetry-cell">
          <span className="telemetry-label mono">01 // ACTIVE FARMLAND</span>
          <strong>{brief ? `${formatMetric(brief.total_farmland_area_ha)} ha` : '— ha'}</strong>
          <small>{formatMetric(pixelCount, 0)} validated SCL-4 pixels</small>
        </article>
        <article className="telemetry-cell">
          <span className="telemetry-label mono">02 // STEALTH STRESS LEAD-TIME</span>
          <strong>{leadPercent == null ? '—' : `${formatMetric(leadPercent)}%`}</strong>
          <small>Stressed crops still green · NDVI &gt; 0.45</small>
        </article>
        <article className="telemetry-cell">
          <span className="telemetry-label mono">03 // CONFOUNDERS SUPPRESSED</span>
          <strong>{confounderCount == null ? '— px' : `${formatMetric(confounderCount, 0)} px`}</strong>
          <small>{rejectionRate == null ? '—' : `${formatMetric(rejectionRate)}%`} naive B08 &lt; 0.25 false alarms rejected</small>
        </article>
        <article className="telemetry-cell">
          <span className="telemetry-label mono">04 // ACQUISITION WINDOW</span>
          <strong className="telemetry-date">{metadata ? `${metadata.t1} → ${metadata.t2}` : '— → —'}</strong>
          <small>12 bands · 443–2190 nm <span className="telemetry-arrow"><ArrowUpRight size={12} /></span></small>
        </article>
      </section>
    </>
  )
}
