import { AlertCircle, Info } from 'lucide-react'

export default function UnavailableState({
  title = 'Data unavailable from current backend API',
  description,
  compact = false,
  tone = 'neutral',
}) {
  const Icon = tone === 'warning' ? AlertCircle : Info
  return (
    <div className={`unavailable-state ${compact ? 'is-compact' : ''} tone-${tone}`} role="status">
      <Icon size={compact ? 14 : 16} className="unavailable-icon" />
      <div className="unavailable-copy">
        <strong>{title}</strong>
        {description && <p>{description}</p>}
      </div>
    </div>
  )
}
