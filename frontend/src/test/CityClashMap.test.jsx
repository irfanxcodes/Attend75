import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PlacePin } from '../components/city/MapPins'
import { CAMPUS_REGION_VIEW } from '../components/city/mapStyle'
import { CAMPUS } from '../components/city/campus3d'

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
      ruler: { alias: 'Haleem Hunter', collegeId: 'cmr', isMe: false, visits: 3 },
    })
    expect(screen.getByText('Haleem Hunter')).toBeInTheDocument()
    expect(screen.getByText('3 visits to take')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /ruled by Haleem Hunter, 3 visits, 3 visits to take over/ })).toBeInTheDocument()
  })
})