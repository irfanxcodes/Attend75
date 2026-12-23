import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GameLayout from '../components/arcade/GameLayout'
import { getCollegeConfig } from '../colleges/registry'
import { submitScore } from '../services/arcadeApi'
import { AppStateProvider } from '../store/AppStateProvider'

vi.mock('../services/arcadeApi', async () => {
  const actual = await vi.importActual('../services/arcadeApi')
  return { ...actual, submitScore: vi.fn() }
})

vi.mock('../services/advertisementApi', () => ({
  fetchActiveAdvertisement: vi.fn(() => Promise.resolve(null)),
}))

const QUEUE = 'attend75.arcade.scoreQueue'
const SESSION = {
  id: '23STU0001',
  rollNumber: '23STU0001',
  name: 'Asha Rao',
  token: 'tok',
  collegeId: 'icfai',
  capabilities: getCollegeConfig('icfai').capabilities,
}

const saved = (score, rank, best = score) => ({ score, personal_best: best, rank, saved: true })
const failure = (status) => Object.assign(new Error('failed'), { status })
const queue = () => JSON.parse(localStorage.getItem(QUEUE) || '[]')

/** Renders the layout with a stand-in game and returns a getter for the props it receives. */
function renderLayout(gameSlug) {
  let props = null
  const view = render(
    <AppStateProvider initialSession={SESSION}>
      <MemoryRouter>
        <GameLayout gameSlug={gameSlug}>
          {(gameProps) => {
            props = gameProps
            return <div>game</div>
          }}
        </GameLayout>
      </MemoryRouter>
    </AppStateProvider>,
  )
  return { ...view, game: () => props }
}

beforeEach(() => {
  localStorage.clear()
  vi.mocked(submitScore).mockReset()
})

afterEach(() => {
  localStorage.clear()
})

describe('GameLayout score saving', () => {
  it('saves every run of a game that restarts itself, once per run', async () => {
    vi.mocked(submitScore).mockResolvedValueOnce(saved(5, 3)).mockResolvedValueOnce(saved(9, 1))
    const { game } = renderLayout('stack')

    await act(() => game().onGameEnd(5))
    await act(() => game().onGameEnd(5)) // the same run reported twice
    expect(submitScore).toHaveBeenCalledTimes(1)
    expect(game().submission).toEqual(saved(5, 3))

    // The game's own "Play again": the next run reports its score from 0.
    act(() => game().onScoreUpdate(0))
    expect(game().submission).toBeNull()
    await act(() => game().onGameEnd(9))

    expect(submitScore.mock.calls).toEqual([['tok', 'stack', 5], ['tok', 'stack', 9]])
    expect(game().submission).toEqual(saved(9, 1))
  })

  it('saves the next run of an overlay game after Play Again', async () => {
    vi.mocked(submitScore).mockResolvedValueOnce(saved(120, 2)).mockResolvedValueOnce(saved(140, 1))
    const { game } = renderLayout('pacman')

    await act(() => game().onGameEnd(120))
    expect(await screen.findByText('#2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Play Again' }))
    await act(() => game().onGameEnd(140))

    expect(submitScore.mock.calls).toEqual([['tok', 'pacman', 120], ['tok', 'pacman', 140]])
    expect(await screen.findByText('#1')).toBeInTheDocument()
  })

  it('keeps a score that could not be sent and sends it later for the same student only', async () => {
    vi.mocked(submitScore).mockRejectedValueOnce(failure(0))
    const first = renderLayout('flappy')
    await act(() => first.game().onGameEnd(7))
    expect(queue()).toEqual([expect.objectContaining({ gameSlug: 'flappy', score: 7, rollNumber: '23STU0001' })])
    first.unmount()

    const otherStudent = { gameSlug: 'stack', score: 3, rollNumber: '23STU0002', timestamp: Date.now() }
    localStorage.setItem(QUEUE, JSON.stringify([
      ...queue(),
      { gameSlug: 'helix', score: 4, timestamp: Date.now() }, // removed game, no owner
      { gameSlug: 12, timestamp: Date.now() }, // broken entry from the old queue bug
      otherStudent,
    ]))
    vi.mocked(submitScore).mockClear().mockResolvedValue(saved(7, 4))
    renderLayout('stack')

    await waitFor(() => expect(queue()).toEqual([otherStudent]))
    expect(submitScore.mock.calls).toEqual([['tok', 'flappy', 7]])
  })

  it('does not keep a score the server rejected, but keeps one from an expired login', async () => {
    vi.mocked(submitScore).mockRejectedValueOnce(failure(422)).mockRejectedValueOnce(failure(401))
    const { game } = renderLayout('snake')

    await act(() => game().onGameEnd(9999))
    expect(queue()).toEqual([])
    act(() => game().onScoreUpdate(1))
    await act(() => game().onGameEnd(12))

    expect(queue()).toEqual([expect.objectContaining({ gameSlug: 'snake', score: 12, rollNumber: '23STU0001' })])
  })
})
