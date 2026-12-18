import { Clock3, Crosshair, Menu, Pin, Radio, RefreshCw } from 'lucide-react'
import { NAV_ITEMS } from './Sidebar.jsx'
import { fmtCoord } from '../../utils/format.js'

export default function TopHeader({
  activeView,
  metadata,
  selectedLocation,
  pixel,
  lastQueryLatencyMs,
  apiOnline,
  scanning,
  pinnedCount,
  onPinCurrent,
  onRefresh,
  onOpenMobileMenu,
  regionId,
  knownRegions,
  onSwitchRegion,
}) {
  const currentNav = NAV_ITEMS.find((item) => item.id === activeView) || NAV_ITEMS[0]
  const canPin = Boolean(pixel) && pinnedCount < 3

  return (
    <header className="top-header">
      <div className="top-header-left">
        <button
          type="button"
          className="mobile-menu-btn"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
        >
          <Menu size={18} />
        </button>
        <div className="header-title-block">
          <h1>{currentNav.label}</h1>
          <span className="header-subtitle">{currentNav.hint}</span>
        </div>
      </div>

      <div className="top-header-right">
        {knownRegions.length > 0 && (
          <label className="region-selector mono" title="Switch between cached regions loaded in this session">
            <span className="region-selector-label">REGION</span>
            <select
              value={regionId}
              onChange={(e) => onSwitchRegion(e.target.value)}
              aria-label="Select active region"
            >
              {knownRegions.map((region) => (
                <option key={region.id} value={region.id}>
                  {region.id === 'nagpur_default' ? 'Nagpur Default' : region.id}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="header-chip mono" title="Active pixel coordinates">
          <Crosshair size={12} className="text-cyan" />
          <span>{selectedLocation ? fmtCoord(selectedLocation.lat, selectedLocation.lon) : 'No pixel'}</span>
        </div>

        <div className="header-chip mono hide-sm" title="Measured client-side round-trip latency of last pixel query">
          <Clock3 size={12} className="text-emerald" />
          <span>
            {lastQueryLatencyMs != null
              ? `${lastQueryLatencyMs.toFixed(0)} ms RTT`
              : pixel?.latency_ms != null
                ? `${Number(pixel.latency_ms).toFixed(1)} ms`
                : '— ms'}
          </span>
        </div>

        <button
          type="button"
          className="header-action-btn mono"
          onClick={onPinCurrent}
          disabled={!canPin}
          title={pinnedCount >= 3 ? 'Comparison tray full (3/3)' : 'Pin current pixel to Multi-Pixel Compare'}
        >
          <Pin size={12} />
          <span className="hide-sm">PIN {pinnedCount > 0 ? `(${pinnedCount}/3)` : ''}</span>
        </button>

        <button
          type="button"
          className="header-icon-btn"
          onClick={onRefresh}
          title="Refresh active region metadata and brief"
          aria-label="Refresh region data"
        >
          <RefreshCw size={13} className={scanning ? 'spin' : ''} />
        </button>

        <div className={`api-status-pill mono ${apiOnline ? 'is-online' : 'is-offline'}`}>
          <Radio size={11} />
          <span>{apiOnline ? 'LIVE' : 'OFFLINE'}</span>
        </div>
      </div>
    </header>
  )
}
