import { lazy, Suspense, useEffect, useState } from 'react'
import { Activity, AlertCircle, Radio } from 'lucide-react'
import Sidebar from './components/layout/Sidebar.jsx'
import TopHeader from './components/layout/TopHeader.jsx'
import OverviewView from './components/overview/OverviewView.jsx'
import SpectralLabView from './components/spectral/SpectralLabView.jsx'
import ChangeDetectiveView from './components/investigation/ChangeDetectiveView.jsx'
import MultiPixelCompareView from './components/investigation/MultiPixelCompareView.jsx'
import QualityControlView from './components/qc/QualityControlView.jsx'
import ObservatoryView from './components/observatory/ObservatoryView.jsx'
import { useOrbitalWorkspace } from './hooks/useOrbitalWorkspace.js'

const OrbitalMapView = lazy(() => import('./components/map/OrbitalMapView.jsx'))
const SwipeCompareView = lazy(() => import('./components/investigation/SwipeCompareView.jsx'))

function ViewFallback() {
  return (
    <div className="panel" style={{ minHeight: 380, display: 'grid', placeItems: 'center' }}>
      <div className="mono text-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 11 }}>
        <Activity size={14} className="text-cyan" /> Loading geospatial module…
      </div>
    </div>
  )
}

export default function App() {
  const ws = useOrbitalWorkspace()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  useEffect(() => {
    function handleKey(e) {
      if (e.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [mobileMenuOpen])

  function openLayerOnMap(layerFile) {
    ws.setActiveLayer(layerFile)
    ws.setActiveView('map')
  }

  return (
    <div className="app-shell">
      <Sidebar
        activeView={ws.activeView}
        onSelectView={ws.setActiveView}
        apiOnline={ws.apiOnline}
        metadata={ws.metadata}
        pinnedCount={ws.pinnedPixels.length}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="app-main">
        <TopHeader
          activeView={ws.activeView}
          metadata={ws.metadata}
          selectedLocation={ws.selectedLocation}
          pixel={ws.pixel}
          lastQueryLatencyMs={ws.lastQueryLatencyMs}
          apiOnline={ws.apiOnline}
          scanning={ws.scanning}
          pinnedCount={ws.pinnedPixels.length}
          onPinCurrent={ws.pinCurrentPixel}
          onRefresh={ws.reloadRegion}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          regionId={ws.regionId}
          knownRegions={ws.knownRegions}
          onSwitchRegion={ws.switchRegion}
        />

        <main className="workspace-content">
          {ws.error && (
            <div className="alert-banner" role="alert">
              <div className="alert-banner-left">
                <AlertCircle size={15} />
                <span>
                  <strong>API Notice:</strong> {ws.error}{' '}
                  <span style={{ opacity: 0.78 }}>(Verify FastAPI server is running at localhost:8000.)</span>
                </span>
              </div>
              <button type="button" className="alert-dismiss mono" onClick={ws.clearError}>
                DISMISS
              </button>
            </div>
          )}

          {ws.scanning && (
            <div className="alert-banner is-scanning mono" role="status">
              <div className="alert-banner-left">
                <Radio size={14} className="spin" />
                <span>
                  STREAMING SENTINEL-2 L2A PATCH FOR{' '}
                  {ws.selectedLocation ? `${ws.selectedLocation.lat.toFixed(4)}°N, ${ws.selectedLocation.lon.toFixed(4)}°E` : 'COORDINATE'}…
                </span>
              </div>
            </div>
          )}

          {ws.activeView === 'overview' && (
            <OverviewView
              metadata={ws.metadata}
              brief={ws.brief}
              pixel={ws.pixel}
              loading={ws.loading}
              lastQueryLatencyMs={ws.lastQueryLatencyMs}
              lastMetaLatencyMs={ws.lastMetaLatencyMs}
              onNavigate={ws.setActiveView}
              onInspectHotspot={ws.inspectPixel}
              onOpenLayer={openLayerOnMap}
            />
          )}

          {ws.activeView === 'map' && (
            <Suspense fallback={<ViewFallback />}>
              <OrbitalMapView
                metadata={ws.metadata}
                brief={ws.brief}
                pixel={ws.pixel}
                selectedLocation={ws.selectedLocation}
                regionId={ws.regionId}
                activeLayer={ws.activeLayer}
                onLayerChange={ws.setActiveLayer}
                opacity={ws.layerOpacity}
                onOpacityChange={ws.setLayerOpacity}
                cursorCoords={ws.cursorCoords}
                onCursorMove={ws.setCursorCoords}
                showHotspots={ws.showHotspots}
                onToggleHotspots={() => ws.setShowHotspots((v) => !v)}
                pinnedPixels={ws.pinnedPixels}
                onPinCurrent={ws.pinCurrentPixel}
                pixelLoading={ws.pixelLoading}
                scanning={ws.scanning}
                lastQueryLatencyMs={ws.lastQueryLatencyMs}
                onSelect={ws.inspectPixel}
                onNavigate={ws.setActiveView}
              />
            </Suspense>
          )}

          {ws.activeView === 'spectral' && (
            <SpectralLabView
              metadata={ws.metadata}
              pixel={ws.pixel}
              pixelLoading={ws.pixelLoading}
              selectedWavelength={ws.selectedWavelength}
              onSelectWavelength={ws.setSelectedWavelength}
              pinnedPixels={ws.pinnedPixels}
              onPinCurrent={ws.pinCurrentPixel}
            />
          )}

          {ws.activeView === 'detective' && (
            <ChangeDetectiveView
              metadata={ws.metadata}
              brief={ws.brief}
              pixel={ws.pixel}
              onNavigate={ws.setActiveView}
            />
          )}

          {ws.activeView === 'compare' && (
            <MultiPixelCompareView
              pixel={ws.pixel}
              pinnedPixels={ws.pinnedPixels}
              onPinCurrent={ws.pinCurrentPixel}
              onRemovePin={ws.removePinnedPixel}
              onTogglePinVisibility={ws.togglePinnedVisibility}
              onClearPins={ws.clearPinnedPixels}
              onInspectCoordinate={ws.inspectPixel}
            />
          )}

          {ws.activeView === 'swipe' && (
            <Suspense fallback={<ViewFallback />}>
              <SwipeCompareView
                metadata={ws.metadata}
                brief={ws.brief}
                pixel={ws.pixel}
                regionId={ws.regionId}
                leftLayer={ws.swipeLeftLayer}
                rightLayer={ws.swipeRightLayer}
                onLeftLayerChange={ws.setSwipeLeftLayer}
                onRightLayerChange={ws.setSwipeRightLayer}
              />
            </Suspense>
          )}

          {ws.activeView === 'qc' && (
            <QualityControlView
              metadata={ws.metadata}
              pixel={ws.pixel}
              onOpenMaskMap={openLayerOnMap}
            />
          )}

          {ws.activeView === 'observatory' && (
            <ObservatoryView
              metadata={ws.metadata}
              brief={ws.brief}
              pixel={ws.pixel}
              pinnedPixels={ws.pinnedPixels}
              apiOnline={ws.apiOnline}
              lastQueryLatencyMs={ws.lastQueryLatencyMs}
              lastMetaLatencyMs={ws.lastMetaLatencyMs}
            />
          )}
        </main>
      </div>
    </div>
  )
}
