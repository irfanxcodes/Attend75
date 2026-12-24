/**
 * Moonlit Quest map art: small images painted on a canvas for MapLibre
 * (road lanterns, lake ripples, trees) and the tree placement for parks.
 */

const PAINTERS = {
  // A warm lantern glow dropped along the main roads.
  'cc-lamp': [18, 18, (g) => {
    const glow = g.createRadialGradient(9, 9, 0, 9, 9, 9)
    glow.addColorStop(0, 'rgba(255,250,215,1)')
    glow.addColorStop(0.3, 'rgba(255,214,120,.95)')
    glow.addColorStop(1, 'rgba(255,170,60,0)')
    g.fillStyle = glow
    g.fillRect(0, 0, 18, 18)
  }],
  // Moonlight glinting on the lake, tiled over the water.
  'cc-ripples': [48, 48, (g) => {
    g.strokeStyle = 'rgba(150,170,255,.35)'
    g.lineWidth = 1.5
    g.lineCap = 'round'
    for (const [x, y, w] of [[6, 10, 8], [28, 26, 10], [12, 40, 6]]) {
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x + w, y)
      g.stroke()
    }
    g.fillStyle = 'rgba(255,250,220,.6)'
    g.fillRect(40, 8, 1.5, 1.5)
  }],
  'cc-tree': [36, 46, (g) => paintTree(g, 'round')],
  'cc-pine': [36, 46, (g) => paintTree(g, 'pine')],
}

const TREE = { leaf: '#1F4F66', shade: '#163A52', hi: '#4F92B5', trunk: '#2C2546', outline: '#0F1530', pineLeaf: '#1D5A63', pineShade: '#153F4C' }

function circles(g, list, grow = 0, dx = 0, dy = 0, k = 1) {
  g.beginPath()
  for (const [x, y, r] of list) {
    g.moveTo(x + dx + r * k + grow, y + dy)
    g.arc(x + dx, y + dy, r * k + grow, 0, Math.PI * 2)
  }
}

function paintTree(g, kind) {
  g.fillStyle = 'rgba(8,10,30,.35)'
  g.beginPath()
  g.ellipse(18, 42.5, 10, 3, 0, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = TREE.outline
  g.fillRect(13.4, 28, 9.2, 15.6)
  g.fillStyle = TREE.trunk
  g.fillRect(15, 28, 6, 14)
  if (kind === 'pine') {
    const tiers = [[17, 14, 15], [9, 12, 15], [2, 9, 14]]
    const tri = (y, w, h) => {
      g.beginPath()
      g.moveTo(18, y)
      g.lineTo(18 + w, y + h)
      g.lineTo(18 - w, y + h)
      g.closePath()
    }
    g.lineJoin = 'round'
    g.lineWidth = 3.2
    g.strokeStyle = TREE.outline
    for (const [y, w, h] of tiers) {
      tri(y, w, h)
      g.stroke()
    }
    for (const [y, w, h] of tiers) {
      g.fillStyle = TREE.pineLeaf
      tri(y, w, h)
      g.fill()
      g.fillStyle = TREE.pineShade
      g.beginPath()
      g.moveTo(18, y)
      g.lineTo(18 + w, y + h)
      g.lineTo(18, y + h)
      g.fill()
    }
    return
  }
  const puffs = [[11, 22, 8.5], [25, 22, 8.5], [18, 13, 10.5]]
  g.fillStyle = TREE.outline
  circles(g, puffs, 1.6)
  g.fill()
  g.fillStyle = TREE.shade
  circles(g, puffs)
  g.fill()
  g.save()
  circles(g, puffs)
  g.clip()
  g.fillStyle = TREE.leaf
  circles(g, puffs, 0, -1.6, -2.6, 0.92)
  g.fill()
  // Moonlight catching the top-left of the canopy.
  g.globalAlpha = 0.85
  g.fillStyle = TREE.hi
  circles(g, [[14, 9, 3.6], [8, 19, 2.4]])
  g.fill()
  g.restore()
}

function paint(id) {
  const spec = PAINTERS[id]
  if (!spec || typeof document === 'undefined') return null
  const [width, height, draw] = spec
  const canvas = document.createElement('canvas')
  canvas.width = width * 2
  canvas.height = height * 2
  const g = canvas.getContext?.('2d')
  if (!g) return null
  g.scale(2, 2)
  draw(g)
  return g.getImageData(0, 0, canvas.width, canvas.height)
}

export const MAP_IMAGE_IDS = Object.keys(PAINTERS)

/** Adds one painted image (or all of them) to the map if it is missing. */
export function addMapImage(map, id) {
  if (!PAINTERS[id] || map.hasImage(id)) return
  const image = paint(id)
  if (image) map.addImage(id, image, { pixelRatio: 2 })
}

export function addMapImages(map) {
  for (const id of MAP_IMAGE_IDS) addMapImage(map, id)
}

// ── Trees ──────────────────────────────────────────────────────────────────
// Trees sit on a fixed grid of candidate spots in real-world coordinates, each
// nudged by a hash of its cell. A spot gets a tree when it falls inside a park
// or wood, so trees never jump around as tiles reload at other zoom levels.

export const TREE_CELL_DEG = 0.00062 // about 66 m

function hash(ix, iy, salt) {
  let h = (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(salt, 83492791)) >>> 0
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

function inRing(x, y, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function polygonsOf(feature) {
  const geometry = feature?.geometry
  if (geometry?.type === 'Polygon') return [geometry.coordinates]
  if (geometry?.type === 'MultiPolygon') return geometry.coordinates
  return []
}

/**
 * Tree points for the green areas in `features` within `bounds`
 * ([[west, south], [east, north]]), skipping any `exclude` boxes.
 */
export function treePoints(features, bounds, { exclude = [], limit = 2600, cell = TREE_CELL_DEG, maxChecks = 80000 } = {}) {
  const [[west, south], [east, north]] = bounds
  const shapes = []
  for (const feature of features) {
    for (const polygon of polygonsOf(feature)) {
      const outer = polygon[0]
      if (!outer?.length) continue
      let x0 = Infinity
      let y0 = Infinity
      let x1 = -Infinity
      let y1 = -Infinity
      for (const [x, y] of outer) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
      if (x1 < west || x0 > east || y1 < south || y0 > north) continue
      shapes.push({ polygon, box: [x0, y0, x1, y1] })
    }
  }
  const out = []
  const seen = new Set()
  let checks = 0
  for (const { polygon, box } of shapes) {
    const ix0 = Math.floor(Math.max(box[0], west) / cell)
    const ix1 = Math.floor(Math.min(box[2], east) / cell)
    const iy0 = Math.floor(Math.max(box[1], south) / cell)
    const iy1 = Math.floor(Math.min(box[3], north) / cell)
    for (let ix = ix0; ix <= ix1; ix += 1) {
      for (let iy = iy0; iy <= iy1; iy += 1) {
        const key = `${ix}:${iy}`
        if (seen.has(key)) continue
        checks += 1
        if (checks > maxChecks) return { type: 'FeatureCollection', features: out }
        const x = (ix + 0.15 + hash(ix, iy, 1) * 0.7) * cell
        const y = (iy + 0.15 + hash(ix, iy, 2) * 0.7) * cell
        if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) continue
        if (!inRing(x, y, polygon[0])) continue
        if (polygon.slice(1).some((hole) => inRing(x, y, hole))) continue
        if (exclude.some(([[ex0, ey0], [ex1, ey1]]) => x >= ex0 && x <= ex1 && y >= ey0 && y <= ey1)) continue
        seen.add(key)
        out.push({
          type: 'Feature',
          properties: { icon: hash(ix, iy, 3) < 0.3 ? 'cc-pine' : 'cc-tree' },
          geometry: { type: 'Point', coordinates: [x, y] },
        })
        if (out.length >= limit) return { type: 'FeatureCollection', features: out }
      }
    }
  }
  return { type: 'FeatureCollection', features: out }
}
