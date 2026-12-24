/**
 * "Moonlit Quest": a cartoon Hyderabad at night, drawn with MapLibre over
 * OpenFreeMap vector tiles (OpenMapTiles schema). Free, keyless and
 * commercial-use friendly; MapLibre shows the required OpenStreetMap
 * attribution from the tile source.
 *
 * The look keeps only what helps you find a spot: the lakes, parks, main
 * roads and area names. Side streets show only when zoomed in, and street
 * names are left out. Lanterns line the main roads and trees grow in the
 * parks (see mapArt.js).
 */
const SOURCE = 'openmaptiles'
export const MAP_SOURCE = SOURCE
const LINES = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false]
const POLYGONS = ['match', ['geometry-type'], ['MultiPolygon', 'Polygon'], true, false]
const NAME = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']]

const road = (classes) => ['all', LINES, ['match', ['get', 'class'], classes, true, false]]

const width = (stops) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops]
const linear = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops]
const OPEN_WATER = ['all', POLYGONS, ['!=', ['get', 'brunnel'], 'tunnel']]
const MID_ROADS = ['secondary', 'tertiary']
const MAIN_ROADS = ['primary', 'trunk', 'motorway']

export const MOON = {
  land: '#2A3166',
  urban: '#2E366F',
  green: '#1F4A5E',
  water: '#15205A',
  shore: '#4C5BB0',
  rim: '#7F95F0',
  casing: '#1B1F4A',
  minor: '#3A4284',
  mid: '#6E5FB8',
  main: '#FFD27A',
  glow: '#FFB547',
  label: '#C9C2FF',
  halo: '#17143A',
}

export const MAP_BOUNDS = [[77.45, 16.9], [79.2, 17.9]]
// Open over IBS Hyderabad in Donthanpally, not the middle of the city.
export const CAMPUS_REGION_VIEW = { center: [78.21822, 17.42221], zoom: 14.2, pitch: 52, bearing: -28 }
export const INTRO_VIEW = { center: [78.24, 17.40], zoom: 10.2, pitch: 0, bearing: 0 }

export function buildCityStyle() {
  return {
    version: 8,
    name: 'City Clash Moonlit Quest',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      [SOURCE]: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': MOON.land } },
      {
        id: 'landuse-urban', type: 'fill', source: SOURCE, 'source-layer': 'landuse',
        filter: ['all', POLYGONS, ['match', ['get', 'class'], ['residential', 'commercial', 'retail', 'industrial'], true, false]],
        paint: { 'fill-color': MOON.urban, 'fill-opacity': linear(8, 0.5, 13, 1) },
      },
      {
        id: 'landcover-green', type: 'fill', source: SOURCE, 'source-layer': 'landcover',
        filter: ['all', POLYGONS, ['match', ['get', 'class'], ['wood', 'grass', 'scrub', 'farmland'], true, false]],
        paint: { 'fill-color': MOON.green, 'fill-opacity': linear(8, 0.5, 13, 0.85) },
      },
      {
        id: 'park', type: 'fill', source: SOURCE, 'source-layer': 'park', filter: POLYGONS,
        paint: { 'fill-color': MOON.green },
      },
      {
        // Drawn under the water, so only its outer half shows as a pale shore.
        id: 'water-shore', type: 'line', source: SOURCE, 'source-layer': 'water', filter: OPEN_WATER, minzoom: 10,
        layout: { 'line-join': 'round' },
        paint: { 'line-color': MOON.shore, 'line-width': linear(10, 1, 14, 4, 17, 7) },
      },
      {
        id: 'water', type: 'fill', source: SOURCE, 'source-layer': 'water', filter: OPEN_WATER,
        paint: { 'fill-color': MOON.water },
      },
      {
        id: 'water-ripples', type: 'fill', source: SOURCE, 'source-layer': 'water', filter: OPEN_WATER, minzoom: 11,
        paint: { 'fill-pattern': 'cc-ripples' },
      },
      {
        id: 'water-rim', type: 'line', source: SOURCE, 'source-layer': 'water', filter: OPEN_WATER,
        layout: { 'line-join': 'round' },
        paint: { 'line-color': MOON.rim, 'line-width': linear(9, 0.6, 14, 2, 17, 2.6), 'line-offset': linear(9, 0, 14, -2), 'line-opacity': 0.9 },
      },
      {
        id: 'water-glow', type: 'line', source: SOURCE, 'source-layer': 'water', filter: OPEN_WATER, minzoom: 11,
        layout: { 'line-join': 'round' },
        paint: { 'line-color': MOON.rim, 'line-width': linear(11, 3, 14, 9, 17, 14), 'line-offset': linear(11, -1, 14, -6, 17, -9), 'line-blur': 7, 'line-opacity': 0.35 },
      },
      {
        id: 'waterway', type: 'line', source: SOURCE, 'source-layer': 'waterway', filter: LINES,
        paint: { 'line-color': '#2F3E96', 'line-width': linear(9, 0.5, 16, 3) },
      },
      {
        id: 'aeroway', type: 'line', source: SOURCE, 'source-layer': 'aeroway', minzoom: 10,
        filter: ['match', ['get', 'class'], ['runway', 'taxiway'], true, false],
        paint: { 'line-color': '#363F7C', 'line-width': width([10, 1, 16, 24]) },
      },
      {
        id: 'road-minor-case', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 14.8,
        filter: road(['minor', 'service']),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': MOON.casing, 'line-width': width([14.8, 3, 18, 14]) },
      },
      {
        id: 'road-mid-case', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 10,
        filter: road(MID_ROADS),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': MOON.casing, 'line-width': width([10, 1.6, 18, 22]) },
      },
      {
        id: 'road-main-case', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 8,
        filter: road(MAIN_ROADS),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': MOON.casing, 'line-width': width([8, 1.8, 18, 29]) },
      },
      {
        id: 'road-main-glow', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 9,
        filter: road(MAIN_ROADS),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': MOON.glow, 'line-width': width([9, 6, 18, 50]), 'line-blur': 8, 'line-opacity': 0.5 },
      },
      {
        id: 'road-minor', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 14.8,
        filter: road(['minor', 'service']),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': MOON.minor, 'line-width': width([14.8, 1.4, 18, 11]) },
      },
      {
        id: 'road-mid', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 10,
        filter: road(MID_ROADS),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': MOON.mid, 'line-width': width([10, 0.8, 18, 19]) },
      },
      {
        id: 'road-main', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 8,
        filter: road(MAIN_ROADS),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': MOON.main, 'line-width': width([8, 0.8, 18, 26]) },
      },
      {
        id: 'metro', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 10.5,
        filter: road(['transit']),
        layout: { 'line-join': 'round' },
        paint: {
          'line-color': '#38D9FF',
          'line-opacity': 0.5,
          'line-dasharray': [2, 1.5],
          'line-width': linear(10.5, 1, 17, 3),
        },
      },
      {
        id: 'road-lanterns', type: 'symbol', source: SOURCE, 'source-layer': 'transportation', minzoom: 12.5,
        filter: road([...MID_ROADS, ...MAIN_ROADS]),
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': 34,
          'icon-image': 'cc-lamp',
          'icon-size': linear(12.5, 0.6, 16, 1),
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
      {
        // Only up close, so the zoomed-out map stays simple.
        id: 'buildings-3d', type: 'fill-extrusion', source: SOURCE, 'source-layer': 'building', minzoom: 15,
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, '#323A78', 40, '#4B479C'],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': linear(15, 0, 16, 0.8),
        },
      },
      {
        id: 'water-name', type: 'symbol', source: SOURCE, 'source-layer': 'water_name', minzoom: 11,
        filter: ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Italic'], 'text-size': 12.5, 'text-letter-spacing': 0.12, 'text-max-width': 8 },
        paint: { 'text-color': '#9DB0FF', 'text-halo-color': MOON.water, 'text-halo-width': 1.6 },
      },
      {
        id: 'place-neighbourhood', type: 'symbol', source: SOURCE, 'source-layer': 'place', minzoom: 11.5,
        filter: ['match', ['get', 'class'], ['suburb', 'neighbourhood', 'quarter'], true, false],
        layout: {
          'text-field': NAME,
          'text-font': ['Noto Sans Bold'],
          'text-transform': 'uppercase',
          'text-letter-spacing': 0.12,
          'text-size': linear(11.5, 10, 15, 13),
          'text-max-width': 7,
        },
        paint: { 'text-color': MOON.label, 'text-halo-color': MOON.halo, 'text-halo-width': 2, 'text-opacity': 0.92 },
      },
      {
        id: 'place-town', type: 'symbol', source: SOURCE, 'source-layer': 'place', minzoom: 8.5, maxzoom: 13,
        filter: ['match', ['get', 'class'], ['town', 'village'], true, false],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': 10.5, 'text-letter-spacing': 0.12, 'text-transform': 'uppercase' },
        paint: { 'text-color': '#AFA7EC', 'text-halo-color': MOON.halo, 'text-halo-width': 1.8 },
      },
      {
        id: 'place-city', type: 'symbol', source: SOURCE, 'source-layer': 'place', maxzoom: 12,
        filter: ['==', ['get', 'class'], 'city'],
        layout: {
          'text-field': NAME,
          'text-font': ['Noto Sans Bold'],
          'text-transform': 'uppercase',
          'text-letter-spacing': 0.35,
          'text-size': linear(8, 13, 12, 20),
        },
        paint: { 'text-color': '#F3F0FF', 'text-halo-color': '#3B3A8E', 'text-halo-width': 2.2, 'text-opacity': 0.92 },
      },
    ],
  }
}
