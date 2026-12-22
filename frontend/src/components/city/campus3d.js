/**
 * A stylised 3D model of the IBS / ICFAI campus in Donthanpally.
 *
 * The boundary is the campus outline from OpenStreetMap. OpenStreetMap has no
 * building footprints there yet, so the buildings are an illustrated layout
 * inside that boundary: gate avenue, plaza, clock tower, domed library,
 * academic wings, auditorium, hostels, food court and sports ground.
 * Shapes are in metres east (x) and north (y) of the campus centre.
 */
export const CAMPUS = {
  name: 'IBS Hyderabad',
  fullName: 'ICFAI Foundation for Higher Education',
  area: 'Donthanpally, Shankarpally Road',
  center: { lat: 17.42221, lng: 78.21822 },
}

const K_LAT = 111320
const K_LNG = 111320 * Math.cos((CAMPUS.center.lat * Math.PI) / 180)

export function campusPoint(x, y) {
  return [CAMPUS.center.lng + x / K_LNG, CAMPUS.center.lat + y / K_LAT]
}

export const TOWER = { x: 58, y: -59 }
export const TOWER_LNGLAT = campusPoint(TOWER.x, TOWER.y)
export const CAMPUS_VIEW = { center: campusPoint(70, -40), zoom: 16.15, pitch: 62, bearing: -28 }

const BOUNDARY = [
  [-270, -40], [-165, 109], [67, 410], [205, 304], [292, 195], [318, 77], [238, 40],
  [254, -138], [259, -284], [238, -387], [66, -388], [20, -388], [-126, -314], [-270, -40],
]

/** [[west, south], [east, north]] around the whole campus boundary. */
export const CAMPUS_BOUNDS = [
  campusPoint(Math.min(...BOUNDARY.map(([x]) => x)), Math.min(...BOUNDARY.map(([, y]) => y))),
  campusPoint(Math.max(...BOUNDARY.map(([x]) => x)), Math.max(...BOUNDARY.map(([, y]) => y))),
]

const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]
const ellipse = (cx, cy, rx, ry = rx, steps = 28) => Array.from({ length: steps + 1 }, (_, index) => {
  const angle = ((index % steps) / steps) * Math.PI * 2
  return [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]
})

const COLORS = {
  coral: '#FF8A5B',
  coralLight: '#FFAA84',
  gold: '#FFD84D',
  cream: '#FFF1D6',
  lavender: '#9D90E8',
  violet: '#C79BFF',
  mint: '#5EE6A8',
  tree: '#2FBF7F',
  treeDark: '#1F9A63',
  water: '#38D9FF',
}

// [ring, base height, top height, colour]
const SOLIDS = [
  // Gate: two pillars and a beam over the main entrance
  [rect(36, -354, 44, -346), 0, 16, COLORS.gold],
  [rect(72, -354, 80, -346), 0, 16, COLORS.gold],
  [rect(34, -353, 82, -347), 13, 18, COLORS.coral],
  // Plaza fountain
  [ellipse(58, -112, 10), 0, 1.6, COLORS.water],
  [ellipse(58, -112, 2.4, 2.4, 12), 0, 8, '#E9FBFF'],
  // Academic block around a courtyard
  [rect(8, -60, 108, 0), 0, 26, COLORS.coral],
  [rect(-22, -60, 8, 60), 0, 20, COLORS.coralLight],
  [rect(108, -60, 138, 60), 0, 20, COLORS.coralLight],
  [rect(8, 30, 108, 60), 0, 18, COLORS.coral],
  // Clock tower, lantern and spire
  [rect(49, -68, 67, -50), 0, 62, COLORS.gold],
  [rect(53, -64, 63, -54), 62, 72, COLORS.cream],
  [rect(56, -61, 60, -57), 72, 86, COLORS.gold],
  // Library with a stepped dome
  [ellipse(-130, 20, 30), 0, 14, COLORS.cream],
  [ellipse(-130, 20, 27), 14, 19, COLORS.cream],
  [ellipse(-130, 20, 23), 19, 23, '#FFE7B8'],
  [ellipse(-130, 20, 18), 23, 26, '#FFDD95'],
  [ellipse(-130, 20, 12), 26, 28.5, COLORS.gold],
  [ellipse(-130, 20, 6, 6, 16), 28.5, 30, COLORS.gold],
  [ellipse(-130, 20, 1.8, 1.8, 10), 30, 37, COLORS.gold],
  // Auditorium
  [ellipse(190, -10, 38, 26), 0, 17, COLORS.violet],
  [ellipse(190, -10, 29, 19), 17, 21, '#DCC2FF'],
  // Hostels
  [rect(-60, 150, 0, 180), 0, 24, COLORS.lavender],
  [rect(30, 150, 90, 180), 0, 24, COLORS.lavender],
  [rect(-30, 220, 30, 250), 0, 24, COLORS.lavender],
  [rect(60, 220, 120, 250), 0, 24, COLORS.lavender],
  // Food court
  [rect(150, 120, 200, 160), 0, 11, COLORS.mint],
]

const TREES = [
  ...[-320, -295, -270, -245, -220, -195, -170].flatMap((y) => [[34, y], [82, y]]),
  [-175, -20], [-180, 70], [-95, 75], [-85, -25], [-160, -60], [-110, -70],
  [-70, 120], [10, 120], [100, 120], [140, 200], [-10, 290], [80, 300], [150, 260],
  [170, 60], [220, 70], [-40, -120], [-60, -200], [-20, -260], [150, -110], [215, -120],
]

const GROUND = [
  { ring: rect(8, -150, 108, -72), color: '#1F7A54', kind: 'lawn' },
  { ring: rect(8, 0, 108, 30), color: '#1F7A54', kind: 'lawn' },
  { ring: rect(120, -300, 240, -172), color: '#1C6A49', kind: 'field' },
  { ring: ellipse(-130, 20, 52), color: '#1A6447', kind: 'lawn' },
]

function towerDistance(ring) {
  const [sx, sy] = ring.reduce(([ax, ay], [x, y]) => [ax + x, ay + y], [0, 0])
  const cx = sx / ring.length
  const cy = sy / ring.length
  return Math.hypot(cx - TOWER.x, cy - TOWER.y)
}

function polygon(id, ring, properties) {
  return {
    type: 'Feature',
    id,
    properties,
    geometry: { type: 'Polygon', coordinates: [ring.map(([x, y]) => campusPoint(x, y))] },
  }
}

/** 3D solids with a rise delay that ripples out from the clock tower. */
export function campusSolids() {
  const solids = SOLIDS.map(([ring, base, top, color], index) => polygon(index + 1, ring, {
    base,
    height: top,
    color,
    delay: Math.round(towerDistance(ring) * 1.6),
  }))
  const trees = TREES.map(([x, y], index) => polygon(100 + index, ellipse(x, y, 6.5, 6.5, 10), {
    base: 0,
    height: 9 + (index % 4) * 1.8,
    color: index % 3 ? COLORS.tree : COLORS.treeDark,
    delay: 650 + Math.round(Math.hypot(x - TOWER.x, y - TOWER.y) * 1.1),
  }))
  return { type: 'FeatureCollection', features: [...solids, ...trees] }
}

export function campusGround() {
  return {
    type: 'FeatureCollection',
    features: [
      polygon(1, BOUNDARY, { kind: 'campus', color: '#FF8A5B' }),
      ...GROUND.map((item, index) => polygon(index + 2, item.ring, { kind: item.kind, color: item.color })),
    ],
  }
}

/** A light beam above the clock tower: a soft outer glow (id 1) around a bright core (id 2). */
export function campusBeam() {
  return {
    type: 'FeatureCollection',
    features: [
      polygon(1, ellipse(TOWER.x, TOWER.y, 7.5, 7.5, 18), { kind: 'glow', base: 86, height: 420 }),
      polygon(2, ellipse(TOWER.x, TOWER.y, 2.6, 2.6, 12), { kind: 'core', base: 86, height: 460 }),
    ],
  }
}

export function campusTrack() {
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: ellipse(180, -236, 48, 50, 32).map(([x, y]) => campusPoint(x, y)) },
    }],
  }
}

const easeOutBack = (t) => {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
}

export function riseAt(elapsed, delay, duration = 720) {
  const progress = Math.min(1, Math.max(0, (elapsed - delay) / duration))
  return progress === 0 ? 0 : easeOutBack(progress)
}
