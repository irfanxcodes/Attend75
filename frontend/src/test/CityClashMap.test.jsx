import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PlacePin } from '../components/city/MapPins'
import { CAMPUS_REGION_VIEW, buildCityStyle } from '../components/city/mapStyle'
import { CAMPUS } from '../components/city/campus3d'
import { MAP_IMAGE_IDS, treePoints } from '../components/city/mapArt'
import MoonSky from '../components/city/MoonSky'

const basePlace = {
  id: 'cafe-niloufer',
  name: 'Cafe Niloufer',
  category: 'cafe',
  emoji: '🫖',
  myVisits: 1,
  visitedToday: false,
}

function renderPin(place) {
  return render(
    <PlacePin place={place} myCollegeId="icfai" selected={false} dimmed={false} onSelect={vi.fn()} />,
  )
}

describe('City Clash map', () => {
  it('opens over the IBS Hyderabad campus region', () => {
    expect(CAMPUS_REGION_VIEW.center).toEqual([CAMPUS.center.lng, CAMPUS.center.lat])
    expect(CAMPUS_REGION_VIEW.zoom).toBeGreaterThan(13)
  })

  it('replaces the emoji pointer with the ruler’s flag and username', () => {
    const { container } = renderPin({
      ...basePlace,
      myVisits: 4,
      ruler: { alias: 'Chai Rider', collegeId: 'icfai', isMe: true, visits: 4 },
    })
    expect(screen.getByText('Chai Rider')).toBeInTheDocument()
    expect(screen.getByText('Your turf · 4 visits')).toBeInTheDocument()
    expect(screen.queryByText('👑')).not.toBeInTheDocument()
    expect(container.querySelector('.cc-pin__body')).toBeNull()
    expect(container.querySelector('.cc-flag__pennant')).not.toBeNull()
    expect(screen.getByRole('button', { name: /your territory, 4 visits/ })).toBeInTheDocument()
  })

  it('shows rivals who rules a spot and how many visits a takeover needs', () => {
    renderPin({
      ...basePlace,
      ruler: { alias: 'Haleem Hunter', collegeId: 'icfai', isMe: false, visits: 3 },
    })
    expect(screen.getByText('Haleem Hunter')).toBeInTheDocument()
    expect(screen.getByText('3 visits to take')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /ruled by Haleem Hunter, 3 visits, 3 visits to take over/ })).toBeInTheDocument()
  })

  it('opens open spots as a gem showing the place emoji', () => {
    const { container } = renderPin({ ...basePlace, ruler: null })
    expect(container.querySelector('.cc-gem')).not.toBeNull()
    expect(container.querySelector('.cc-tower')).toBeNull()
    expect(screen.getByText('🫖')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cafe Niloufer, unclaimed' })).toBeInTheDocument()
  })

  it('draws ruled spots as a tower with the place emoji on it', () => {
    const { container } = renderPin({
      ...basePlace,
      ruler: { alias: 'Haleem Hunter', collegeId: 'icfai', isMe: false, visits: 3 },
    })
    expect(container.querySelector('.cc-tower')).not.toBeNull()
    expect(container.querySelector('.cc-pin').getAttribute('data-state')).toBe('ally')
    expect(screen.getByText('🫖')).toBeInTheDocument()
  })
})

describe('Moonlit Quest map style', () => {
  const style = buildCityStyle()
  const layer = (id) => style.layers.find((item) => item.id === id)

  it('lines the main roads with lanterns and keeps street names off', () => {
    expect(layer('road-lanterns').layout['icon-image']).toBe('cc-lamp')
    expect(layer('road-name')).toBeUndefined()
    expect(style.layers.some((item) => item['source-layer'] === 'transportation_name')).toBe(false)
  })

  it('only uses images the map paints itself', () => {
    const used = style.layers.flatMap((item) => [item.layout?.['icon-image'], item.paint?.['fill-pattern']]).filter(Boolean)
    expect(used.length).toBeGreaterThan(0)
    for (const id of used) expect(MAP_IMAGE_IDS).toContain(id)
  })

  it('keeps a plain water colour under the ripples and the 3D layer the campus sits under', () => {
    expect(layer('water').paint['fill-color']).toMatch(/^#/)
    expect(style.layers.indexOf(layer('water'))).toBeLessThan(style.layers.indexOf(layer('water-ripples')))
    expect(layer('buildings-3d').type).toBe('fill-extrusion')
  })
})

describe('park trees', () => {
  const square = (x0, y0, x1, y1, holes = []) => ({
    type: 'Feature',
    properties: { class: 'wood' },
    geometry: { type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]], ...holes] },
  })
  const park = square(78.47, 17.41, 78.48, 17.42)
  const view = [[78.46, 17.40], [78.49, 17.43]]

  it('plants the same trees every time, all inside the park', () => {
    const first = treePoints([park], view)
    const again = treePoints([park], view)
    expect(first.features.length).toBeGreaterThan(50)
    expect(again).toEqual(first)
    for (const tree of first.features) {
      const [x, y] = tree.geometry.coordinates
      expect(x).toBeGreaterThanOrEqual(78.47)
      expect(x).toBeLessThanOrEqual(78.48)
      expect(y).toBeGreaterThanOrEqual(17.41)
      expect(y).toBeLessThanOrEqual(17.42)
      expect(['cc-tree', 'cc-pine']).toContain(tree.properties.icon)
    }
  })

  it('keeps trees that are in view when the view moves', () => {
    const wide = treePoints([park], view).features.map((tree) => tree.geometry.coordinates.join())
    const shifted = treePoints([park], [[78.475, 17.40], [78.50, 17.43]]).features.map((tree) => tree.geometry.coordinates.join())
    expect(shifted.length).toBeGreaterThan(0)
    for (const spot of shifted) expect(wide).toContain(spot)
  })

  it('leaves holes, excluded areas and the space outside the view empty', () => {
    const hole = [[78.472, 17.412], [78.478, 17.412], [78.478, 17.418], [78.472, 17.418], [78.472, 17.412]]
    const trees = treePoints([square(78.47, 17.41, 78.48, 17.42, [hole])], view, { exclude: [[[78.47, 17.41], [78.475, 17.42]]] })
    expect(trees.features.length).toBeGreaterThan(0)
    for (const tree of trees.features) {
      const [x, y] = tree.geometry.coordinates
      expect(x).toBeGreaterThan(78.475)
      expect(x > 78.472 && x < 78.478 && y > 17.412 && y < 17.418).toBe(false)
    }
    expect(treePoints([park], [[78.30, 17.30], [78.31, 17.31]]).features).toHaveLength(0)
    expect(treePoints([park], view, { limit: 5 }).features).toHaveLength(5)
  })
})

describe('Moonlit sky', () => {
  it('is decorative only, with a moon, stars and drifting clouds', () => {
    const { container } = render(<MoonSky />)
    const sky = container.firstChild
    expect(sky.getAttribute('aria-hidden')).toBe('true')
    expect(sky.querySelector('.cc-moon')).not.toBeNull()
    expect(sky.querySelectorAll('.cc-star').length).toBeGreaterThan(10)
    expect(sky.querySelectorAll('.cc-cloud')).toHaveLength(3)
  })
})
