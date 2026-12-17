import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PacmanGame from '../components/arcade/games/PacmanGame'
import gameRegistry from '../components/arcade/gameRegistry'

describe('Pac-Man instant launch', () => {
  let frameCallback
  let context

  beforeEach(() => {
    frameCallback = null
    context = {
      arc: vi.fn(),
      beginPath: vi.fn(),
      clearRect: vi.fn(),
      closePath: vi.fn(),
      drawImage: vi.fn(),
      fill: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn(),
      lineTo: vi.fn(),
      moveTo: vi.fn(),
      stroke: vi.fn(),
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context)
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback) => {
      frameCallback = callback
      return 1
    }))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    localStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('bundles Pac-Man with Arcade and enters play on mount', () => {
    expect(gameRegistry.pacman.component).toBe(PacmanGame)

    const onScoreUpdate = vi.fn()
    render(
      <PacmanGame
        isActive
        initialScore={0}
        onGameEnd={vi.fn()}
        onScoreUpdate={onScoreUpdate}
      />,
    )

    expect(document.querySelector('[data-game-state="play"]')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Play' })).not.toBeInTheDocument()
    expect(requestAnimationFrame).toHaveBeenCalledTimes(1)

    const startedAt = performance.now()
    for (let frame = 1; frame <= 4; frame += 1) {
      const nextFrame = frameCallback
      act(() => nextFrame(startedAt + frame * 50))
    }
    expect(context.drawImage).toHaveBeenCalled()
    expect(onScoreUpdate).toHaveBeenCalledWith(10)
  })

  it('pauses and resumes without returning to the loading state', () => {
    render(
      <PacmanGame
        isActive
        initialScore={0}
        onGameEnd={vi.fn()}
        onScoreUpdate={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '❚❚' }))
    expect(screen.getByText('PAUSED')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    expect(document.querySelector('[data-game-state="play"]')).toBeInTheDocument()
    expect(screen.queryByText('PAUSED')).not.toBeInTheDocument()
  })
})
