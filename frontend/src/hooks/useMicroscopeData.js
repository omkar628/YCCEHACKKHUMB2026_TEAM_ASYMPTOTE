import { useCallback, useEffect, useRef, useState } from 'react'

export const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/$/, '')

export function useMicroscopeData() {
  const [metadata, setMetadata] = useState(null)
  const [brief, setBrief] = useState(null)
  const [pixel, setPixel] = useState(null)
  const [selectedLocation, setSelectedLocation] = useState(null)
  const [apiOnline, setApiOnline] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [scanning, setScanning] = useState(false)
  const [regionId, setRegionId] = useState('nagpur_default')
  const requestId = useRef(0)
  const activeController = useRef(null)
  const metadataRef = useRef(metadata)
  const regionIdRef = useRef(regionId)
  const scanningRef = useRef(scanning)
  metadataRef.current = metadata
  regionIdRef.current = regionId
  scanningRef.current = scanning

  const inspectPixel = useCallback(async (location, forceScan = false) => {
    if (!location || scanningRef.current) return
    activeController.current?.abort()
    const controller = new AbortController()
    activeController.current = controller
    const thisRequest = ++requestId.current
    setSelectedLocation(location)
    setError('')
    try {
      const activeBounds = metadataRef.current?.bounds || [[20.95, 78.85], [21.25, 79.15]]
      const inside = location.lat >= activeBounds[0][0] && location.lat <= activeBounds[1][0] && location.lon >= activeBounds[0][1] && location.lon <= activeBounds[1][1]
      const currentRegionId = regionIdRef.current
      const query = new URLSearchParams({ lat: String(location.lat), lon: String(location.lon), ...(currentRegionId ? { region_id: currentRegionId } : {}) })
      if (forceScan || !inside) setScanning(true)
      const response = await fetch(forceScan || !inside ? `${API_BASE_URL}/scan?${new URLSearchParams({ lat: String(location.lat), lon: String(location.lon) })}` : `${API_BASE_URL}/pixel?${query}`, {
        method: forceScan || !inside ? 'POST' : 'GET', signal: controller.signal,
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.detail || 'Pixel query failed')
      if (thisRequest === requestId.current) {
        setPixel(payload)
        if (payload.region_id) {
          setRegionId(payload.region_id)
          const regionQuery = new URLSearchParams({ region_id: payload.region_id })
          const [metaRes, briefRes] = await Promise.all([
            fetch(`${API_BASE_URL}/metadata?${regionQuery}`, { signal: controller.signal }),
            fetch(`${API_BASE_URL}/brief?${regionQuery}`, { signal: controller.signal }),
          ])
          if (metaRes.ok) setMetadata(await metaRes.json())
          if (briefRes.ok) setBrief(await briefRes.json())
        }
      }
    } catch (requestError) {
      if (requestError.name !== 'AbortError' && thisRequest === requestId.current) {
        setError(requestError.message || 'Unable to inspect this location')
      }
    } finally {
      if (thisRequest === requestId.current) setScanning(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    async function loadWorkspace() {
      try {
        const [metaResponse, briefResponse] = await Promise.all([
          fetch(`${API_BASE_URL}/metadata`, { signal: controller.signal }),
          fetch(`${API_BASE_URL}/brief`, { signal: controller.signal }),
        ])
        const [metaPayload, briefPayload] = await Promise.all([metaResponse.json(), briefResponse.json()])
        if (!metaResponse.ok) throw new Error(metaPayload.detail || 'Metadata request failed')
        if (!briefResponse.ok) throw new Error(briefPayload.detail || 'District brief request failed')
        if (!active) return
        setMetadata(metaPayload)
        setBrief(briefPayload)
        setRegionId(metaPayload.region_id || 'nagpur_default')
        setApiOnline(true)
        const firstHotspot = briefPayload.top_stressed_coordinates?.[0]
        if (firstHotspot) inspectPixel({ lat: firstHotspot.lat, lon: firstHotspot.lon })
      } catch (requestError) {
        if (requestError.name !== 'AbortError' && active) {
          setApiOnline(false)
          setError(requestError.message || 'Backend unavailable')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    loadWorkspace()
    return () => {
      active = false
      controller.abort()
      activeController.current?.abort()
    }
  }, [inspectPixel])

  return { metadata, brief, pixel, selectedLocation, apiOnline, loading, error, inspectPixel, scanning, regionId }
}
