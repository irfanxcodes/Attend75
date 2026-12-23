import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ user: { authProvider: 'guest' } }))
vi.mock('../hooks/useAppStore', () => ({
  default: () => ({ state: { session: { token: 'tok' }, user: store.user } }),
}))
const api = vi.hoisted(() => ({ getCircleStatus: vi.fn() }))
vi.mock('../services/circleApi', () => api)

import CircleEdgeTab, { RIBBON_RETURN_DELAY_MS } from '../components/circle/CircleEdgeTab'

const at = (path) => render(<MemoryRouter initialEntries={[path]}><CircleEdgeTab /></MemoryRouter>)

describe('Friend Circle side tab', () => {
  beforeEach(() => {
    api.getCircleStatus.mockReset()
    store.user = { authProvider: 'guest' }
  })

  it('shows a request count to a free student', async () => {
    api.getCircleStatus.mockResolvedValue({ access: 'none', incomingRequests: 2 })
    at('/app/dashboard')
    expect(await screen.findByLabelText('Friend Circle, 2 requests waiting')).toBeTruthy()
  })

  it('shows the same count to a paid student', async () => {
    api.getCircleStatus.mockResolvedValue({ access: 'approved', incomingRequests: 1 })
    at('/app/notices')
    expect(await screen.findByLabelText('Friend Circle, 1 request waiting')).toBeTruthy()
  })

  it('stays as a plain tab when nothing is waiting, and hides on the circle page', async () => {
    api.getCircleStatus.mockResolvedValue({ access: 'none', incomingRequests: 0 })
    const first = at('/app/dashboard')
    await waitFor(() => expect(api.getCircleStatus).toHaveBeenCalled())
    expect(screen.getByLabelText('Friend Circle')).toBeTruthy()
    first.unmount()
    at('/app/circle')
    expect(screen.queryByLabelText('Friend Circle')).toBeNull()
  })

  it('shows the count on the ribbon stamp, capped at 9+', async () => {
    api.getCircleStatus.mockResolvedValue({ access: 'none', incomingRequests: 12 })
    at('/app/dashboard')
    const tab = await screen.findByLabelText('Friend Circle, 12 requests waiting')
    expect(tab).toHaveTextContent('9+')
  })

  it('tucks away while the page scrolls and comes back after', async () => {
    api.getCircleStatus.mockResolvedValue({ access: 'none', incomingRequests: 0 })
    at('/app/dashboard')
    const tab = screen.getByLabelText('Friend Circle')
    expect(tab).toHaveAttribute('data-tucked', 'false')
    vi.useFakeTimers()
    try {
      act(() => { window.dispatchEvent(new Event('scroll')) })
      expect(tab).toHaveAttribute('data-tucked', 'true')
      act(() => { vi.advanceTimersByTime(RIBBON_RETURN_DELAY_MS - 100) })
      act(() => { window.dispatchEvent(new Event('scroll')) })
      act(() => { vi.advanceTimersByTime(RIBBON_RETURN_DELAY_MS - 100) })
      expect(tab).toHaveAttribute('data-tucked', 'true')  // still scrolling
      act(() => { vi.advanceTimersByTime(200) })
      expect(tab).toHaveAttribute('data-tucked', 'false')
    } finally {
      vi.useRealTimers()
    }
  })

  it('is hidden for demo visitors and never asks the server', async () => {
    store.user = { authProvider: 'demo' }
    at('/app/dashboard')
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByLabelText('Friend Circle')).toBeNull()
    expect(api.getCircleStatus).not.toHaveBeenCalled()
  })
})
