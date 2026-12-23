/**
 * "Hyderabad at night" MapLibre style over OpenFreeMap vector tiles
 * (OpenMapTiles schema). Free, keyless and commercial-use friendly; MapLibre
 * shows the required OpenStreetMap attribution from the tile source.
 */
const SOURCE = 'openmaptiles'
const LINES = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false]
const POLYGONS = ['match', ['geometry-type'], ['MultiPolygon', 'Polygon'], true, false]
const NAME = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']]

const road = (classes) => ['all', LINES, ['match', ['get', 'class'], classes, true, false]]

const width = (stops) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops]

export const MAP_BOUNDS = [[77.45, 16.9], [79.2, 17.9]]
// Open over IBS Hyderabad in Donthanpally, not the middle of the city.
export const CAMPUS_REGION_VIEW = { center: [78.21822, 17.42221], zoom: 14.2, pitch: 52, bearing: -28 }
export const INTRO_VIEW = { center: [78.24, 17.40], zoom: 10.2, pitch: 0, bearing: 0 }

export function buildCityStyle() {
  return {
    version: 8,
    name: 'City Clash Night',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      [SOURCE]: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#140F2E' } },
      {
        id: 'landuse-urban', type: 'fill', source: SOURCE, 'source-layer': 'landuse',
        filter: ['all', POLYGONS, ['match', ['get', 'class'], ['residential', 'commercial', 'retail', 'industrial'], true, false]],
        paint: { 'fill-color': '#1A1439', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 8, 0.4, 13, 0.85] },
      },
      {
        id: 'landcover-green', type: 'fill', source: SOURCE, 'source-layer': 'landcover',
        filter: ['all', POLYGONS, ['match', ['get', 'class'], ['wood', 'grass', 'scrub', 'farmland'], true, false]],
        paint: { 'fill-color': '#12302E', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 8, 0.35, 13, 0.6] },
      },
      {
        id: 'park', type: 'fill', source: SOURCE, 'source-layer': 'park', filter: POLYGONS,
        paint: { 'fill-color': '#103A31', 'fill-opacity': 0.7 },
      },
      {
        id: 'water', type: 'fill', source: SOURCE, 'source-layer': 'water',
        filter: ['all', POLYGONS, ['!=', ['get', 'brunnel'], 'tunnel']],
        paint: { 'fill-color': '#1A2A74' },
      },
      {
        id: 'water-glow', type: 'line', source: SOURCE, 'source-layer': 'water', filter: POLYGONS,
        paint: {
          'line-color': '#4C6BFF',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.6, 16, 2.4],
          'line-blur': 1.2,
          'line-opacity': 0.6,
        },
      },
      {
        id: 'waterway', type: 'line', source: SOURCE, 'source-layer': 'waterway', filter: LINES,
        paint: { 'line-color': '#2A3D9E', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 16, 3] },
      },
      {
        id: 'aeroway', type: 'line', source: SOURCE, 'source-layer': 'aeroway', minzoom: 10,
        filter: ['match', ['get', 'class'], ['runway', 'taxiway'], true, false],
        paint: { 'line-color': '#2B2458', 'line-width': width([10, 1, 16, 24]) },
      },
      {
        id: 'road-minor', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 12,
        filter: road(['minor', 'service', 'track']),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#251E4C', 'line-width': width([12, 0.4, 18, 10]) },
      },
      {
        id: 'road-secondary', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 10,
        filter: road(['secondary', 'tertiary']),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#342A69', 'line-width': width([10, 0.5, 18, 16]) },
      },
      {
        id: 'road-primary-glow', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 9,
        filter: road(['primary', 'trunk']),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#8D7BFF', 'line-opacity': 0.18, 'line-blur': 3, 'line-width': width([9, 3, 18, 34]) },
      },
      {
        id: 'road-primary', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 8,
        filter: road(['primary', 'trunk']),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#5A4AA8', 'line-width': width([8, 0.6, 18, 18]) },
      },
      {
        id: 'road-motorway-glow', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 7,
        filter: road(['motorway']),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#FF8A5B', 'line-opacity': 0.28, 'line-blur': 4, 'line-width': width([7, 4, 18, 40]) },
      },
      {
        id: 'road-motorway', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 7,
        filter: road(['motorway']),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#FF9D74', 'line-opacity': 0.9, 'line-width': width([7, 0.8, 18, 16]) },
      },
      {
        id: 'metro', type: 'line', source: SOURCE, 'source-layer': 'transportation', minzoom: 10.5,
        filter: road(['transit']),
        layout: { 'line-join': 'round' },
        paint: {
          'line-color': '#38D9FF',
          'line-opacity': 0.75,
          'line-dasharray': [2, 1.5],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10.5, 1, 17, 3],
        },
      },
      {
        id: 'buildings-3d', type: 'fill-extrusion', source: SOURCE, 'source-layer': 'building', minzoom: 14,
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, '#231C4A', 40, '#3A2F7A'],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, 0.82],
        },
      },
      {
        id: 'water-name', type: 'symbol', source: SOURCE, 'source-layer': 'water_name', minzoom: 11,
        filter: ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Italic'], 'text-size': 12, 'text-letter-spacing': 0.12, 'text-max-width': 8 },
        paint: { 'text-color': '#7D93FF', 'text-halo-color': '#140F2E', 'text-halo-width': 1.4 },
      },
      {
        id: 'road-name', type: 'symbol', source: SOURCE, 'source-layer': 'transportation_name', minzoom: 14,
        filter: ['match', ['get', 'class'], ['primary', 'secondary', 'tertiary', 'trunk'], true, false],
        layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 11 },
        paint: { 'text-color': '#7F77AE', 'text-halo-color': '#140F2E', 'text-halo-width': 1.2 },
      },
      {
        id: 'place-neighbourhood', type: 'symbol', source: SOURCE, 'source-layer': 'place', minzoom: 11.5,
        filter: ['match', ['get', 'class'], ['suburb', 'neighbourhood', 'quarter'], true, false],
        layout: {
          'text-field': NAME,
          'text-font': ['Noto Sans Bold'],
          'text-transform': 'uppercase',
          'text-letter-spacing': 0.18,
          'text-size': ['interpolate', ['linear'], ['zoom'], 11.5, 9, 15, 12],
          'text-max-width': 7,
        },
        paint: { 'text-color': '#8F86C4', 'text-halo-color': '#140F2E', 'text-halo-width': 1.4, 'text-opacity': 0.85 },
      },
      {
        id: 'place-town', type: 'symbol', source: SOURCE, 'source-layer': 'place', minzoom: 8.5, maxzoom: 13,
        filter: ['match', ['get', 'class'], ['town', 'village'], true, false],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': 10, 'text-letter-spacing': 0.12, 'text-transform': 'uppercase' },
        paint: { 'text-color': '#8079B0', 'text-halo-color': '#140F2E', 'text-halo-width': 1.2 },
      },
      {
        id: 'place-city', type: 'symbol', source: SOURCE, 'source-layer': 'place', maxzoom: 12,
        filter: ['==', ['get', 'class'], 'city'],
        layout: {
          'text-field': NAME,
          'text-font': ['Noto Sans Bold'],
          'text-transform': 'uppercase',
          'text-letter-spacing': 0.35,
          'text-size': ['interpolate', ['linear'], ['zoom'], 8, 13, 12, 20],
        },
        paint: { 'text-color': '#EDE8FF', 'text-halo-color': '#3A2F7A', 'text-halo-width': 2, 'text-opacity': 0.9 },
      },
    ],
  }
}
