import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  clearAdminSession: vi.fn(),
  fetchAdminAnalytics: vi.fn(),
  fetchAdminDashboardPosts: vi.fn(),
  fetchAdminFeedbackLog: vi.fn(),
  fetchAdminOverview: vi.fn(),
  getCircleRequests: vi.fn(),
  logoutAdminSession: vi.fn(),
  parseAdminSession: vi.fn(() => ({ sessionToken: 'admin-token', username: 'admin' })),
}))
vi.mock('../services/adminApi', () => api)

// The overview page just prints the numbers it was given.
vi.mock('../components/admin/OverviewDashboard', () => ({
  default: ({ data, isLoading }) => (
    <div>{isLoading && !data ? 'loading' : `users:${data?.homepage?.totalUsers}`}</div>
  ),
}))
vi.mock('../components/admin/SystemHealthPage', () => ({ default: () => <div>system page</div> }))
vi.mock('../components/admin/CircleAccessPage', () => ({ default: ({ collegeId }) => <div>circle page for {collegeId}</div> }))

import AdminDashboard from '../pages/admin/AdminDashboard'
import { sectionNote } from '../components/admin/adminColleges'

const overviewFor = (collegeId) => ({ collegeId, homepage: { totalUsers: collegeId === 'cmr' ? 2 : 3803 } })

function renderConsole() {
  return render(<MemoryRouter initialEntries={['/bunk']}><AdminDashboard /></MemoryRouter>)
}

describe('admin college switch', () => {
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset?.())
    api.parseAdminSession.mockReturnValue({ sessionToken: 'admin-token', username: 'admin' })
    api.fetchAdminOverview.mockImplementation(async (_token, collegeId) => overviewFor(collegeId))
    api.fetchAdminAnalytics.mockImplementation(async (_token, collegeId) => ({ collegeId }))
    api.fetchAdminFeedbackLog.mockResolvedValue({ items: [], totalCount: 0, unreadCount: 0 })
    api.fetchAdminDashboardPosts.mockResolvedValue({ pending: [], live: [], past: [], counts: { pending: 0, live: 0 } })
    api.getCircleRequests.mockImplementation(async (_status, _q, collegeId) => ({ requests: collegeId === 'cmr' ? [{}, {}] : [] }))
    window.localStorage.clear()
  })

  it('opens on IBS and loads only IBS numbers', async () => {
    renderConsole()
    expect(await screen.findByText('users:3803')).toBeTruthy()
    expect(api.fetchAdminOverview).toHaveBeenCalledWith('admin-token', 'icfai')
    expect(api.fetchAdminAnalytics).toHaveBeenCalledWith('admin-token', 'icfai')
    expect(api.fetchAdminFeedbackLog).toHaveBeenCalledWith('admin-token', expect.objectContaining({ collegeId: 'icfai' }))
    expect(screen.getByText('ICFAI / IBS')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'IBS' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('switches every request to CMR and remembers the choice', async () => {
    renderConsole()
    await screen.findByText('users:3803')
    fireEvent.click(screen.getByRole('button', { name: /CMR/ }))
    expect(await screen.findByText('users:2')).toBeTruthy()
    expect(api.fetchAdminOverview).toHaveBeenLastCalledWith('admin-token', 'cmr')
    expect(api.fetchAdminAnalytics).toHaveBeenLastCalledWith('admin-token', 'cmr')
    expect(api.fetchAdminFeedbackLog).toHaveBeenLastCalledWith('admin-token', expect.objectContaining({ collegeId: 'cmr' }))
    expect(api.fetchAdminDashboardPosts).toHaveBeenLastCalledWith('admin-token', 'cmr')
    expect(screen.getByText('CMR Engineering College')).toBeTruthy()
    expect(window.localStorage.getItem('attend75.admin.college')).toBe('cmr')
  })

  it('starts on the college chosen last time', async () => {
    window.localStorage.setItem('attend75.admin.college', 'cmr')
    renderConsole()
    expect(await screen.findByText('users:2')).toBeTruthy()
    expect(api.fetchAdminOverview).not.toHaveBeenCalledWith('admin-token', 'icfai')
  })

  it('never shows a slow reply for the previous college', async () => {
    let releaseIbs
    api.fetchAdminOverview.mockImplementation((_token, collegeId) => (
      collegeId === 'icfai'
        ? new Promise((resolve) => { releaseIbs = () => resolve(overviewFor('icfai')) })
        : Promise.resolve(overviewFor('cmr'))
    ))
    renderConsole()
    await waitFor(() => expect(releaseIbs).toBeTypeOf('function'))
    fireEvent.click(screen.getByRole('button', { name: /CMR/ }))
    expect(await screen.findByText('users:2')).toBeTruthy()
    await act(async () => { releaseIbs() })
    expect(screen.queryByText('users:3803')).toBeNull()
    expect(screen.getByText('users:2')).toBeTruthy()
  })

  it('flags CMR Friend Circle payments while IBS is selected, and hands the college to the Circle page', async () => {
    renderConsole()
    await screen.findByText('users:3803')
    expect(await screen.findByLabelText('2 waiting in CMR')).toBeTruthy()
    fireEvent.click(screen.getByText('Circle Access'))
    expect(await screen.findByText('circle page for icfai')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /CMR/ }))
    expect(await screen.findByText('circle page for cmr')).toBeTruthy()
  })

  it('explains pages whose numbers are not split by college', async () => {
    renderConsole()
    await screen.findByText('users:3803')
    fireEvent.click(screen.getByText('System Health'))
    expect(await screen.findByText(/whole server, which both colleges share/)).toBeTruthy()
  })
})

describe('section notes', () => {
  it('describes each kind of page', () => {
    expect(sectionNote('dashboard', 'cmr')).toBe('')
    expect(sectionNote('studyme-analytics', 'icfai')).toBe('')
    expect(sectionNote('studyme-analytics', 'cmr')).toMatch(/IBS-only feature/)
    expect(sectionNote('college-interest', 'icfai')).toMatch(/same for both colleges/)
    expect(sectionNote('proxy-monitor', 'cmr')).toMatch(/whole server/)
  })
})
