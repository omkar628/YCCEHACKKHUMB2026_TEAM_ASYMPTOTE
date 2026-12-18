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
  const requestId = useRef(0)
  const activeController = useRef(null)

  const inspectPixel = useCallback(async (location) => {
    if (!location) return
    activeController.current?.abort()
    const controller = new AbortController()
    activeController.current = controller
    const thisRequest = ++requestId.current
    setSelectedLocation(location)
    setError('')
    try {
      const query = new URLSearchParams({ lat: String(location.lat), lon: String(location.lon) })
      const response = await fetch(`${API_BASE_URL}/pixel?${query}`, { signal: controller.signal })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.detail || 'Pixel query failed')
      if (thisRequest === requestId.current) setPixel(payload)
    } catch (requestError) {
      if (requestError.name !== 'AbortError' && thisRequest === requestId.current) {
        setError(requestError.message || 'Unable to inspect this location')
      }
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

  return { metadata, brief, pixel, selectedLocation, apiOnline, loading, error, inspectPixel }
}
