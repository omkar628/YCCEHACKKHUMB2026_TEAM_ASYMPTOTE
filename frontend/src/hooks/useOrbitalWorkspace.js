import { useCallback, useEffect, useRef, useState } from 'react'
import { getBrief, getMetadata, getPixel, scanRegion } from '../services/api.js'
import { PIN_COLORS, PIN_LABELS } from '../constants/spectral.js'

export function useOrbitalWorkspace() {
  const [activeView, setActiveView] = useState('overview')
  const [metadata, setMetadata] = useState(null)
  const [brief, setBrief] = useState(null)
  const [pixel, setPixel] = useState(null)
  const [selectedLocation, setSelectedLocation] = useState(null)
  const [regionId, setRegionId] = useState('nagpur_default')
  const [knownRegions, setKnownRegions] = useState([
    { id: 'nagpur_default', label: 'Nagpur Agricultural Belt, Maharashtra' },
  ])
  const [apiOnline, setApiOnline] = useState(false)
  const [loading, setLoading] = useState(true)
  const [pixelLoading, setPixelLoading] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState('')
  const [lastQueryLatencyMs, setLastQueryLatencyMs] = useState(null)
  const [lastMetaLatencyMs, setLastMetaLatencyMs] = useState(null)

  // Shared map state
  const [activeLayer, setActiveLayer] = useState('stress_t2.png')
  const [layerOpacity, setLayerOpacity] = useState(82)
  const [cursorCoords, setCursorCoords] = useState(null)
  const [showHotspots, setShowHotspots] = useState(true)

  // Multi-pixel comparison tray (max 3: A, B, C)
  const [pinnedPixels, setPinnedPixels] = useState([])

  // Swipe comparison state
  const [swipeLeftLayer, setSwipeLeftLayer] = useState('rgb_t2.png')
  const [swipeRightLayer, setSwipeRightLayer] = useState('stress_t2.png')

  // Spectral Lab wavelength inspector selection
  const [selectedWavelength, setSelectedWavelength] = useState(705)

  const requestCounter = useRef(0)
  const pixelController = useRef(null)
  const metadataRef = useRef(metadata)
  const regionIdRef = useRef(regionId)
  const scanningRef = useRef(scanning)
  metadataRef.current = metadata
  regionIdRef.current = regionId
  scanningRef.current = scanning

  const registerRegion = useCallback((id, label) => {
    setKnownRegions((prev) => {
      if (prev.some((r) => r.id === id)) return prev
      return [...prev, { id, label: label || `Sentinel-2 Patch ${id}` }]
    })
  }, [])

  const loadRegion = useCallback(
    async (targetRegionId, autoSelectHotspot = true) => {
      setLoading(true)
      setError('')
      try {
        const [metaRes, briefRes] = await Promise.all([
          getMetadata(targetRegionId),
          getBrief(targetRegionId),
        ])
        setMetadata(metaRes.data)
        setBrief(briefRes.data)
        setLastMetaLatencyMs(Math.max(metaRes.rttMs, briefRes.rttMs))
        const resolvedId = metaRes.data.region_id || targetRegionId || 'nagpur_default'
        setRegionId(resolvedId)
        registerRegion(resolvedId, metaRes.data.region_name)
        setApiOnline(true)
        if (autoSelectHotspot) {
          const firstHotspot = briefRes.data.top_stressed_coordinates?.[0]
          if (firstHotspot) {
            return { lat: firstHotspot.lat, lon: firstHotspot.lon, regionId: resolvedId, bounds: metaRes.data.bounds }
          }
        }
        return { regionId: resolvedId, bounds: metaRes.data.bounds }
      } catch (err) {
        setApiOnline(false)
        setError(err.message || 'Backend API unreachable')
        return null
      } finally {
        setLoading(false)
      }
    },
    [registerRegion],
  )

  const inspectPixel = useCallback(
    async (location, { forceScan = false, navigateTo = null, regionOverride = null } = {}) => {
      if (!location || !Number.isFinite(Number(location.lat)) || !Number.isFinite(Number(location.lon))) return
      if (scanningRef.current) return

      pixelController.current?.abort()
      const controller = new AbortController()
      pixelController.current = controller
      const reqId = ++requestCounter.current

      const lat = Number(location.lat)
      const lon = Number(location.lon)
      setSelectedLocation({ lat, lon })
      setError('')
      setPixelLoading(true)
      if (navigateTo) setActiveView(navigateTo)

      try {
        const activeBounds = metadataRef.current?.bounds
        const targetRegionId = regionOverride || regionIdRef.current
        const inside =
          !forceScan &&
          activeBounds &&
          lat >= activeBounds[0][0] &&
          lat <= activeBounds[1][0] &&
          lon >= activeBounds[0][1] &&
          lon <= activeBounds[1][1]

        const shouldScan = forceScan || (!regionOverride && activeBounds && !inside)
        if (shouldScan) setScanning(true)

        const { data: payload, rttMs } = shouldScan
          ? await scanRegion({ lat, lon }, controller.signal)
          : await getPixel({ lat, lon, regionId: targetRegionId }, controller.signal)

        if (reqId !== requestCounter.current) return

        setPixel(payload)
        setLastQueryLatencyMs(rttMs)
        setApiOnline(true)

        if (payload.region_id) {
          setRegionId(payload.region_id)
          const [metaRes, briefRes] = await Promise.all([
            getMetadata(payload.region_id, controller.signal),
            getBrief(payload.region_id, controller.signal),
          ])
          if (reqId !== requestCounter.current) return
          setMetadata(metaRes.data)
          setBrief(briefRes.data)
          setLastMetaLatencyMs(Math.max(metaRes.rttMs, briefRes.rttMs))
          registerRegion(payload.region_id, metaRes.data.region_name)
        }
      } catch (err) {
        if (err.name !== 'AbortError' && reqId === requestCounter.current) {
          setError(err.message || 'Unable to inspect coordinate')
        }
      } finally {
        if (reqId === requestCounter.current) {
          setPixelLoading(false)
          setScanning(false)
        }
      }
    },
    [registerRegion],
  )

  const switchRegion = useCallback(
    async (targetId) => {
      if (!targetId || targetId === regionIdRef.current) return
      const res = await loadRegion(targetId, true)
      if (res?.lat != null && res?.lon != null) {
        inspectPixel({ lat: res.lat, lon: res.lon }, { regionOverride: res.regionId })
      }
    },
    [inspectPixel, loadRegion],
  )

  const pinCurrentPixel = useCallback(() => {
    if (!pixel) return
    setPinnedPixels((prev) => {
      const exists = prev.some(
        (entry) =>
          Math.abs(entry.pixel.lat - pixel.lat) < 1e-6 &&
          Math.abs(entry.pixel.lon - pixel.lon) < 1e-6 &&
          entry.regionId === regionId,
      )
      if (exists || prev.length >= 3) return prev
      const usedSlots = new Set(prev.map((e) => e.slot))
      const slotIndex = PIN_LABELS.findIndex((label) => !usedSlots.has(label))
      const slot = slotIndex >= 0 ? PIN_LABELS[slotIndex] : PIN_LABELS[prev.length]
      const color = PIN_COLORS[slotIndex >= 0 ? slotIndex : prev.length % PIN_COLORS.length]
      return [
        ...prev,
        {
          id: `${regionId}-${pixel.lat.toFixed(5)}-${pixel.lon.toFixed(5)}`,
          slot,
          color,
          visible: true,
          regionId,
          t1Date: metadata?.t1 || brief?.t1_date || null,
          t2Date: metadata?.t2 || brief?.t2_date || null,
          pixel,
        },
      ]
    })
  }, [brief?.t1_date, brief?.t2_date, metadata?.t1, metadata?.t2, pixel, regionId])

  const removePinnedPixel = useCallback((id) => {
    setPinnedPixels((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const togglePinnedVisibility = useCallback((id) => {
    setPinnedPixels((prev) =>
      prev.map((item) => (item.id === id ? { ...item, visible: !item.visible } : item)),
    )
  }, [])

  const clearPinnedPixels = useCallback(() => {
    setPinnedPixels([])
  }, [])

  // Initial load
  useEffect(() => {
    let active = true
    ;(async () => {
      const initial = await loadRegion('nagpur_default', true)
      if (active && initial?.lat != null && initial?.lon != null) {
        inspectPixel({ lat: initial.lat, lon: initial.lon }, { regionOverride: initial.regionId })
      }
    })()
    return () => {
      active = false
      pixelController.current?.abort()
    }
  }, [inspectPixel, loadRegion])

  return {
    activeView,
    setActiveView,
    metadata,
    brief,
    pixel,
    selectedLocation,
    regionId,
    knownRegions,
    switchRegion,
    reloadRegion: () => loadRegion(regionId, false),
    apiOnline,
    loading,
    pixelLoading,
    scanning,
    error,
    clearError: () => setError(''),
    lastQueryLatencyMs,
    lastMetaLatencyMs,
    inspectPixel,
    activeLayer,
    setActiveLayer,
    layerOpacity,
    setLayerOpacity,
    cursorCoords,
    setCursorCoords,
    showHotspots,
    setShowHotspots,
    pinnedPixels,
    pinCurrentPixel,
    removePinnedPixel,
    togglePinnedVisibility,
    clearPinnedPixels,
    swipeLeftLayer,
    setSwipeLeftLayer,
    swipeRightLayer,
    setSwipeRightLayer,
    selectedWavelength,
    setSelectedWavelength,
  }
}
