import 'maplibre-gl/dist/maplibre-gl.css'
import maplibregl from 'maplibre-gl'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CITY_VIEW, INTRO_VIEW, MAP_BOUNDS, buildCityStyle } from './mapStyle'
import { ClusterBubble, PlacePin } from './MapPins'
import { pinState, teamColor } from './cityTheme'

const SOURCE_ID = 'cc-places'
// Metres to pixels for Hyderabad's latitude (cos 17.4°), so zones match real radii.
const zoneRadius = (scale = 1) => [
  'interpolate', ['exponential', 2], ['zoom'],
  8, ['max', 4, ['*', ['get', 'radius'], 0.0017138 * scale]],
  12, ['max', 9, ['*', ['get', 'radius'], 0.027421 * scale]],
  16, ['*', ['get', 'radius'], 0.43873 * scale],
  20, ['*', ['get', 'radius'], 7.0198 * scale],
]

function toGeoJson(places, myCollegeId) {
  return {
    type: 'FeatureCollection',
    features: places.map((place) => ({
      type: 'Feature',
      id: place.id,
      geometry: { type: 'Point', coordinates: [place.lng, place.lat] },
      properties: {
        id: place.id,
        state: pinState(place, myCollegeId),
        color: teamColor(place),
        radius: place.radiusM,
      },
    })),
  }
}

const CityMap = forwardRef(function CityMap(
  { places, myCollegeId, selectedId, filter = 'all', userLocation, hidden = false, onSelect, onReady, onFail, onBackgroundClick },
  ref,
) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const markersRef = useRef(new Map())
  const extraMarkersRef = useRef([])
  const userMarkerRef = useRef(null)
  const frameRef = useRef(0)
  const lastKeysRef = useRef('')
  const callbacksRef = useRef({ onSelect, onReady, onFail, onBackgroundClick })
  const [items, setItems] = useState([])
  const [labels, setLabels] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [introDrop, setIntroDrop] = useState(true)

  useEffect(() => {
    callbacksRef.current = { onSelect, onReady, onFail, onBackgroundClick }
  }, [onSelect, onReady, onFail, onBackgroundClick])

  const placesById = useMemo(() => Object.fromEntries(places.map((place) => [place.id, place])), [places])
  const visiblePlaces = useMemo(
    () => places.filter((place) => filter === 'all' || place.category === filter || place.id === selectedId),
    [filter, places, selectedId],
  )
  const geojson = useMemo(() => toGeoJson(visiblePlaces, myCollegeId), [myCollegeId, visiblePlaces])
  const geojsonRef = useRef(geojson)
  useEffect(() => {
    geojsonRef.current = geojson
  }, [geojson])

  const syncMarkers = useCallback(() => {
    const map = mapRef.current
    if (!map || !map.getSource(SOURCE_ID) || !map.isSourceLoaded(SOURCE_ID)) return
    const next = new Map()
    for (const feature of map.querySourceFeatures(SOURCE_ID)) {
      const props = feature.properties || {}
      const isCluster = Boolean(props.cluster)
      const key = isCluster ? `c${props.cluster_id}` : `p${props.id}`
      if (next.has(key)) continue
      next.set(key, {
        key,
        isCluster,
        clusterId: props.cluster_id,
        count: props.point_count || 0,
        mine: props.mine || 0,
        ally: props.ally || 0,
        rival: props.rival || 0,
        placeId: props.id,
        coords: feature.geometry.coordinates,
      })
    }
    for (const [key, item] of next) {
      let entry = markersRef.current.get(key)
      if (!entry) {
        const el = document.createElement('div')
        el.className = 'cc-marker'
        const marker = new maplibregl.Marker({ element: el, anchor: item.isCluster ? 'center' : 'bottom' })
          .setLngLat(item.coords)
          .addTo(map)
        entry = { marker, el }
        markersRef.current.set(key, entry)
      }
      item.el = entry.el
    }
    for (const [key, entry] of markersRef.current) {
      if (next.has(key)) continue
      entry.marker.remove()
      markersRef.current.delete(key)
    }
    const keys = [...next.keys()].sort().join('|')
    if (keys !== lastKeysRef.current) {
      lastKeysRef.current = keys
      setItems([...next.values()])
    }
  }, [])

  const scheduleSync = useCallback(() => {
    if (frameRef.current) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0
      syncMarkers()
    })
  }, [syncMarkers])

  useEffect(() => {
    let map
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: buildCityStyle(),
        ...INTRO_VIEW,
        maxBounds: MAP_BOUNDS,
        minZoom: 8,
        maxZoom: 18,
        maxPitch: 65,
        attributionControl: false,
        fadeDuration: 160,
      })
    } catch (error) {
      callbacksRef.current.onFail?.(error)
      return undefined
    }
    mapRef.current = map
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left')
    map.touchZoomRotate.enableRotation()

    map.on('load', () => {
      map.addSource(SOURCE_ID, {
        type: 'geojson',
        data: geojsonRef.current,
        cluster: true,
        clusterRadius: 46,
        clusterMaxZoom: 13,
        clusterProperties: {
          mine: ['+', ['case', ['==', ['get', 'state'], 'mine'], 1, 0]],
          ally: ['+', ['case', ['==', ['get', 'state'], 'ally'], 1, 0]],
          rival: ['+', ['case', ['==', ['get', 'state'], 'rival'], 1, 0]],
        },
      })
      const unclustered = ['!', ['has', 'point_count']]
      map.addLayer({
        id: 'cc-zones-glow',
        type: 'circle',
        source: SOURCE_ID,
        filter: unclustered,
        paint: {
          'circle-radius': zoneRadius(1.35),
          'circle-color': ['get', 'color'],
          'circle-blur': 0.65,
          'circle-opacity': ['match', ['get', 'state'], 'mine', 0.42, 'open', 0.12, 0.3],
          'circle-pitch-alignment': 'map',
        },
      })
      map.addLayer({
        id: 'cc-zones-ring',
        type: 'circle',
        source: SOURCE_ID,
        filter: unclustered,
        paint: {
          'circle-radius': zoneRadius(1),
          'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-color': ['get', 'color'],
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 16, 2],
          'circle-stroke-opacity': ['match', ['get', 'state'], 'open', 0.25, 0.7],
          'circle-pitch-alignment': 'map',
        },
      })
      setLoaded(true)
      scheduleSync()
      map.flyTo({ ...CITY_VIEW, duration: 2600, curve: 1.25, essential: true })
      callbacksRef.current.onReady?.()
    })
    map.on('render', scheduleSync)
    map.on('zoom', () => setLabels(map.getZoom() >= 13.6))
    map.on('click', () => callbacksRef.current.onBackgroundClick?.())
    map.on('error', (event) => {
      const message = String(event?.error?.message || '')
      if (/webgl/i.test(message)) callbacksRef.current.onFail?.(event.error)
    })

    const markers = markersRef.current
    return () => {
      cancelAnimationFrame(frameRef.current)
      markers.forEach(({ marker }) => marker.remove())
      markers.clear()
      extraMarkersRef.current.forEach((marker) => marker.remove())
      userMarkerRef.current?.remove()
      map.remove()
      mapRef.current = null
    }
  }, [scheduleSync])

  useEffect(() => {
    const source = mapRef.current?.getSource(SOURCE_ID)
    if (!loaded || !source) return
    source.setData(geojson)
    scheduleSync()
  }, [geojson, loaded, scheduleSync])

  const hasItems = items.length > 0
  useEffect(() => {
    if (!hasItems) return undefined
    const timer = setTimeout(() => setIntroDrop(false), 1400)
    return () => clearTimeout(timer)
  }, [hasItems])

  useEffect(() => {
    markersRef.current.forEach(({ el }, key) => {
      el.style.zIndex = key === `p${selectedId}` ? '20' : ''
    })
  }, [items, selectedId])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !userLocation) return
    if (!userMarkerRef.current) {
      const el = document.createElement('div')
      el.className = 'cc-me'
      el.setAttribute('aria-label', 'You are here')
      userMarkerRef.current = new maplibregl.Marker({ element: el }).setLngLat([userLocation.lng, userLocation.lat]).addTo(map)
    } else {
      userMarkerRef.current.setLngLat([userLocation.lng, userLocation.lat])
    }
  }, [userLocation])

  useImperativeHandle(ref, () => ({
    flyToPlace(place, { bottom = 0 } = {}) {
      const map = mapRef.current
      if (!map || !place) return
      map.flyTo({
        center: [place.lng, place.lat],
        zoom: Math.max(map.getZoom(), 15.4),
        pitch: 56,
        // Centre the pin in the strip between the header and the place sheet.
        padding: { top: 120, bottom, left: 0, right: 0 },
        duration: 1400,
        curve: 1.4,
        essential: true,
      })
    },
    flyToUser(location) {
      const map = mapRef.current
      if (!map || !location) return
      map.flyTo({ center: [location.lng, location.lat], zoom: 14.2, pitch: 50, duration: 1400, essential: true })
    },
    resetView() {
      mapRef.current?.flyTo({ ...CITY_VIEW, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 1500, essential: true })
    },
    clearPadding() {
      mapRef.current?.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 500 })
    },
    celebrate(place, color) {
      const map = mapRef.current
      if (!map || !place) return
      const el = document.createElement('div')
      el.className = 'cc-shock'
      el.style.setProperty('--team', color || '#FFD84D')
      el.innerHTML = '<span></span><span></span><span></span>'
      const marker = new maplibregl.Marker({ element: el }).setLngLat([place.lng, place.lat]).addTo(map)
      extraMarkersRef.current.push(marker)
      setTimeout(() => {
        marker.remove()
        extraMarkersRef.current = extraMarkersRef.current.filter((m) => m !== marker)
      }, 2200)
    },
  }), [])

  const openCluster = useCallback((item) => {
    const map = mapRef.current
    const source = map?.getSource(SOURCE_ID)
    if (!map || !source) return
    Promise.resolve(source.getClusterExpansionZoom(item.clusterId))
      .then((zoom) => map.easeTo({ center: item.coords, zoom: Math.min(zoom + 0.4, 16), duration: 700 }))
      .catch(() => map.easeTo({ center: item.coords, zoom: map.getZoom() + 2, duration: 700 }))
  }, [])

  return (
    <div
      ref={containerRef}
      className="cc-map"
      data-labels={labels ? 'on' : 'off'}
      // MapLibre's stylesheet sets position: relative on its container; keep it full screen.
      // While another tab covers the map, hide it so phones stop compositing the canvas.
      style={{ position: 'absolute', inset: 0, visibility: hidden ? 'hidden' : 'visible' }}
    >
      {items.map((item, index) => {
        if (!item.el) return null
        if (item.isCluster) {
          return createPortal(
            <ClusterBubble
              count={item.count}
              mine={item.mine}
              ally={item.ally}
              rival={item.rival}
              myCollegeId={myCollegeId}
              onOpen={() => openCluster(item)}
            />,
            item.el,
            item.key,
          )
        }
        const place = placesById[item.placeId]
        if (!place) return null
        return createPortal(
          <PlacePin
            place={place}
            myCollegeId={myCollegeId}
            selected={place.id === selectedId}
            dimmed={Boolean(selectedId) && place.id !== selectedId}
            delay={introDrop ? Math.min(index * 45, 900) : 0}
            onSelect={onSelect}
          />,
          item.el,
          item.key,
        )
      })}
    </div>
  )
})

export default CityMap
