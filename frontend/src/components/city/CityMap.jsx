import 'maplibre-gl/dist/maplibre-gl.css'
import maplibregl from 'maplibre-gl'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CAMPUS_REGION_VIEW, INTRO_VIEW, MAP_BOUNDS, MAP_SOURCE, buildCityStyle } from './mapStyle'
import { addMapImage, addMapImages, treePoints } from './mapArt'
import { CampusBadge, ClusterBubble, PlacePin } from './MapPins'
import MoonSky from './MoonSky'
import { distanceMeters, pinState, teamColor } from './cityTheme'
import { CAMPUS, CAMPUS_BOUNDS, CAMPUS_VIEW, TOWER_LNGLAT, campusBeam, campusGround, campusSolids, campusTrack, riseAt } from './campus3d'

const SOURCE_ID = 'cc-places'
const CAMPUS_SOURCE = 'cc-campus'
const BEAM_SOURCE = 'cc-campus-beam'
const CAMPUS_HIT_LAYERS = ['cc-campus-3d', 'cc-campus-ground']
const TREE_SOURCE = 'cc-trees'
const TREE_MIN_ZOOM = 12.5
// Parks and woods get trees; farmland stays open.
const GREEN_LAYERS = [['park', null], ['landcover', ['wood', 'grass', 'scrub']]]
const CAMPUS_MIN_ZOOM = 12.5
const CAMPUS_SOLIDS = campusSolids()
const RISE_PLAN = CAMPUS_SOLIDS.features.map((feature) => [feature.id, feature.properties.delay])
const SPIRE = CAMPUS_SOLIDS.features.reduce((top, feature) => (feature.properties.height > top.properties.height ? feature : top))
const BEAM_DELAY = 900
const RISE_TOTAL = Math.max(BEAM_DELAY, ...RISE_PLAN.map(([, delay]) => delay)) + 950
// Ground metres per screen pixel at zoom 0 for the campus latitude (512 px tiles).
const METRES_PER_PIXEL_Z0 = (40075016.686 * Math.cos((CAMPUS.center.lat * Math.PI) / 180)) / 512

// Metres to pixels for Hyderabad's latitude (cos 17.4°), so zones match real radii.
const zoneRadius = (scale = 1) => [
  'interpolate', ['exponential', 2], ['zoom'],
  8, ['max', 4, ['*', ['get', 'radius'], 0.0017138 * scale]],
  12, ['max', 9, ['*', ['get', 'radius'], 0.027421 * scale]],
  16, ['*', ['get', 'radius'], 0.43873 * scale],
  20, ['*', ['get', 'radius'], 7.0198 * scale],
]

function greenFeatures(map) {
  const features = []
  for (const [sourceLayer, classes] of GREEN_LAYERS) {
    for (const feature of map.querySourceFeatures(MAP_SOURCE, { sourceLayer })) {
      if (!classes || classes.includes(feature.properties?.class)) features.push(feature)
    }
  }
  return features
}

/** Upright cartoon trees standing in the parks; they face the camera at any tilt. */
function addTreeLayer(map) {
  map.addSource(TREE_SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({
    id: 'cc-trees',
    type: 'symbol',
    source: TREE_SOURCE,
    minzoom: TREE_MIN_ZOOM,
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-anchor': 'bottom',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'icon-pitch-alignment': 'viewport',
      'icon-rotation-alignment': 'viewport',
      'symbol-z-order': 'viewport-y',
      'icon-size': ['interpolate', ['linear'], ['zoom'], TREE_MIN_ZOOM, 0.4, 14, 0.62, 15.5, 0.9, 17, 1.2],
    },
    paint: { 'icon-opacity': ['interpolate', ['linear'], ['zoom'], TREE_MIN_ZOOM, 0, TREE_MIN_ZOOM + 0.5, 1] },
  }, map.getLayer('water-name') ? 'water-name' : undefined)
}

const reducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)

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

/** The IBS campus: ground, boundary, running track, rising 3D buildings and a light beam. */
function addCampusLayers(map) {
  map.addSource('cc-campus-ground', { type: 'geojson', data: campusGround() })
  map.addSource('cc-campus-track', { type: 'geojson', data: campusTrack() })
  map.addSource(CAMPUS_SOURCE, { type: 'geojson', data: CAMPUS_SOLIDS })
  map.addSource(BEAM_SOURCE, { type: 'geojson', data: campusBeam() })
  const underLabels = map.getLayer('buildings-3d') ? 'buildings-3d' : undefined
  const campusOnly = ['==', ['get', 'kind'], 'campus']
  map.addLayer({
    id: 'cc-campus-ground',
    type: 'fill',
    source: 'cc-campus-ground',
    minzoom: 11,
    paint: {
      'fill-color': ['get', 'color'],
      'fill-opacity': ['match', ['get', 'kind'], 'campus', 0.17, 0.9],
    },
  }, underLabels)
  map.addLayer({
    id: 'cc-campus-edge-glow',
    type: 'line',
    source: 'cc-campus-ground',
    minzoom: 11,
    filter: campusOnly,
    paint: {
      'line-color': '#FF8A5B',
      'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 16, 12],
      'line-blur': ['interpolate', ['linear'], ['zoom'], 11, 2, 16, 9],
      'line-opacity': 0.6,
    },
  }, underLabels)
  map.addLayer({
    id: 'cc-campus-edge',
    type: 'line',
    source: 'cc-campus-ground',
    minzoom: 11,
    filter: campusOnly,
    layout: { 'line-join': 'round' },
    paint: {
      'line-color': '#FFC2A8',
      'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 16, 2.4],
      'line-dasharray': [3, 2],
    },
  }, underLabels)
  map.addLayer({
    id: 'cc-campus-track',
    type: 'line',
    source: 'cc-campus-track',
    minzoom: 13,
    layout: { 'line-join': 'round' },
    paint: {
      'line-color': '#E0674A',
      'line-width': ['interpolate', ['exponential', 2], ['zoom'], 13, 1, 17, 14],
    },
  }, underLabels)
  const rise = ['coalesce', ['feature-state', 'rise'], 0]
  map.addLayer({
    id: 'cc-campus-3d',
    type: 'fill-extrusion',
    source: CAMPUS_SOURCE,
    minzoom: CAMPUS_MIN_ZOOM,
    paint: {
      'fill-extrusion-color': ['get', 'color'],
      'fill-extrusion-height': ['*', ['get', 'height'], rise],
      'fill-extrusion-base': ['*', ['get', 'base'], rise],
      'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], CAMPUS_MIN_ZOOM, 0, 13.4, 0.97],
    },
  })
  for (const [kind, color, opacity] of [['glow', '#FFD84D', 0.2], ['core', '#FFF6D0', 0.6]]) {
    map.addLayer({
      id: `cc-campus-beam-${kind}`,
      type: 'fill-extrusion',
      source: BEAM_SOURCE,
      minzoom: CAMPUS_MIN_ZOOM,
      filter: ['==', ['get', 'kind'], kind],
      paint: {
        'fill-extrusion-color': color,
        'fill-extrusion-base': ['*', ['get', 'base'], rise],
        'fill-extrusion-height': ['*', ['get', 'height'], rise],
        'fill-extrusion-opacity': opacity,
        'fill-extrusion-vertical-gradient': false,
      },
    })
  }
}

function applyRise(map, elapsed) {
  for (const [id, delay] of RISE_PLAN) map.setFeatureState({ source: CAMPUS_SOURCE, id }, { rise: riseAt(elapsed, delay) })
  const beam = riseAt(elapsed, BEAM_DELAY, 900)
  map.setFeatureState({ source: BEAM_SOURCE, id: 1 }, { rise: beam })
  map.setFeatureState({ source: BEAM_SOURCE, id: 2 }, { rise: beam })
}

const CityMap = forwardRef(function CityMap(
  {
    places,
    myCollegeId,
    selectedId,
    filter = 'all',
    userLocation,
    hidden = false,
    onSelect,
    onReady,
    onFail,
    onBackgroundClick,
    onCampusSelect,
  },
  ref,
) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const markersRef = useRef(new Map())
  const extraMarkersRef = useRef([])
  const userMarkerRef = useRef(null)
  const campusMarkerRef = useRef(null)
  const edgeRef = useRef(null)
  const edgeKmRef = useRef(-1)
  const edgeBlockedRef = useRef(false)
  const campusRef = useRef({ state: 'flat', frame: 0, timer: 0, spire: 0, orbit: false })
  const frameRef = useRef(0)
  const lastKeysRef = useRef('')
  const callbacksRef = useRef({ onSelect, onReady, onFail, onBackgroundClick, onCampusSelect })
  const [items, setItems] = useState([])
  const [labels, setLabels] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [introDrop, setIntroDrop] = useState(true)
  const [campusEl, setCampusEl] = useState(null)
  const [skyEl, setSkyEl] = useState(null)
  const treesKeyRef = useRef('')

  useEffect(() => {
    callbacksRef.current = { onSelect, onReady, onFail, onBackgroundClick, onCampusSelect }
  }, [onSelect, onReady, onFail, onBackgroundClick, onCampusSelect])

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

  // Keep the campus name tag riding on top of the clock tower as it rises and the camera tilts.
  const updateCampusLift = useCallback(() => {
    const map = mapRef.current
    const marker = campusMarkerRef.current
    if (!map || !marker) return
    const { spire } = campusRef.current
    const zoom = map.getZoom()
    const lift = zoom < CAMPUS_MIN_ZOOM || spire <= 0
      ? 0
      : (SPIRE.properties.height * spire * Math.sin((map.getPitch() * Math.PI) / 180)) / (METRES_PER_PIXEL_Z0 / 2 ** zoom)
    marker.setOffset([0, -Math.round(Math.min(260, lift))])
  }, [])

  // When the campus is off screen, pin a chip to the screen edge that points at it.
  const updateEdge = useCallback(() => {
    const map = mapRef.current
    const el = edgeRef.current
    if (!map || !el) return
    const canvas = map.getCanvas()
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    const point = map.project(TOWER_LNGLAT)
    const onScreen = map.getBounds().contains(TOWER_LNGLAT)
      && point.x > 24 && point.x < width - 24 && point.y > 90 && point.y < height - 110
    const show = !edgeBlockedRef.current && !onScreen && width > 0
    if (el.dataset.show !== String(show)) el.dataset.show = String(show)
    if (!show) return
    // Use the ground direction, not the projection: points behind a tilted camera project mirrored.
    const center = map.getCenter()
    const east = (CAMPUS.center.lng - center.lng) * Math.cos((center.lat * Math.PI) / 180)
    const north = CAMPUS.center.lat - center.lat
    const angle = Math.atan2(east, north) - (map.getBearing() * Math.PI) / 180
    const dx = Math.sin(angle)
    const dy = -Math.cos(angle)
    // Keep the chip, its arrow and its label clear of the header, the map buttons and the tab bar.
    const left = 56
    const right = width - 56
    const top = 190
    const bottom = Math.max(top + 40, height - 300)
    const cx = (left + right) / 2
    const cy = (top + bottom) / 2
    const reach = Math.min(
      Math.abs(dx) > 1e-6 ? ((dx > 0 ? right : left) - cx) / dx : Number.POSITIVE_INFINITY,
      Math.abs(dy) > 1e-6 ? ((dy > 0 ? bottom : top) - cy) / dy : Number.POSITIVE_INFINITY,
    )
    el.style.transform = `translate(${Math.round(cx + dx * reach - 23)}px, ${Math.round(cy + dy * reach - 23)}px)`
    el.style.setProperty('--cc-angle', `${angle.toFixed(3)}rad`)
    const km = Math.round((distanceMeters(center, CAMPUS.center) || 0) / 1000)
    if (km !== edgeKmRef.current) {
      edgeKmRef.current = km
      const label = el.querySelector('[data-km]')
      if (label) label.textContent = `IBS · ${km} km`
    }
  }, [])

  // Plant trees in the parks around the current view (plus a margin), once the tiles are in.
  const refreshTrees = useCallback(() => {
    const map = mapRef.current
    const source = map?.getSource(TREE_SOURCE)
    if (!source || map.getZoom() < TREE_MIN_ZOOM) return
    const view = map.getBounds()
    const west = view.getWest()
    const east = view.getEast()
    const south = view.getSouth()
    const north = view.getNorth()
    const padX = (east - west) * 0.25
    const padY = (north - south) * 0.25
    const bounds = [[west - padX, south - padY], [east + padX, north + padY]]
    const key = [Math.round(map.getZoom()), ...bounds.flat().map((value) => value.toFixed(3))].join(',')
    if (key === treesKeyRef.current) return
    treesKeyRef.current = key
    source.setData(treePoints(greenFeatures(map), bounds, { exclude: [CAMPUS_BOUNDS] }))
  }, [])

  const flattenCampus = useCallback(() => {
    const map = mapRef.current
    const campus = campusRef.current
    cancelAnimationFrame(campus.frame)
    clearTimeout(campus.timer)
    campus.state = 'flat'
    campus.spire = 0
    campus.orbit = false
    if (map?.getSource(CAMPUS_SOURCE)) applyRise(map, -1)
    updateCampusLift()
  }, [updateCampusLift])

  const startOrbit = useCallback(() => {
    const map = mapRef.current
    if (!map || reducedMotion()) return
    map.easeTo({ bearing: map.getBearing() + 30, duration: 12000, easing: (t) => t })
  }, [])

  // Buildings spring up one after another, rippling out from the clock tower.
  const raiseCampus = useCallback(() => {
    const map = mapRef.current
    const campus = campusRef.current
    if (!map?.getSource(CAMPUS_SOURCE)) return
    cancelAnimationFrame(campus.frame)
    clearTimeout(campus.timer)
    const finish = () => {
      campus.state = 'up'
      if (campus.orbit) {
        campus.orbit = false
        startOrbit()
      }
    }
    if (reducedMotion()) {
      applyRise(map, Number.POSITIVE_INFINITY)
      campus.spire = 1
      updateCampusLift()
      finish()
      return
    }
    campus.state = 'rising'
    const start = performance.now()
    const tick = (now) => {
      const elapsed = now - start
      applyRise(map, elapsed)
      campus.spire = riseAt(elapsed, SPIRE.properties.delay)
      updateCampusLift()
      if (elapsed < RISE_TOTAL) campus.frame = requestAnimationFrame(tick)
      else finish()
    }
    campus.frame = requestAnimationFrame(tick)
  }, [startOrbit, updateCampusLift])

  const checkCampus = useCallback(() => {
    const map = mapRef.current
    const campus = campusRef.current
    if (!map?.getSource(CAMPUS_SOURCE)) return
    const zoomedIn = map.getZoom() >= CAMPUS_MIN_ZOOM
    const view = map.getBounds()
    const [[west, south], [east, north]] = CAMPUS_BOUNDS
    const anyInView = view.getWest() < east && view.getEast() > west && view.getSouth() < north && view.getNorth() > south
    // Flatten only once no part of the campus can be seen, so it never vanishes mid-view.
    if (!zoomedIn || !anyInView) {
      if (campus.state !== 'flat') flattenCampus()
      return
    }
    // Rebuild when the clock tower comes into view, so the rise is actually seen.
    if (campus.state === 'flat' && view.contains(TOWER_LNGLAT)) raiseCampus()
  }, [flattenCampus, raiseCampus])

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
    map.on('styleimagemissing', (event) => addMapImage(map, event.id))
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left')
    map.touchZoomRotate.enableRotation()

    map.on('load', () => {
      addMapImages(map)
      // The sky sits right above the map canvas, under every marker added after it.
      const sky = document.createElement('div')
      sky.className = 'cc-sky'
      map.getCanvas().after(sky)
      setSkyEl(sky)
      addCampusLayers(map)
      addTreeLayer(map)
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

      // A ripple lying flat on the ground marks the campus from far away.
      const pulse = document.createElement('div')
      pulse.className = 'cc-campus-pulse'
      pulse.innerHTML = '<span></span><span></span>'
      extraMarkersRef.current.push(
        new maplibregl.Marker({ element: pulse, pitchAlignment: 'map', rotationAlignment: 'map' }).setLngLat(TOWER_LNGLAT).addTo(map),
      )
      const badge = document.createElement('div')
      badge.className = 'cc-marker cc-campus-marker'
      campusMarkerRef.current = new maplibregl.Marker({ element: badge, anchor: 'bottom' }).setLngLat(TOWER_LNGLAT).addTo(map)
      setCampusEl(badge)

      setLoaded(true)
      scheduleSync()
      updateEdge()
      map.flyTo({ ...CAMPUS_REGION_VIEW, duration: 2600, curve: 1.25, essential: true })
      callbacksRef.current.onReady?.()
    })
    map.on('render', scheduleSync)
    map.on('zoom', () => setLabels(map.getZoom() >= 13.6))
    map.on('move', () => {
      if (campusRef.current.spire > 0) updateCampusLift()
      updateEdge()
    })
    map.on('resize', updateEdge)
    map.on('moveend', checkCampus)
    map.on('idle', refreshTrees)
    map.on('click', (event) => {
      // Pins, clusters and the campus tag handle their own taps.
      if (event.originalEvent?.target?.closest?.('.cc-marker')) return
      const onCampus = map.getLayer('cc-campus-ground')
        && map.queryRenderedFeatures(event.point, { layers: CAMPUS_HIT_LAYERS }).length > 0
      if (onCampus) callbacksRef.current.onCampusSelect?.()
      else callbacksRef.current.onBackgroundClick?.()
    })
    map.on('error', (event) => {
      const message = String(event?.error?.message || '')
      if (/webgl/i.test(message)) callbacksRef.current.onFail?.(event.error)
    })

    const markers = markersRef.current
    const campus = campusRef.current
    return () => {
      cancelAnimationFrame(frameRef.current)
      cancelAnimationFrame(campus.frame)
      clearTimeout(campus.timer)
      markers.forEach(({ marker }) => marker.remove())
      markers.clear()
      extraMarkersRef.current.forEach((marker) => marker.remove())
      extraMarkersRef.current = []
      campusMarkerRef.current?.remove()
      campusMarkerRef.current = null
      userMarkerRef.current?.remove()
      map.remove()
      mapRef.current = null
    }
  }, [checkCampus, refreshTrees, scheduleSync, updateCampusLift, updateEdge])

  useEffect(() => {
    const source = mapRef.current?.getSource(SOURCE_ID)
    if (!loaded || !source) return
    source.setData(geojson)
    scheduleSync()
  }, [geojson, loaded, scheduleSync])

  // Stop a slow camera orbit while another tab covers the map.
  useEffect(() => {
    if (hidden) mapRef.current?.stop()
  }, [hidden])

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
    edgeBlockedRef.current = Boolean(selectedId)
    updateEdge()
  }, [selectedId, updateEdge])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !userLocation) return
    if (!userMarkerRef.current) {
      const el = document.createElement('div')
      el.className = 'cc-me'
      el.setAttribute('aria-label', 'You are here')
      el.innerHTML = '<span class="cc-me__ring"></span><span class="cc-me__body">🧑‍🎓</span>'
      // Feet on the spot: the middle of the ring marks where you are.
      userMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, 7] })
        .setLngLat([userLocation.lng, userLocation.lat])
        .addTo(map)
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
    flyToCampus({ bottom = 0 } = {}) {
      const map = mapRef.current
      if (!map?.getSource(CAMPUS_SOURCE)) return
      const campus = campusRef.current
      // Already looking at the campus: glide into place and rebuild it right away.
      const near = map.getZoom() >= CAMPUS_MIN_ZOOM && map.getBounds().contains(TOWER_LNGLAT)
      const duration = reducedMotion() ? 0 : near ? 1300 : 2600
      flattenCampus()
      campus.state = 'flying'
      campus.orbit = true
      const view = { ...CAMPUS_VIEW, padding: { top: 110, bottom, left: 0, right: 0 }, duration, essential: true }
      if (near) map.easeTo(view)
      else map.flyTo({ ...view, curve: 1.42 })
      // Start building while the camera is still settling so the two motions overlap.
      campus.timer = setTimeout(raiseCampus, near ? 120 : Math.max(0, duration - 650))
    },
    flyToUser(location) {
      const map = mapRef.current
      if (!map || !location) return
      map.flyTo({ center: [location.lng, location.lat], zoom: 14.2, pitch: 50, duration: 1400, essential: true })
    },
    resetView() {
      mapRef.current?.flyTo({ ...CAMPUS_REGION_VIEW, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 1500, essential: true })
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
  }), [flattenCampus, raiseCampus])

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
      {/* Rounded game lettering for the flags and name plates on the pins. */}
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lilita+One&display=swap" />
      {skyEl ? createPortal(<MoonSky />, skyEl) : null}
      <button
        ref={edgeRef}
        type="button"
        className="cc-campus-edge"
        data-show="false"
        onClick={(event) => {
          event.stopPropagation()
          callbacksRef.current.onCampusSelect?.()
        }}
        aria-label="Go to the IBS campus"
      >
        <span className="cc-campus-edge__arrow" aria-hidden="true" />
        <span className="cc-campus-edge__icon" aria-hidden="true">🎓</span>
        <small className="cc-campus-edge__km" data-km aria-hidden="true" />
      </button>
      {campusEl
        ? createPortal(<CampusBadge home={myCollegeId === 'icfai'} onOpen={() => callbacksRef.current.onCampusSelect?.()} />, campusEl)
        : null}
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
