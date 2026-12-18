import { ArrowUpRight } from 'lucide-react'

export default function MetricCard({
  label,
  value,
  unit,
  sublabel,
  accent = 'default',
  onClick,
  actionLabel,
  mono = true,
}) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`metric-card accent-${accent} ${onClick ? 'is-interactive' : ''}`}
    >
      <div className="metric-card-head">
        <span className="metric-label mono">{label}</span>
        {onClick && <ArrowUpRight size={13} className="metric-arrow" />}
      </div>
      <div className={`metric-value ${mono ? 'mono' : ''}`}>
        <span>{value}</span>
        {unit && <small>{unit}</small>}
      </div>
      <div className="metric-foot">
        <span className="metric-sublabel">{sublabel}</span>
        {actionLabel && <span className="metric-action mono">{actionLabel}</span>}
      </div>
    </Tag>
  )
}
