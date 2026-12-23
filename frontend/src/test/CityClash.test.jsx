import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CityClashGame from '../components/arcade/games/CityClashGame'
import { getCollegeConfig } from '../colleges/registry'
import { checkInAtPlace, fetchCityState, normalizeCheckIn, normalizeCityState, saveExplorerAlias } from '../services/cityApi'
import { AppStateProvider } from '../store/AppStateProvider'

vi.mock('../services/cityApi', async () => {
  const actual = await vi.importActual('../services/cityApi')
  return { ...actual, fetchCityState: vi.fn(), checkInAtPlace: vi.fn(), saveExplorerAlias: vi.fn() }
})

vi.mock('../components/city/CityMap', async () => {
  const React = await vi.importActual('react')
  const MockMap = React.forwardRef(function MockMap({ places, onSelect, onCampusSelect }, ref) {
    React.useImperativeHandle(ref, () => ({
      flyToPlace: () => {},
      flyToCampus: () => {},
      flyToUser: () => {},
      resetView: () => {},
      clearPadding: () => {},
      celebrate: () => {},
    }))
    return (
      <div data-testid="city-map">
        {places.map((place) => <button key={place.id} type="button" onClick={() => onSelect(place.id)}>pin {place.name}</button>)}
        <button type="button" onClick={onCampusSelect}>open campus</button>
      </div>
    )
  })
  return { default: MockMap }
})

const SESSION = {
  id: '23STU0001',
  rollNumber: '23STU0001',
  name: 'Asha Rao',
  token: 'tok',
  collegeId: 'icfai',
  capabilities: getCollegeConfig('icfai').capabilities,
}

const me = { alias: 'Chai Rider', college_id: 'icfai', is_me: true }
const rival = { alias: 'Haleem Hunter', college_id: 'cmr', is_me: false }

function rawState({ player = true } = {}) {
  return {
    player: player
      ? { alias: 'Chai Rider', college_id: 'icfai', xp: 140, level: 2, level_title: 'Rookie Explorer', level_floor_xp: 100, next_level_xp: 300, ruled: 1, discovered: 2, total_visits: 3, rank: 2 }
      : null,
    places: [
      {
        id: 'cafe-niloufer', name: 'Cafe Niloufer', area: 'Red Hills', category: 'cafe', emoji: '🫖', rarity: 'epic', xp: 25,
        lat: 17.4006, lng: 78.46285, radius_m: 130, blurb: 'Irani chai and Osmania biscuits.', includes: [], distance_from_campus_km: 26.1,
        ruler: { ...rival, visits: 3 }, my_visits: player ? 1 : 0, visited_today: false, first_visit_day: player ? '2026-12-01' : null,
        my_rank: player ? 2 : null, contenders: 2,
        challengers: [{ ...rival, visits: 3, rank: 1 }, ...(player ? [{ ...me, visits: 1, rank: 2 }] : [])],
      },
      {
        id: 'golconda-fort', name: 'Golconda Fort', area: 'Golconda', category: 'heritage', emoji: '🏰', rarity: 'rare', xp: 15,
        lat: 17.38337, lng: 78.4011, radius_m: 450, blurb: 'Climb to the top.', includes: [], distance_from_campus_km: 19.9,
        ruler: null, my_visits: 0, visited_today: false, first_visit_day: null, my_rank: null, contenders: 0, challengers: [],
      },
      {
        id: 'paradise', name: 'Paradise', area: 'Secunderabad', category: 'food', emoji: '🍗', rarity: 'epic', xp: 25,
        lat: 17.4415, lng: 78.48725, radius_m: 150, blurb: 'The famous biryani.', includes: [], distance_from_campus_km: 28.6,
        ruler: player ? { ...me, visits: 2 } : null, my_visits: player ? 2 : 0, visited_today: false, first_visit_day: player ? '2026-12-02' : null,
        my_rank: player ? 1 : null, contenders: player ? 2 : 0,
        challengers: player ? [{ ...me, visits: 2, rank: 1 }, { alias: 'Biryani Baron', college_id: 'icfai', is_me: false, visits: 1, rank: 2 }] : [],
      },
    ],
    leaderboard: {
      players: [
        { ...rival, rank: 1, ruled: 1, xp: 200, level: 2 },
        ...(player ? [{ ...me, rank: 2, ruled: 1, xp: 140, level: 2 }] : []),
      ],
      me: player ? { ...me, rank: 2, ruled: 1, xp: 140, level: 2 } : null,
      colleges: [{ college_id: 'icfai', label: 'IBS / ICFAI', ruled: 1 }, { college_id: 'cmr', label: 'CMR', ruled: 1 }],
      by_college: {
        icfai: {
          label: 'IBS / ICFAI',
          players: player
            ? [{ ...me, rank: 1, ruled: 1, xp: 140, level: 2 }, { alias: 'Biryani Baron', college_id: 'icfai', is_me: false, rank: 2, ruled: 0, xp: 60, level: 1 }]
            : [],
          me: player ? { ...me, rank: 1, ruled: 1, xp: 140, level: 2 } : null,
          total_explorers: player ? 2 : 0,
          ruled: 1,
        },
        cmr: { label: 'CMR', players: [{ ...rival, rank: 1, ruled: 1, xp: 200, level: 2 }], me: null, total_explorers: 1, ruled: 1 },
      },
      total_explorers: player ? 2 : 1,
    },
    quests: player
      ? [
          { id: 'anywhere', title: 'Check in anywhere', detail: 'Any spot on the map counts.', xp: 20, goal: 1, progress: 0, done: false },
          { id: 'cafe', title: 'Café hop', detail: 'Check in at any café.', xp: 30, goal: 1, progress: 0, done: false },
          { id: 'double', title: 'Double stop', detail: 'Check in at 2 different spots today.', xp: 40, goal: 2, progress: 0, done: false },
        ]
      : [],
    lost: [],
    rules: { public_delay_minutes: 60, visits_per_day: 1, day_starts_at: null, pause: { start: '01:00', end: '05:00', active: false, ends_at: null } },
  }
}

function renderGame(session = SESSION) {
  return render(
    <AppStateProvider initialSession={session}>
      <MemoryRouter><CityClashGame /></MemoryRouter>
    </AppStateProvider>,
  )
}

let watchPosition

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  watchPosition = vi.fn((success) => {
    success({ coords: { latitude: 17.4006, longitude: 78.46285, accuracy: 12 } })
    return 7
  })
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { watchPosition, clearWatch: vi.fn() },
  })
  globalThis.requestAnimationFrame = (callback) => setTimeout(() => callback(performance.now()), 0)
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id)
})

afterEach(() => {
  localStorage.clear()
})

describe('City Clash', () => {
  it('onboards a new explorer with a private alias', async () => {
    fetchCityState
      .mockResolvedValueOnce(normalizeCityState(rawState({ player: false })))
      .mockResolvedValue(normalizeCityState(rawState()))
    saveExplorerAlias.mockResolvedValue({ alias: 'Chai Rider' })
    renderGame()

    fireEvent.click(await screen.findByRole('button', { name: "Let's go" }))
    const input = await screen.findByLabelText('Your explorer name')
    expect(input.value).toMatch(/\S+ \S+ \d{2}/)
    expect(screen.getByText(/Never your real name or location/)).toBeInTheDocument()
    fireEvent.change(input, { target: { value: 'Chai Rider' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start exploring' }))

    await waitFor(() => expect(saveExplorerAlias).toHaveBeenCalledWith({ token: 'tok', alias: 'Chai Rider' }))
    expect(await screen.findByRole('button', { name: /Today's quests, 0 of 3 done/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start exploring' })).not.toBeInTheDocument()
  })

  it('shows the throne fight and celebrates a takeover', async () => {
    localStorage.setItem('attend75.city.locationExplained', '1')
    fetchCityState.mockResolvedValue(normalizeCityState(rawState()))
    checkInAtPlace.mockResolvedValue(normalizeCheckIn({
      outcome: 'counted', place_id: 'cafe-niloufer', my_visits: 4, first_visit: false, took_over: true,
      ruler_before: { ...rival, visits: 3 }, ruler_after: { ...me, visits: 4 }, visits_to_take_over: null,
      visit_xp: 25, xp_gained: 75, quests_completed: [{ id: 'cafe', title: 'Café hop', xp: 30 }, { id: 'anywhere', title: 'Check in anywhere', xp: 20 }],
    }))
    renderGame()

    fireEvent.click(await screen.findByRole('button', { name: 'pin Cafe Niloufer' }))
    const sheet = await screen.findByRole('dialog', { name: 'Cafe Niloufer' })
    expect(within(sheet).getByText(/3 more visits to take the throne/)).toBeInTheDocument()
    expect(within(sheet).getAllByText('Haleem Hunter').length).toBeGreaterThan(0)

    fireEvent.click(within(sheet).getByRole('button', { name: /Check in here/ }))
    await waitFor(() => expect(checkInAtPlace).toHaveBeenCalledWith({
      token: 'tok', placeId: 'cafe-niloufer', latitude: 17.4006, longitude: 78.46285, accuracy: 12,
    }))
    const overlay = await screen.findByRole('alertdialog', { name: 'Throne taken at Cafe Niloufer' })
    expect(within(overlay).getByText('THRONE TAKEN!')).toBeInTheDocument()
    expect(within(overlay).getByText('Haleem Hunter')).toBeInTheDocument()
    expect(within(overlay).getByText(/Quest done: Café hop/)).toBeInTheDocument()
  })

  it('explains a failed check-in with the distance and directions', async () => {
    localStorage.setItem('attend75.city.locationExplained', '1')
    fetchCityState.mockResolvedValue(normalizeCityState(rawState()))
    checkInAtPlace.mockResolvedValue(normalizeCheckIn({ outcome: 'too_far', distance_m: 4200, radius_m: 450 }))
    renderGame()

    fireEvent.click(await screen.findByRole('button', { name: 'pin Golconda Fort' }))
    const sheet = await screen.findByRole('dialog', { name: 'Golconda Fort' })
    expect(within(sheet).getByText('No ruler yet')).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: /Check in here/ }))
    expect(await within(sheet).findByText("You're 4.2 km away")).toBeInTheDocument()
    expect(within(sheet).getByRole('link', { name: 'Directions to Golconda Fort' })).toHaveAttribute(
      'href',
      expect.stringContaining('destination=17.38337,78.4011'),
    )
  })

  it('asks before using location and respects "Not now"', async () => {
    fetchCityState.mockResolvedValue(normalizeCityState(rawState()))
    renderGame()

    fireEvent.click(await screen.findByRole('button', { name: 'pin Paradise' }))
    const sheet = await screen.findByRole('dialog', { name: 'Paradise' })
    expect(within(sheet).getByText(/You lead by 1 visit/)).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: /Check in here/ }))
    expect(await screen.findByText("Prove you're there")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    await waitFor(() => expect(screen.queryByText("Prove you're there")).not.toBeInTheDocument())
    expect(watchPosition).not.toHaveBeenCalled()
    expect(checkInAtPlace).not.toHaveBeenCalled()
  })

  it('shows only the student’s own college leaderboard', async () => {
    fetchCityState.mockResolvedValue(normalizeCityState(rawState()))
    renderGame()

    fireEvent.click(await screen.findByRole('button', { name: 'Passport' }))
    expect(await screen.findByText('HYDERABAD PASSPORT')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open your passport' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Golconda Fort, not visited yet' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Paradise, visited 2 days' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '2 of 3 stamps collected' })).toBeInTheDocument()
    expect(screen.getByText('Golconda Fort', { selector: '.cc-heading' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open your passport' }))
    expect(screen.queryByRole('button', { name: 'Open your passport' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Leaders' }))
    expect(await screen.findByText('Top rivalry · IBS / ICFAI')).toBeInTheDocument()
    expect(screen.getByText('You lead by 1 spot.')).toBeInTheDocument()
    expect(screen.getAllByText('Biryani Baron').length).toBeGreaterThan(0)
    expect(screen.queryByText('Haleem Hunter')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'CMR' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh leaderboard' })).toBeInTheDocument()
  })

  it('shows CMR students only the CMR board, with no ICFAI option', async () => {
    fetchCityState.mockResolvedValue(normalizeCityState(rawState()))
    renderGame({ ...SESSION, collegeId: 'cmr' })

    fireEvent.click(await screen.findByRole('button', { name: 'Leaders' }))
    expect(await screen.findByText('Top rivalry · CMR')).toBeInTheDocument()
    expect(screen.getByText('Haleem Hunter holds #1. The #2 seat is open.')).toBeInTheDocument()
    expect(screen.queryByText('Top rivalry · IBS / ICFAI')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.queryByText(/IBS \/ ICFAI explorers/)).not.toBeInTheDocument()
  })

  it('shows the IBS campus as home base and opens nearby spots', async () => {
    fetchCityState.mockResolvedValue(normalizeCityState(rawState()))
    renderGame()

    fireEvent.click(await screen.findByRole('button', { name: 'open campus' }))
    const sheet = await screen.findByRole('dialog', { name: 'IBS Hyderabad campus' })
    expect(within(sheet).getByText('Your home campus')).toBeInTheDocument()
    expect(within(sheet).getByText(/can.t be captured/)).toBeInTheDocument()
    const spots = within(sheet).getAllByRole('button', { name: /km from campus$/ })
    expect(spots.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Golconda Fort, 19.9 km from campus',
      'Cafe Niloufer, 26.1 km from campus',
      'Paradise, 28.6 km from campus',
    ])
    expect(screen.queryByRole('navigation', { name: 'City Clash' })).not.toBeInTheDocument()

    fireEvent.click(spots[0])
    expect(await screen.findByRole('dialog', { name: 'Golconda Fort' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'IBS Hyderabad campus' })).not.toBeInTheDocument())
  })
})
