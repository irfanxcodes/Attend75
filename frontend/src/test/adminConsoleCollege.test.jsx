import { fireEvent, render, screen } from '@testing-library/react'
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

const overviewFor = (collegeId) => ({ collegeId, homepage: { totalUsers: 3803 } })

function renderConsole() {
  return render(<MemoryRouter initialEntries={['/bunk']}><AdminDashboard /></MemoryRouter>)
}

describe('admin console college', () => {
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset?.())
    api.parseAdminSession.mockReturnValue({ sessionToken: 'admin-token', username: 'admin' })
    api.fetchAdminOverview.mockImplementation(async (_token, collegeId) => overviewFor(collegeId))
    api.fetchAdminAnalytics.mockImplementation(async (_token, collegeId) => ({ collegeId }))
    api.fetchAdminFeedbackLog.mockResolvedValue({ items: [], totalCount: 0, unreadCount: 0 })
    api.fetchAdminDashboardPosts.mockResolvedValue({ pending: [], live: [], past: [], counts: { pending: 0, live: 0 } })
    api.getCircleRequests.mockResolvedValue({ requests: [] })
    window.localStorage.clear()
  })

  it('opens on IBS and loads only IBS numbers', async () => {
    renderConsole()
    expect(await screen.findByText('users:3803')).toBeTruthy()
    expect(api.fetchAdminOverview).toHaveBeenCalledWith('admin-token', 'icfai')
    expect(api.fetchAdminAnalytics).toHaveBeenCalledWith('admin-token', 'icfai')
    expect(api.fetchAdminFeedbackLog).toHaveBeenCalledWith('admin-token', expect.objectContaining({ collegeId: 'icfai' }))
    expect(screen.getByText('ICFAI / IBS')).toBeTruthy()
  })

  it('shows no college switch while there is a single college', async () => {
    renderConsole()
    await screen.findByText('users:3803')
    expect(screen.queryByRole('group', { name: 'College' })).toBeNull()
  })

  it('ignores a college saved by an older version of the console', async () => {
    window.localStorage.setItem('attend75.admin.college', 'removed-college')
    renderConsole()
    expect(await screen.findByText('users:3803')).toBeTruthy()
    expect(api.fetchAdminOverview).toHaveBeenCalledWith('admin-token', 'icfai')
    expect(api.fetchAdminOverview).not.toHaveBeenCalledWith('admin-token', 'removed-college')
  })

  it('hands the college to the Circle page', async () => {
    renderConsole()
    await screen.findByText('users:3803')
    fireEvent.click(screen.getByText('Circle Access'))
    expect(await screen.findByText('circle page for icfai')).toBeTruthy()
  })

  it('explains pages whose numbers are not split by college', async () => {
    renderConsole()
    await screen.findByText('users:3803')
    fireEvent.click(screen.getByText('System Health'))
    expect(await screen.findByText(/whole server/)).toBeTruthy()
  })
})

describe('section notes', () => {
  it('describes each kind of page', () => {
    expect(sectionNote('dashboard', 'icfai')).toBe('')
    expect(sectionNote('studyme-analytics', 'icfai')).toBe('')
    expect(sectionNote('college-interest', 'icfai')).toMatch(/not linked to a college/)
    expect(sectionNote('proxy-monitor', 'icfai')).toMatch(/whole server/)
  })
})
