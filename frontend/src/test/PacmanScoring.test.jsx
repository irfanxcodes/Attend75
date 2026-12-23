import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PacmanGame from '../components/arcade/games/PacmanGame'
import { afterLifeLost, afterMazeCleared, newGame, startingPositions } from '../components/arcade/games/pacmanRounds'

describe('Pac-Man rounds', () => {
  const maze = (dots) => ({ M: [['#']], D: [dots], left: dots.filter(Boolean).length })

  it('starts a game with 3 lives, level 1 and the starting score', () => {
    expect(newGame(maze(['.', 'o']), 500)).toMatchObject({ score: 500, lives: 3, level: 1, left: 2 })
  })

  it('keeps the maze, score, lives left and level when a life is lost', () => {
    const playing = {
      ...newGame(maze(['', '.', 'o']), 0),
      score: 1240, lives: 1, level: 4, pw: 3, combo: 2,
      pac: { ...startingPositions().pac, tx: 6 },
    }
    const next = afterLifeLost(playing)

    expect(next).toMatchObject({ score: 1240, lives: 1, level: 4, left: 2 })
    expect(next.D).toBe(playing.D) // dots already eaten stay eaten
    expect(next.pac).toEqual(startingPositions().pac)
    expect(next).toMatchObject({ pw: 0, combo: 0, pops: [] })
  })

  it('keeps the score and lives and moves up a level when the maze is cleared', () => {
    const playing = { ...newGame(maze(['']), 0), score: 3310, lives: 2, level: 1, left: 0 }
    const next = afterMazeCleared(playing, maze(['.', '.', 'o']))

    expect(next).toMatchObject({ score: 3310, lives: 2, level: 2, left: 3 })
    expect(next.D).toEqual([['.', '.', 'o']])
    expect(next.ghosts.map((ghost) => ghost.mode)).toEqual(['normal', 'wait', 'wait', 'wait'])
  })
})

describe('Pac-Man scoring while playing', () => {
  let frameCallback
  let clock

  beforeEach(() => {
    frameCallback = null
    const noop = () => {}
    const context = {
      arc: noop, beginPath: noop, clearRect: noop, closePath: noop, drawImage: noop, fill: noop,
      fillRect: noop, fillText: noop, lineTo: noop, moveTo: noop, stroke: noop,
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context)
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback) => {
      frameCallback = callback
      return 1
    }))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    localStorage.clear()
    clock = performance.now()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  const gameState = () => document.querySelector('[data-game-state]').dataset.gameState
  const lives = () => Number(screen.getByRole('img', { name: /lives left/ }).getAttribute('aria-label').match(/\d+/)[0])
  const score = () => Number(screen.getByText('SCORE').nextElementSibling.textContent)

  /** Plays 50 ms frames of the real game until `done()` is true. */
  function playUntil(done, label, maxFrames = 4000) {
    for (let frame = 0; frame < maxFrames; frame += 1) {
      clock += 50
      const next = frameCallback
      act(() => next(clock))
      if (done()) return
    }
    throw new Error(`Pac-Man never reached: ${label} (state ${gameState()}, ${lives()} lives, score ${score()})`)
  }

  it('keeps the score through lost lives and reports it once when the last life is lost', () => {
    const onGameEnd = vi.fn()
    const onScoreUpdate = vi.fn()
    render(<PacmanGame isActive initialScore={0} onGameEnd={onGameEnd} onScoreUpdate={onScoreUpdate} />)

    playUntil(() => gameState() === 'dying', 'the first death')
    const scoreAtFirstDeath = score()
    expect(scoreAtFirstDeath).toBeGreaterThan(0) // it ate the dots along its first row
    expect(lives()).toBe(2)

    playUntil(() => gameState() === 'play', 'the second life')
    expect(score()).toBe(scoreAtFirstDeath)
    expect(lives()).toBe(2)
    expect(onGameEnd).not.toHaveBeenCalled()

    playUntil(() => gameState() === 'dying', 'the second death')
    playUntil(() => gameState() === 'play', 'the third life')
    expect(lives()).toBe(1)
    expect(score()).toBe(scoreAtFirstDeath)

    playUntil(() => gameState() === 'over', 'game over')
    expect(lives()).toBe(0)
    expect(onGameEnd).toHaveBeenCalledTimes(1)
    const finalScore = onGameEnd.mock.calls[0][0]
    expect(finalScore).toBe(scoreAtFirstDeath)
    expect(finalScore).toBe(Math.max(...onScoreUpdate.mock.calls.map(([value]) => value)))

    // Frames after game over do not report the score again.
    for (let frame = 0; frame < 20; frame += 1) {
      clock += 50
      const next = frameCallback
      if (next) act(() => next(clock))
    }
    expect(onGameEnd).toHaveBeenCalledTimes(1)
  })

  it('starts a fresh game, not a continued one, when the layout restarts it', () => {
    const onGameEnd = vi.fn()
    const props = { initialScore: 0, onGameEnd, onScoreUpdate: vi.fn() }
    const { rerender } = render(<PacmanGame isActive {...props} />)
    playUntil(() => gameState() === 'over', 'game over', 6000)
    expect(score()).toBeGreaterThan(0)

    rerender(<PacmanGame isActive={false} {...props} />)
    rerender(<PacmanGame isActive {...props} />)

    expect(gameState()).toBe('play')
    expect(lives()).toBe(3)
    expect(score()).toBe(0)
  })

  it('continues from the score earned before watching an ad', () => {
    render(<PacmanGame isActive initialScore={500} onGameEnd={vi.fn()} onScoreUpdate={vi.fn()} />)
    expect(score()).toBe(500)

    playUntil(() => gameState() === 'dying', 'a death')
    playUntil(() => gameState() === 'play', 'the next life')
    expect(score()).toBeGreaterThan(500)
  })
})
