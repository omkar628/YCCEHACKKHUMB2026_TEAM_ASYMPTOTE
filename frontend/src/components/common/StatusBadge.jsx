import { SCL_CLASSES } from '../../constants/spectral.js'
import { getStressTone } from '../../utils/format.js'

export function PixelQualityBadge({ pixel }) {
  if (!pixel) {
    return <span className="badge badge-neutral mono">NO PIXEL</span>
  }
  if (pixel.scl_class === 0) {
    return <span className="badge badge-neutral mono">OUTSIDE SWATH</span>
  }
  if (pixel.is_confounder) {
    return <span className="badge badge-rejected mono">REJECTED · {pixel.status.toUpperCase()}</span>
  }
  const tone = getStressTone(pixel.severity_score, false)
  const cls =
    tone.className === 'tone-severe'
      ? 'badge-severe'
      : tone.className === 'tone-moderate'
        ? 'badge-moderate'
        : 'badge-healthy'
  return <span className={`badge ${cls} mono`}>VALID · {tone.label.toUpperCase()}</span>
}

export function SclBadge({ sclClass }) {
  if (sclClass == null) return null
  const info = SCL_CLASSES[sclClass] || { label: 'Unknown', color: '#64748B' }
  return (
    <span className="badge badge-scl mono" title={`ESA Sentinel-2 Scene Classification Layer: ${info.label}`}>
      <i style={{ background: info.color }} />
      SCL {sclClass} · {info.label}
    </span>
  )
}
