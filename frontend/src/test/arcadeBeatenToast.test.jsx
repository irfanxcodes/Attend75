import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({
  user: { authProvider: 'guest', rollNumber: '24FMUCHH014059' },
  session: { token: 'tok', collegeId: 'icfai' },
}))
vi.mock('../hooks/useAppStore', () => ({
  default: () => ({ state: { session: store.session, user: store.user } }),
}))
const arcade = vi.hoisted(() => ({ getBeatenScores: vi.fn() }))
vi.mock('../services/arcadeApi', () => arcade)
const circle = vi.hoisted(() => ({ getCircleStatus: vi.fn() }))
vi.mock('../services/circleApi', () => circle)

import ArcadeBeatenToast, { BEATEN_TOAST_MS } from '../components/arcade/ArcadeBeatenToast'
import CircleEdgeTab from '../components/circle/CircleEdgeTab'
import { GAME_TITLES } from '../components/arcade/gameTitles'
import { REQUEST_TOAST_MS } from '../components/circle/CircleRequestToast'
import { __resetTopBannerSlot, TOP_BANNER_GAP_MS } from '../pwa/topBannerSlot'

const SEEN = 'attend75.arcade.beatenSeen.icfai.24FMUCHH014059'

const pass = (game, byName, at, extra = {}) => ({
  game, by_name: byName, by_score: 45, others: 0, your_best: 42, your_rank: 3, at, ...extra,
})

function renderAt(path = '/app/dashboard', { withCircle = false } = {}) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      {withCircle ? <CircleEdgeTab /> : null}
      <ArcadeBeatenToast />
      <Routes>
        <Route path="/app/arcade/:game" element={<p>game page</p>} />
        <Route path="*" element={<p>other page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Arcade "beaten" banner', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('attend75.walkthrough.completed', 'true')
    store.user = { authProvider: 'guest', rollNumber: '24FMUCHH014059' }
    store.session = { token: 'tok', collegeId: 'icfai' }
    arcade.getBeatenScores.mockReset()
    circle.getCircleStatus.mockReset()
    circle.getCircleStatus.mockResolvedValue({ incomingRequests: 0, latestRequest: null })
    __resetTopBannerSlot()
  })

  it('says who beat which best, with the scores and your new rank, and opens the game', async () => {
    arcade.getBeatenScores.mockResolvedValue([pass('flappy', 'Bilal Khan', '2026-12-28T09:00:00+00:00')])
    renderAt()
    expect(await screen.findByText('Bilal Khan beat your Flappy Bird best')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/45 vs your 42 · You.re #3 now/)
    fireEvent.click(screen.getByText('Play'))
    expect(await screen.findByText('game page')).toBeInTheDocument()
  })

  it('counts the others who passed and mentions other games', async () => {
    arcade.getBeatenScores.mockResolvedValue([
      pass('geodash', 'Chitra', '2026-12-28T10:00:00+00:00', { others: 2 }),
      pass('stack', 'Dev', '2026-12-28T08:00:00+00:00'),
    ])
    renderAt()
    expect(await screen.findByText('Chitra and 2 others beat your Geometry Dash best')).toBeInTheDocument()
    expect(screen.getByText('Also passed in Stack Tower')).toBeInTheDocument()
  })

  it('names nobody when the player has no name, and skips unknown games', async () => {
    arcade.getBeatenScores.mockResolvedValue([
      pass('helix', 'Old Game', '2026-12-28T11:00:00+00:00'),
      pass('snake', null, '2026-12-28T10:00:00+00:00'),
    ])
    renderAt()
    expect(await screen.findByText('Someone beat your Snake best')).toBeInTheDocument()
    expect(screen.queryByText(/Also passed/)).toBeNull()
  })

  it('shows each pass once on this device and asks only for newer ones', async () => {
    arcade.getBeatenScores.mockResolvedValue([pass('flappy', 'Bilal', '2026-12-28T09:00:00+00:00')])
    const first = renderAt()
    expect(await screen.findByText(/Bilal beat/)).toBeInTheDocument()
    expect(arcade.getBeatenScores).toHaveBeenLastCalledWith('tok', null)
    expect(Number(localStorage.getItem(SEEN))).toBe(Date.parse('2026-12-28T09:00:00+00:00'))
    first.unmount()

    renderAt()
    await waitFor(() => expect(arcade.getBeatenScores).toHaveBeenCalledTimes(2))
    expect(arcade.getBeatenScores).toHaveBeenLastCalledWith('tok', Date.parse('2026-12-28T09:00:00+00:00'))
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(screen.queryByText(/Bilal beat/)).toBeNull()

    arcade.getBeatenScores.mockResolvedValue([pass('pacman', 'Esha', '2026-12-28T12:00:00+00:00')])
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(await screen.findByText('Esha beat your Pac-Man best')).toBeInTheDocument()
  })

  it('dismisses with × and leaves on its own after a few seconds', async () => {
    arcade.getBeatenScores.mockResolvedValue([pass('flappy', 'Bilal', '2026-12-28T09:00:00+00:00')])
    renderAt()
    expect(await screen.findByText(/Bilal beat/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    await waitFor(() => expect(screen.queryByText(/Bilal beat/)).toBeNull())

    arcade.getBeatenScores.mockResolvedValue([pass('stack', 'Dev', '2026-12-28T13:00:00+00:00')])
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      act(() => { document.dispatchEvent(new Event('visibilitychange')) })
      expect(await screen.findByText(/Dev beat/)).toBeInTheDocument()
      await act(async () => { await vi.advanceTimersByTimeAsync(BEATEN_TOAST_MS + 500) })
      await waitFor(() => expect(screen.queryByText(/Dev beat/)).toBeNull())
    } finally {
      vi.useRealTimers()
    }
  })

  it('waits until the first-run tour is done', async () => {
    localStorage.removeItem('attend75.walkthrough.completed')
    arcade.getBeatenScores.mockResolvedValue([pass('flappy', 'Bilal', '2026-12-28T09:00:00+00:00')])
    renderAt()
    await waitFor(() => expect(arcade.getBeatenScores).toHaveBeenCalled())
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(screen.queryByText(/Bilal beat/)).toBeNull()
    expect(localStorage.getItem(SEEN)).toBeNull()
  })

  it('does not ask for demo visitors or colleges without the Arcade', async () => {
    store.user = { authProvider: 'demo', rollNumber: 'DEMO' }
    const demo = renderAt()
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    demo.unmount()
    store.user = { authProvider: 'guest', rollNumber: '24FMUCHH014059' }
    store.session = { token: 'tok', collegeId: 'icfai', capabilities: { arcade: false } }
    renderAt()
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(arcade.getBeatenScores).not.toHaveBeenCalled()
  })

  it('takes turns with the Friend Circle banner instead of stacking on it', async () => {
    circle.getCircleStatus.mockResolvedValue({
      incomingRequests: 1, latestRequest: { rollNumber: 'X1', name: 'Asha', sentAt: '2026-12-28T09:30:00.000Z' },
    })
    arcade.getBeatenScores.mockResolvedValue([pass('flappy', 'Bilal', '2026-12-28T09:00:00+00:00')])
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      renderAt('/app/dashboard', { withCircle: true })
      await act(async () => { await vi.advanceTimersByTimeAsync(100) })
      const circleUp = screen.queryByText(/Asha wants/) !== null
      const arcadeUp = screen.queryByText(/Bilal beat/) !== null
      expect(circleUp !== arcadeUp).toBe(true) // exactly one at a time
      const firstDuration = circleUp ? REQUEST_TOAST_MS : BEATEN_TOAST_MS
      await act(async () => { await vi.advanceTimersByTimeAsync(firstDuration + TOP_BANNER_GAP_MS + 600) })
      if (circleUp) expect(await screen.findByText(/Bilal beat/)).toBeInTheDocument()
      else expect(await screen.findByText(/Asha wants/)).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Arcade game titles', () => {
  it('match the games in the Arcade', async () => {
    const { default: gameRegistry } = await import('../components/arcade/gameRegistry')
    const scored = Object.values(gameRegistry).filter((game) => game.leaderboard !== false)
    expect(Object.keys(GAME_TITLES).sort()).toEqual(scored.map((game) => game.slug).sort())
    for (const game of scored) expect(GAME_TITLES[game.slug]).toBe(game.title)
  })
})
