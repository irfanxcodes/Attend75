import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ user: { authProvider: 'guest', rollNumber: '24FMUCHH014059' } }))
vi.mock('../hooks/useAppStore', () => ({
  default: () => ({ state: { session: { token: 'tok', collegeId: 'icfai' }, user: store.user } }),
}))
const api = vi.hoisted(() => ({ getCircleStatus: vi.fn() }))
vi.mock('../services/circleApi', () => api)

import CircleEdgeTab from '../components/circle/CircleEdgeTab'
import { REQUEST_TOAST_MS } from '../components/circle/CircleRequestToast'

const request = (name, sentAt) => ({ rollNumber: 'X1', name, sentAt })

function renderAt(path = '/app/dashboard') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CircleEdgeTab />
      <Routes>
        <Route path="/app/circle" element={<p>circle page</p>} />
        <Route path="*" element={<p>other page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Friend Circle request banner', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('attend75.walkthrough.completed', 'true')
    api.getCircleStatus.mockReset()
  })

  it('slides in for a new request and opens the Circle page', async () => {
    api.getCircleStatus.mockResolvedValue({
      access: 'none', incomingRequests: 1, latestRequest: request('Asha', '2026-12-23T18:00:00.000Z'),
    })
    renderAt()
    expect(await screen.findByText('Asha wants to add you to their Friend Circle')).toBeInTheDocument()
    fireEvent.click(screen.getByText('View'))
    expect(await screen.findByText('circle page')).toBeInTheDocument()
  })

  it('counts the others when several are waiting', async () => {
    api.getCircleStatus.mockResolvedValue({
      access: 'none', incomingRequests: 3, latestRequest: request('Esha', '2026-12-23T18:05:00.000Z'),
    })
    renderAt()
    expect(await screen.findByText('Esha and 2 others want to add you to their Friend Circle')).toBeInTheDocument()
  })

  it('shows each request once on this device, and again for a newer one', async () => {
    api.getCircleStatus.mockResolvedValue({
      access: 'none', incomingRequests: 1, latestRequest: request('Asha', '2026-12-23T18:00:00.000Z'),
    })
    const first = renderAt()
    expect(await screen.findByText(/Asha wants/)).toBeInTheDocument()
    first.unmount()

    renderAt()
    await waitFor(() => expect(api.getCircleStatus).toHaveBeenCalledTimes(2))
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(screen.queryByText(/Asha wants/)).toBeNull()

    api.getCircleStatus.mockResolvedValue({
      access: 'none', incomingRequests: 2, latestRequest: request('Bilal', '2026-12-23T18:10:00.000Z'),
    })
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(await screen.findByText('Bilal and 1 other want to add you to their Friend Circle')).toBeInTheDocument()
  })

  it('dismisses with × and leaves on its own after a few seconds', async () => {
    api.getCircleStatus.mockResolvedValue({
      access: 'none', incomingRequests: 1, latestRequest: request('Asha', '2026-12-23T18:00:00.000Z'),
    })
    renderAt()
    expect(await screen.findByText(/Asha wants/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    await waitFor(() => expect(screen.queryByText(/Asha wants/)).toBeNull())

    localStorage.removeItem('attend75.circle.requestBannerSeen.icfai.24FMUCHH014059')
    api.getCircleStatus.mockResolvedValue({
      access: 'none', incomingRequests: 1, latestRequest: request('Dev', '2026-12-23T18:20:00.000Z'),
    })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      act(() => { document.dispatchEvent(new Event('visibilitychange')) })
      expect(await screen.findByText(/Dev wants/)).toBeInTheDocument()
      await act(async () => { await vi.advanceTimersByTimeAsync(REQUEST_TOAST_MS + 500) })
      await waitFor(() => expect(screen.queryByText(/Dev wants/)).toBeNull())
    } finally {
      vi.useRealTimers()
    }
  })

  it('waits until the first-run tour is done', async () => {
    localStorage.removeItem('attend75.walkthrough.completed')
    api.getCircleStatus.mockResolvedValue({
      access: 'none', incomingRequests: 1, latestRequest: request('Asha', '2026-12-23T18:00:00.000Z'),
    })
    renderAt()
    await waitFor(() => expect(api.getCircleStatus).toHaveBeenCalled())
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(screen.queryByText(/Asha wants/)).toBeNull()
    expect(localStorage.getItem('attend75.circle.requestBannerSeen.icfai.24FMUCHH014059')).toBeNull()
  })
})
