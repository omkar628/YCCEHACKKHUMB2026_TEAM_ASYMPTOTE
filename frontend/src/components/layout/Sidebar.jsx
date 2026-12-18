import {
  Activity,
  BarChart3,
  Columns2,
  Database,
  GitCompare,
  LayoutDashboard,
  Map,
  Microscope,
  Satellite,
  ShieldCheck,
  X,
} from 'lucide-react'

export const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, section: 'Workspace', hint: 'Region telemetry & summary' },
  { id: 'map', label: 'Orbital Map', icon: Map, section: 'Workspace', hint: 'Interactive Sentinel-2 layers' },
  { id: 'spectral', label: 'Spectral Lab', icon: Activity, section: 'Analysis', hint: '12-band reflectance curves' },
  { id: 'detective', label: 'Change Detective', icon: Microscope, section: 'Analysis', hint: 'Forensic T1 → T2 deltas' },
  { id: 'compare', label: 'Multi-Pixel Compare', icon: GitCompare, section: 'Analysis', hint: 'Pin up to 3 pixels (A/B/C)' },
  { id: 'swipe', label: 'Before / After Swipe', icon: Columns2, section: 'Comparison', hint: 'Split-screen layer comparator' },
  { id: 'qc', label: 'Quality Control', icon: ShieldCheck, section: 'Validation', hint: 'Confounder masks & baseline' },
  { id: 'observatory', label: 'Data Observatory', icon: Database, section: 'Validation', hint: 'Metadata & report export' },
]

export default function Sidebar({
  activeView,
  onSelectView,
  apiOnline,
  metadata,
  pinnedCount,
  mobileOpen,
  onCloseMobile,
}) {
  const sections = ['Workspace', 'Analysis', 'Comparison', 'Validation']

  return (
    <>
      {mobileOpen && <div className="sidebar-backdrop" onClick={onCloseMobile} aria-hidden="true" />}
      <aside className={`sidebar ${mobileOpen ? 'is-open' : ''}`} aria-label="Primary workspace navigation">
        <div className="sidebar-brand">
          <div className="brand-mark">
            <Satellite size={17} strokeWidth={1.75} />
          </div>
          <div className="brand-copy">
            <strong>ORBITAL MONITOR</strong>
            <span className="mono">SDG-01 · SENTINEL-2 L2A</span>
          </div>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
          >
            <X size={16} />
          </button>
        </div>

        <nav className="sidebar-nav">
          {sections.map((section) => {
            const items = NAV_ITEMS.filter((item) => item.section === section)
            return (
              <div className="nav-group" key={section}>
                <span className="nav-group-label mono">{section}</span>
                {items.map((item) => {
                  const Icon = item.icon
                  const isActive = activeView === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectView(item.id)
                        onCloseMobile?.()
                      }}
                      className={`nav-item ${isActive ? 'is-active' : ''}`}
                      aria-current={isActive ? 'page' : undefined}
                      title={item.hint}
                    >
                      <Icon size={15} strokeWidth={isActive ? 2 : 1.75} />
                      <span className="nav-item-label">{item.label}</span>
                      {item.id === 'compare' && pinnedCount > 0 && (
                        <span className="nav-badge mono">{pinnedCount}/3</span>
                      )}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-region-box">
            <div className="sidebar-region-head mono">
              <span>ACTIVE PATCH</span>
              <span className={`api-dot ${apiOnline ? 'online' : 'offline'}`} title={apiOnline ? 'API Online' : 'API Offline'} />
            </div>
            <strong className="sidebar-region-name">
              {metadata?.region_name || 'Awaiting backend…'}
            </strong>
            <span className="sidebar-region-dates mono">
              {metadata ? `${metadata.t1} → ${metadata.t2}` : '— → —'}
            </span>
          </div>
          <div className="sidebar-telemetry mono">
            <span><BarChart3 size={11} /> 12 BANDS · 443–2190 nm</span>
          </div>
        </div>
      </aside>
    </>
  )
}
