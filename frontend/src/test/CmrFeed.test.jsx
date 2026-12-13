import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCollegeConfig } from '../colleges/registry'
import Notices from '../pages/Notices'
import {
  fetchCmrFeed,
  fetchNotices,
  fetchNoticeStats,
} from '../services/noticesApi'
import { AppStateProvider } from '../store/AppStateProvider'

vi.mock('../services/noticesApi', () => ({
  bookmarkNotice: vi.fn(),
  fetchCmrFeed: vi.fn(),
  fetchNotices: vi.fn(),
  fetchNoticeDetail: vi.fn(),
  fetchNoticeStats: vi.fn(),
  getCmrFeedDocumentUrl: vi.fn(({ token, documentHash }) => `https://api.attend75.xyz/notices/cmr-feed/documents/${documentHash}?token=${token}`),
  getNoticePdfUrl: vi.fn(),
  isSessionExpired: vi.fn(() => false),
  refreshNotices: vi.fn(),
}))

const CMR_SESSION = {
  id: '24CMR0001',
  rollNumber: '24CMR0001',
  name: 'CMR Student',
  token: 'cmr-token',
  collegeId: 'cmr',
  capabilities: getCollegeConfig('cmr').capabilities,
}

describe('CMR portal feed', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fetchCmrFeed.mockResolvedValue({
      total: 2,
      categories: ['Events', 'Notification'],
      posts: [
        {
          id: 'post-1',
          author: 'Exam Cell',
          category: 'Notification',
          timeLabel: '3 hours ago',
          body: 'Hall tickets are available from Monday.',
          images: [],
          documents: [{ hash: 'a'.repeat(32), name: 'Academic_Circular.pdf' }],
          media: [],
        },
        {
          id: 'post-2',
          author: 'Campus Team',
          category: 'Events',
          timeLabel: '1 day ago',
          body: 'Annual day registrations are open.',
          images: [{ url: 'https://fdn.dhondi.ai/feedLoad/test/annual.jpg', name: 'Annual day' }],
          documents: [],
          media: [],
        },
      ],
    })
  })

  it('uses the notice-board experience without calling ICFAI notice APIs', async () => {
    render(
      <AppStateProvider initialSession={CMR_SESSION}>
        <MemoryRouter><Notices /></MemoryRouter>
      </AppStateProvider>,
    )

    await waitFor(() => expect(fetchCmrFeed).toHaveBeenCalledWith({ token: 'cmr-token', forceRefresh: false }))
    expect(fetchNotices).not.toHaveBeenCalled()
    expect(fetchNoticeStats).not.toHaveBeenCalled()

    expect(screen.getByRole('heading', { name: 'Notices' })).toBeInTheDocument()
    expect(screen.getByText(/CMR feed · Synced/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'All 2' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Hall tickets are available from Monday.' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Hall tickets are available from Monday.' }))
    const documentDialog = screen.getByRole('dialog')
    expect(within(documentDialog).getByText('Posted by Exam Cell')).toBeInTheDocument()
    expect(within(documentDialog).getByRole('link', { name: /Academic_Circular\.pdf/i })).toHaveAttribute(
      'href',
      `https://api.attend75.xyz/notices/cmr-feed/documents/${'a'.repeat(32)}?token=cmr-token`,
    )
    fireEvent.click(within(documentDialog).getByRole('button', { name: 'Close CMR update' }))

    fireEvent.click(screen.getByRole('button', { name: 'Events 1' }))
    expect(screen.queryByRole('button', { name: 'Hall tickets are available from Monday.' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Annual day registrations are open.' }))
    expect(within(screen.getByRole('dialog')).getByRole('img', { name: 'Annual day' })).toHaveAttribute('src', 'https://fdn.dhondi.ai/feedLoad/test/annual.jpg')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }))

    fireEvent.click(screen.getByRole('button', { name: 'Refresh CMR feed' }))
    await waitFor(() => expect(fetchCmrFeed).toHaveBeenLastCalledWith({ token: 'cmr-token', forceRefresh: true }))
  })
})
