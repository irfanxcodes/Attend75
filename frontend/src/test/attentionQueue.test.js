import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_PER_SESSION, POPUP_GAP_MS, TOUR_GAP_MS, __resetAttentionQueue, releaseTurn, requestTurn, setTourActive,
} from '../pwa/attentionQueue'

describe('attention queue', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.setItem('attend75.walkthrough.completed', 'true')
    __resetAttentionQueue()
  })
  afterEach(() => {
    vi.useRealTimers()
    localStorage.clear()
  })

  it('shows nothing until a new student has finished the tour', () => {
    localStorage.clear()
    const shown = vi.fn()
    requestTurn('install', { onGranted: shown })
    vi.advanceTimersByTime(60000)
    expect(shown).not.toHaveBeenCalled()
  })

  it('waits while the tour runs, then leaves a quiet gap', () => {
    const shown = vi.fn()
    setTourActive(true)
    requestTurn('install', { onGranted: shown })
    vi.advanceTimersByTime(60000)
    expect(shown).not.toHaveBeenCalled()
    setTourActive(false)
    vi.advanceTimersByTime(TOUR_GAP_MS - 100)
    expect(shown).not.toHaveBeenCalled()
    vi.advanceTimersByTime(200)
    expect(shown).toHaveBeenCalledTimes(1)
  })

  it('shows one popup at a time, highest priority first, with a gap between', () => {
    const order = []
    requestTurn('notifications', { priority: 2, onGranted: () => order.push('notifications') })
    requestTurn('install', { priority: 3, onGranted: () => order.push('install') })
    vi.advanceTimersByTime(500)
    expect(order).toEqual(['install'])
    vi.advanceTimersByTime(120000)
    expect(order).toEqual(['install']) // still open
    releaseTurn('install')
    vi.advanceTimersByTime(POPUP_GAP_MS - 100)
    expect(order).toEqual(['install'])
    vi.advanceTimersByTime(200)
    expect(order).toEqual(['install', 'notifications'])
  })

  it('caps prompts per session but lets inline cards through', () => {
    const shown = []
    const ask = (name, extra = {}) => requestTurn(name, { onGranted: () => shown.push(name), ...extra })
    for (let k = 0; k < MAX_PER_SESSION + 1; k++) {
      ask(`prompt-${k}`)
      vi.advanceTimersByTime(500)
      releaseTurn(`prompt-${k}`)
      vi.advanceTimersByTime(POPUP_GAP_MS + 100)
    }
    expect(shown).toHaveLength(MAX_PER_SESSION)
  })

  it('does not hold the turn for inline cards, but still spaces things out', () => {
    const shown = []
    requestTurn('instagram', { priority: 1, holds: false, counts: false, onGranted: () => shown.push('instagram') })
    vi.advanceTimersByTime(500)
    expect(shown).toEqual(['instagram'])
    requestTurn('install', { priority: 3, onGranted: () => shown.push('install') })
    vi.advanceTimersByTime(POPUP_GAP_MS - 1000)
    expect(shown).toEqual(['instagram'])
    vi.advanceTimersByTime(1500)
    expect(shown).toEqual(['instagram', 'install'])
  })
})
