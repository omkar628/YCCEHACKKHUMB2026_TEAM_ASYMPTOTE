import { ArrowRight, CheckCircle2, Database, Download, FileText, Radio } from 'lucide-react'
import { SPECTRAL_BANDS } from '../../constants/spectral.js'
import { API_BASE_URL } from '../../services/api.js'
import {
  buildMarkdownReport,
  buildPlainTextReport,
  computePixelSpacingMeters,
  downloadTextFile,
  fmtInt,
  fmtNum,
} from '../../utils/format.js'
import UnavailableState from '../common/UnavailableState.jsx'

export default function ObservatoryView({
  metadata,
  brief,
  pixel,
  pinnedPixels,
  apiOnline,
  lastQueryLatencyMs,
  lastMetaLatencyMs,
}) {
  const bounds = metadata?.bounds
  const spacing = computePixelSpacingMeters(bounds, metadata?.shape)
  const formulas = metadata?.physics_metrics?.formulas

  function handleExportMarkdown() {
    const md = buildMarkdownReport({ metadata, brief, pixel, pinnedPixels, lastQueryLatencyMs })
    const name = `orbital-report-${metadata?.region_id || 'region'}-${metadata?.t2 || 't2'}.md`
    downloadTextFile(name, md, 'text/markdown;charset=utf-8')
  }

  function handleExportText() {
    const txt = buildPlainTextReport({ metadata, brief, pixel, pinnedPixels, lastQueryLatencyMs })
    const name = `orbital-report-${metadata?.region_id || 'region'}-${metadata?.t2 || 't2'}.txt`
    downloadTextFile(name, txt, 'text/plain;charset=utf-8')
  }

  const pipelineSteps = [
    {
      step: '01 · INGEST',
      title: 'Sentinel-2 L2A Cube',
      desc: '12-band surface reflectance (443–2190 nm) + SCL stored as compressed NetCDF T1/T2 cubes.',
      status: metadata ? 'READY' : 'WAITING',
      ok: Boolean(metadata),
    },
    {
      step: '02 · CONFOUNDER GATE',
      title: 'Phase-2 Masking',
      desc: 'Multi-temporal SCL-4 vegetation check with cloud, shadow, water, rooftop & static suppression.',
      status: metadata?.confounder_stats ? 'ACTIVE' : 'WAITING',
      ok: Boolean(metadata?.confounder_stats),
    },
    {
      step: '03 · PHYSICS',
      title: 'Stress & Index Engine',
      desc: 'Deterministic NDVI, NDRE, NDMI computation and weighted Red-Edge/SWIR composite stress score.',
      status: metadata?.physics_metrics ? 'ACTIVE' : 'WAITING',
      ok: Boolean(metadata?.physics_metrics),
    },
    {
      step: '04 · API SERVING',
      title: 'FastAPI Read Service',
      desc: `${API_BASE_URL} · serving /metadata, /brief, /pixel, /layers, and /scan.`,
      status: apiOnline ? 'LIVE' : 'OFFLINE',
      ok: apiOnline,
    },
  ]

  return (
    <>
      <section className="panel">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-eyebrow">Exportable Analytical Report</span>
            <h2 className="panel-title">Data Observatory & Report Export</h2>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={handleExportMarkdown} disabled={!metadata && !brief}>
              <Download size={13} /> Download Markdown (.md)
            </button>
            <button type="button" className="btn" onClick={handleExportText} disabled={!metadata && !brief}>
              <FileText size={13} /> Download Plain Text (.txt)
            </button>
          </div>
        </div>
        <div className="panel-body">
          <p style={{ margin: 0, fontSize: 12, color: '#94A3B8', lineHeight: 1.55 }}>
            Exports are compiled directly in your browser using live backend responses: active region KPIs, confounder evaluation metrics, hotspot rankings, the active pixel&apos;s 12-band reflectance table, and any pinned comparison pixels ({pinnedPixels.length}/3).
          </p>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-eyebrow">System Architecture Status</span>
            <h3 className="panel-title">Sentinel-2 Processing & Serving Pipeline</h3>
          </div>
          <span className={`badge mono ${apiOnline ? 'badge-healthy' : 'badge-severe'}`}>
            <Radio size={10} /> {apiOnline ? 'API CONNECTED' : 'API OFFLINE'}
          </span>
        </div>
        <div className="panel-body">
          <div className="pipeline-flow">
            {pipelineSteps.map((node, i) => (
              <div className={`pipeline-step ${node.ok ? 'is-active' : ''}`} key={node.step}>
                <div className="pipeline-step-head mono">
                  <span>{node.step}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: node.ok ? '#10B981' : '#64748B' }}>
                    {node.ok && <CheckCircle2 size={11} />}
                    {node.status}
                  </span>
                </div>
                <strong>{node.title}</strong>
                <p>{node.desc}</p>
                {i < pipelineSteps.length - 1 && (
                  <ArrowRight
                    size={13}
                    className="text-muted hide-sm"
                    style={{ position: 'absolute', right: -10, top: '50%', transform: 'translateY(-50%)', background: '#070B14', borderRadius: '50%', zIndex: 2 }}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="grid-2">
        <article className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">Verified Backend Metadata</span>
              <h3 className="panel-title">Active Patch Provenance</h3>
            </div>
            <Database size={14} className="text-cyan" />
          </div>
          <div className="panel-body">
            {metadata ? (
              <div className="kv-grid">
                <div className="kv-item">
                  <span>Region ID</span>
                  <strong className="mono">{metadata.region_id}</strong>
                </div>
                <div className="kv-item">
                  <span>Region Name</span>
                  <strong>{metadata.region_name}</strong>
                </div>
                <div className="kv-item">
                  <span>T1 Date</span>
                  <strong className="mono text-cyan">{metadata.t1}</strong>
                </div>
                <div className="kv-item">
                  <span>T2 Date</span>
                  <strong className="mono text-emerald">{metadata.t2}</strong>
                </div>
                <div className="kv-item">
                  <span>Raster Dimensions</span>
                  <strong className="mono">{metadata.shape?.[0]} × {metadata.shape?.[1]} px ({fmtInt(metadata.shape?.[0] * metadata.shape?.[1])} cells)</strong>
                </div>
                <div className="kv-item">
                  <span>Derived Grid Spacing</span>
                  <strong className="mono">
                    {spacing ? `${fmtNum(spacing.latM, 1)} m × ${fmtNum(spacing.lonM, 1)} m` : '—'}
                  </strong>
                </div>
                <div className="kv-item" style={{ gridColumn: '1 / -1' }}>
                  <span>Bounding Box (EPSG:4326)</span>
                  <strong className="mono">
                    {bounds
                      ? `South ${bounds[0][0].toFixed(5)}°, West ${bounds[0][1].toFixed(5)}° → North ${bounds[1][0].toFixed(5)}°, East ${bounds[1][1].toFixed(5)}°`
                      : '—'}
                  </strong>
                </div>
                <div className="kv-item">
                  <span>Served Overlay Layers</span>
                  <strong className="mono">{(metadata.layers || []).join(', ') || '—'}</strong>
                </div>
                <div className="kv-item">
                  <span>API Round-Trip Latency</span>
                  <strong className="mono">
                    Meta {lastMetaLatencyMs != null ? `${lastMetaLatencyMs.toFixed(1)} ms` : '—'} · Pixel {lastQueryLatencyMs != null ? `${lastQueryLatencyMs.toFixed(1)} ms` : '—'}
                  </strong>
                </div>
              </div>
            ) : (
              <UnavailableState title="Metadata unavailable from backend" />
            )}

            <UnavailableState
              compact
              title="STAC Item IDs, UTC timestamps & scene cloud cover % unavailable"
              description="Current FastAPI /metadata and /brief endpoints do not expose STAC item IDs, exact acquisition UTC timestamps, or scene-level cloud cover percentages."
            />
          </div>
        </article>

        <article className="panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <span className="panel-eyebrow">Physics Definitions</span>
              <h3 className="panel-title">Spectral Index Formulas</h3>
            </div>
          </div>
          <div className="panel-body">
            {formulas ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {Object.entries(formulas).map(([name, expr]) => (
                  <div className="formula-box" key={name}>
                    <span className="text-muted" style={{ display: 'block', fontSize: 9.5, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 2 }}>
                      {name.replace(/_/g, ' ')}
                    </span>
                    {expr}
                  </div>
                ))}
              </div>
            ) : (
              <UnavailableState
                compact
                title="Formulas field not returned for this region"
                description="Dynamic streamed patches omit the formulas dictionary in physics_metrics.json; formulas remain constant across the pipeline."
              />
            )}

            <div className="kv-grid" style={{ gridTemplateColumns: '1fr' }}>
              <div className="kv-item">
                <span>Live Backend Endpoints (Read-Only)</span>
                <strong className="mono" style={{ fontSize: 10.5, color: '#94A3B8', fontWeight: 400 }}>
                  GET /metadata · GET /brief · GET /pixel · GET /layers/{'{layer_name}'} · POST /scan
                </strong>
              </div>
            </div>
          </div>
        </article>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div className="panel-title-group">
            <span className="panel-eyebrow">ESA Sensor Reference</span>
            <h3 className="panel-title">Sentinel-2 L2A 12-Band Specification</h3>
          </div>
          <span className="badge badge-neutral mono">443 – 2190 nm</span>
        </div>
        <div className="panel-body tight">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Band</th>
                  <th>Name</th>
                  <th>Region</th>
                  <th>Center (nm)</th>
                  <th>FWHM (nm)</th>
                  <th>Native Res.</th>
                  <th>Primary Remote-Sensing Role</th>
                </tr>
              </thead>
              <tbody>
                {SPECTRAL_BANDS.map((band) => (
                  <tr key={band.code}>
                    <td className="mono text-cyan" style={{ fontWeight: 600 }}>{band.code}</td>
                    <td style={{ color: '#F1F5F9' }}>{band.name}</td>
                    <td>{band.region}</td>
                    <td className="mono">{band.wavelength}</td>
                    <td className="mono">{band.bandwidthNm}</td>
                    <td className="mono">{band.resolutionM} m</td>
                    <td style={{ whiteSpace: 'normal', minWidth: 220 }}>{band.role}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </>
  )
}
