import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import CityClashIntro from '../components/arcade/CityClashIntro'
import { buildIntroCards, charminarHeadline } from '../components/arcade/cityIntroCards'

vi.mock('../hooks/useAppStore', () => ({
  default: () => ({ state: { session: { collegeId: 'icfai' }, user: { rollNumber: '23stu0001' } } }),
}))

const GAME = { slug: 'city', title: 'City Clash', description: "Rule Hyderabad's cafés.", badge: 'New · Hyderabad' }

const person = (alias, collegeId, visits, isMe = false) => ({ alias, collegeId, visits, isMe })
const STATE = {
  places: [
    { id: 'irani', name: 'Irani Chai Stop', emoji: '🫖', distanceFromCampusKm: 0.35, myVisits: 9, ruler: person('Ibran', 'icfai', 9, true) },
    { id: 'roastery', name: 'Roastery Café', emoji: '☕', distanceFromCampusKm: 1.2, myVisits: 3, ruler: person('Riya', 'icfai', 4) },
    { id: 'far', name: 'Far Café', emoji: '☕', distanceFromCampusKm: 9, myVisits: 0, ruler: person('Zed', 'icfai', 2) },
    { id: 'biryani', name: 'Biryani House', emoji: '🍛', distanceFromCampusKm: 0.8, myVisits: 0, ruler: null },
    { id: 'charminar', name: 'Charminar & Laad Bazaar', emoji: '🏛', distanceFromCampusKm: 14, myVisits: 0, ruler: person('Riya', 'icfai', 5) },
  ],
}

describe('buildIntroCards', () => {
  it('picks a spot you rule, the nearest rival spot and the nearest open spot', () => {
    const cards = buildIntroCards(STATE)
    expect(cards.map((c) => c.id)).toEqual(['irani', 'roastery', 'biryani'])
    expect(cards[0].status).toBe('👑 YOURS')
    // Riya has 4, you have 3: one more than the ruler means 2 visits
    expect(cards[1].status).toBe('2 VISITS TO TAKE')
    expect(cards[1].sub).toBe('1.2 km from campus · held by Riya')
    expect(cards[2].sub).toBe('800 m from campus · no ruler yet')
  })

  it('falls back to how-to-play cards with no saved state', () => {
    const cards = buildIntroCards(null)
    expect(cards).toHaveLength(3)
    expect(cards.every((c) => c.status === 'HOW TO PLAY')).toBe(true)
  })

  it('fills missing kinds with how-to cards', () => {
    const cards = buildIntroCards({ places: [STATE.places[3]] })
    expect(cards).toHaveLength(3)
    expect(cards[0].id).toBe('biryani')
    expect(cards[1].status).toBe('HOW TO PLAY')
  })
})

describe('charminarHeadline', () => {
  it('names the college that holds Charminar', () => {
    expect(charminarHeadline(STATE, 'x')).toEqual({ text: 'IBS holds Charminar', ruled: true })
  })
  it('says when you rule it or nobody does', () => {
    const mine = { places: [{ id: 'charminar', ruler: person('Me', 'icfai', 3, true) }] }
    expect(charminarHeadline(mine, 'x').text).toBe('You rule Charminar')
    expect(charminarHeadline({ places: [{ id: 'charminar', ruler: null }] }, 'x')).toEqual({ text: 'Charminar is up for grabs', ruled: false })
  })
  it('uses the badge without saved state', () => {
    expect(charminarHeadline(null, 'New · Hyderabad')).toEqual({ text: 'New · Hyderabad', ruled: false })
  })
})

describe('CityClashIntro', () => {
  it('renders saved spots and wires the buttons', () => {
    window.localStorage.setItem('attend75.city.v1:icfai:23STU0001', JSON.stringify(STATE))
    const onPlay = vi.fn()
    const onBack = vi.fn()
    render(<CityClashIntro game={GAME} onPlay={onPlay} onBack={onBack} />)
    expect(screen.getByText('IBS holds Charminar')).toBeTruthy()
    expect(screen.getByText('Roastery Café')).toBeTruthy()
    fireEvent.click(screen.getByText('▶ Start exploring'))
    fireEvent.click(screen.getByLabelText('Back'))
    expect(onPlay).toHaveBeenCalledTimes(1)
    expect(onBack).toHaveBeenCalledTimes(1)
    window.localStorage.clear()
  })

  it('shows how to play for a first-time player', () => {
    window.localStorage.clear()
    render(<CityClashIntro game={GAME} onPlay={() => {}} onBack={() => {}} />)
    expect(screen.getByText('New · Hyderabad')).toBeTruthy()
    expect(screen.getByText('Check in at a spot')).toBeTruthy()
  })
})
