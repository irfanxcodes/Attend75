import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetAttentionQueue } from '../pwa/attentionQueue'

const store = vi.hoisted(() => ({ user: { authProvider: 'guest' }, capabilities: undefined }))
vi.mock('../hooks/useAppStore', () => ({
  default: () => ({ state: { session: { token: 'tok', capabilities: store.capabilities }, user: store.user } }),
}))
const api = vi.hoisted(() => ({ getCircleStatus: vi.fn(), markCircleAccessSeen: vi.fn() }))
vi.mock('../services/circleApi', () => api)

import CircleAccessNotice, { ACCESS_NOTICE_DELAY_MS } from '../components/circle/CircleAccessNotice'

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CircleAccessNotice />
      <Routes>
        <Route path="/app/circle" element={<p>circle page</p>} />
        <Route path="*" element={<p>other page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

async function waitPastDelay() {
  await act(async () => { await new Promise((r) => setTimeout(r, ACCESS_NOTICE_DELAY_MS + 600)) })
}

describe('Friend Circle unlocked notice', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('attend75.walkthrough.completed', 'true')
    __resetAttentionQueue()
    api.getCircleStatus.mockReset()
    api.markCircleAccessSeen.mockReset().mockResolvedValue({ accessGranted: false })
    store.user = { authProvider: 'guest' }
  })

  it('shows once access was granted, and opening it marks it seen and opens the circle', async () => {
    api.getCircleStatus.mockResolvedValue({ access: 'approved', accessGranted: true, incomingRequests: 0 })
    renderAt('/app/dashboard')
    expect(await screen.findByRole('dialog', { name: 'Friend Circle unlocked' }, { timeout: 4000 })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open Friend Circle' }))
    expect(api.markCircleAccessSeen).toHaveBeenCalledWith({ token: 'tok' })
    expect(await screen.findByText('circle page')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('"Later" also marks it seen and stays on the page', async () => {
    api.getCircleStatus.mockResolvedValue({ access: 'approved', accessGranted: true, incomingRequests: 0 })
    renderAt('/app/dashboard')
    fireEvent.click(await screen.findByRole('button', { name: 'Later' }, { timeout: 4000 }))
    expect(api.markCircleAccessSeen).toHaveBeenCalledTimes(1)
    expect(screen.getByText('other page')).toBeInTheDocument()
  })

  it('stays hidden when access is not new', async () => {
    api.getCircleStatus.mockResolvedValue({ access: 'approved', accessGranted: false, incomingRequests: 0 })
    renderAt('/app/dashboard')
    await waitPastDelay()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.markCircleAccessSeen).not.toHaveBeenCalled()
  })

  it('stays hidden on the Circle page, which shows the unlock itself', async () => {
    api.getCircleStatus.mockResolvedValue({ access: 'approved', accessGranted: true, incomingRequests: 0 })
    renderAt('/app/circle')
    await waitPastDelay()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('never asks the server for demo visitors', async () => {
    store.user = { authProvider: 'demo' }
    renderAt('/app/dashboard')
    await waitPastDelay()
    expect(api.getCircleStatus).not.toHaveBeenCalled()
  })
})
