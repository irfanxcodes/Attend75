import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const admin = vi.hoisted(() => ({
  fetchAdminDashboardPosts: vi.fn(),
  decideAdminDashboardPost: vi.fn(),
  parseAdminSession: vi.fn(() => ({ sessionToken: 'adm', username: 'admin' })),
}))
vi.mock('../services/adminApi', () => admin)

import DashboardPostsPanel from '../components/admin/DashboardPostsPanel'
import { fetchLivePosts, sendDashboardPost } from '../services/dashboardPostsApi'

const EVENT = {
  id: 7,
  kind: 'event',
  status: 'pending',
  club: 'Music Club',
  title: 'Open Mic Night',
  date: '2024-10-05',
  start_time: '17:00',
  end_time: '19:30',
  place: 'Seminar Hall',
  details: 'Bring your guitar.',
  show_until: '2024-10-05T14:00:00Z',
  author_name: 'SHAIK SAMEER',
  author_roll: '24FMUCHH014040',
  anonymous: false,
  created_at: '2024-10-04T05:00:00Z',
}
const ANON = { id: 9, kind: 'message', status: 'pending', text: 'Thank you to the senior who helped me', anonymous: true, name: null, author_name: null, author_roll: null, created_at: '2024-10-04T05:10:00Z' }
const LIVE_EVENT = { ...EVENT, id: 3, status: 'live', title: 'Blood donation drive', decided_at: '2024-10-03T05:00:00Z' }

const flush = () => act(async () => {})

beforeEach(() => {
  admin.fetchAdminDashboardPosts.mockReset()
  admin.decideAdminDashboardPost.mockReset()
  admin.decideAdminDashboardPost.mockResolvedValue({})
})
afterEach(() => vi.useRealTimers())

async function renderPanel(board, props = {}) {
  admin.fetchAdminDashboardPosts.mockResolvedValue({ past: [], ...board })
  render(<DashboardPostsPanel collegeId="icfai" {...props} />)
  await flush()
  await flush()
}

describe('DashboardPostsPanel', () => {
  it('lists what is waiting with everything needed to decide', async () => {
    await renderPanel({ pending: [EVENT, ANON], live: [] })
    expect(admin.fetchAdminDashboardPosts).toHaveBeenCalledWith('adm', 'icfai')
    const waiting = screen.getAllByRole('listitem')
    const event = waiting[0]
    for (const text of ['Club event', 'Open Mic Night', 'Music Club', 'Sat 5 Oct', '5–7:30 PM', 'Seminar Hall', 'Bring your guitar.', 'SHAIK SAMEER · 24FMUCHH014040']) {
      expect(event).toHaveTextContent(text)
    }
    expect(within(event).getByText('Shows until').nextSibling.textContent).toMatch(/^Sat 5 Oct, /)
    expect(waiting[1]).toHaveTextContent('Anonymous message')
    expect(waiting[1]).toHaveTextContent('Name not saved')
    expect(screen.getAllByText('Showing the invite card.')).toHaveLength(2)
  })

  it('approves a post, then reloads and tells the page', async () => {
    const onChange = vi.fn()
    await renderPanel({ pending: [EVENT], live: [] }, { onChange })
    admin.fetchAdminDashboardPosts.mockResolvedValue({ pending: [], live: [{ ...EVENT, status: 'live', decided_at: '2024-10-04T06:00:00Z' }], past: [] })
    fireEvent.click(screen.getByRole('button', { name: 'Approve and show' }))
    await flush()
    await flush()
    expect(admin.decideAdminDashboardPost).toHaveBeenCalledWith('adm', 7, 'approve', 'icfai')
    expect(onChange).toHaveBeenCalled()
    expect(screen.getByText('Live')).toBeInTheDocument()
    expect(screen.getByText('Nothing waiting. New club events and messages show up here.')).toBeInTheDocument()
  })

  it('warns when approving replaces the post shown now, and removes a live post', async () => {
    await renderPanel({ pending: [EVENT], live: [LIVE_EVENT] })
    expect(screen.getByText('Replaces “Blood donation drive”, live now')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await flush()
    expect(admin.decideAdminDashboardPost).toHaveBeenCalledWith('adm', 3, 'remove', 'icfai')
  })

  it('rejects a post and shows errors from the server', async () => {
    await renderPanel({ pending: [ANON], live: [] })
    admin.decideAdminDashboardPost.mockRejectedValueOnce(new Error('Only a post that is waiting can be rejected.'))
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    await flush()
    expect(admin.decideAdminDashboardPost).toHaveBeenCalledWith('adm', 9, 'reject', 'icfai')
    expect(screen.getByRole('alert')).toHaveTextContent('Only a post that is waiting can be rejected.')
  })

  it('shows past posts on request', async () => {
    await renderPanel({ pending: [], live: [], past: [{ ...ANON, status: 'rejected' }, { ...LIVE_EVENT, status: 'ended' }] })
    fireEvent.click(screen.getByRole('button', { name: /Past posts \(2\)/ }))
    expect(screen.getByText('Rejected')).toBeInTheDocument()
    expect(screen.getByText('Ended')).toBeInTheDocument()
  })
})

describe('dashboardPostsApi', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('sends the fields the server expects and reads live posts back', async () => {
    const fetchMock = vi.fn(async (url, options) => {
      if (url.endsWith('/dashboard-posts/live')) {
        return new Response(JSON.stringify({ status: 'success', data: {
          event: { id: 1, club: 'C', title: 'T', date: '2024-10-05', start_time: '17:00', end_time: null, place: null, details: null, show_until: '2024-10-05T14:00:00Z' },
          message: { id: 2, text: 'hi', anonymous: true, name: 'should not show' },
        } }), { status: 200 })
      }
      return new Response(JSON.stringify({ status: 'success', data: { id: 5, status: 'pending', echo: JSON.parse(options.body) } }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const live = await fetchLivePosts({ token: 'tok', collegeId: 'icfai' })
    expect(live.event).toMatchObject({ title: 'T', startTime: '17:00', endTime: null, showUntil: '2024-10-05T14:00:00Z' })
    expect(live.message).toMatchObject({ text: 'hi', anonymous: true, name: null })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ token: 'tok', college_id: 'icfai' })

    const sent = await sendDashboardPost('tok', 'event', { club: 'C', title: 'T', date: '2024-10-05', startTime: '17:00', endTime: null, place: null, details: null, showUntil: 'x' })
    expect(sent.echo).toEqual({ token: 'tok', kind: 'event', club: 'C', title: 'T', date: '2024-10-05', start_time: '17:00', end_time: null, place: null, details: null, show_until: 'x' })
    const message = await sendDashboardPost('tok', 'message', { text: 'hello', anonymous: true })
    expect(message.echo).toEqual({ token: 'tok', kind: 'message', text: 'hello', anonymous: true })
  })

  it('turns server errors into readable errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'error', error_code: 'DAILY_LIMIT', message: 'You have sent 5 posts today.' }), { status: 429 })))
    await expect(sendDashboardPost('tok', 'message', { text: 'x' })).rejects.toMatchObject({ code: 'DAILY_LIMIT', status: 429, message: 'You have sent 5 posts today.' })
  })
})
