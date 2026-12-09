import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ user: { authProvider: 'guest' } }))
vi.mock('../hooks/useAppStore', () => ({
  default: () => ({ state: { session: { token: 'tok' }, user: store.user } }),
}))
const api = vi.hoisted(() => ({ getCircleStatus: vi.fn() }))
vi.mock('../services/circleApi', () => api)

import CircleEdgeTab from '../components/circle/CircleEdgeTab'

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

  it('is hidden for demo visitors and never asks the server', async () => {
    store.user = { authProvider: 'demo' }
    at('/app/dashboard')
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByLabelText('Friend Circle')).toBeNull()
    expect(api.getCircleStatus).not.toHaveBeenCalled()
  })
})
