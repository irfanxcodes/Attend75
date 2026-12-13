import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchCmrFeed, getCmrFeedDocumentUrl } from '../services/noticesApi'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('CMR feed API normalization', () => {
  it('maps backend feed fields and builds an authenticated document URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'success',
        data: {
          total: 1,
          categories: ['Notification'],
          posts: [{
            id: 'post-1',
            author: 'Exam Cell',
            category: 'Notification',
            time_label: '3 hours ago',
            body: 'Hall tickets are available.',
            images: [],
            documents: [{ hash: 'a'.repeat(32), name: 'Hall_Ticket.pdf' }],
            media: [],
          }],
        },
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const feed = await fetchCmrFeed({ token: 'cmr token', forceRefresh: true })

    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/notices/cmr-feed?token=cmr+token&force_refresh=true'), {})
    expect(feed.posts[0].timeLabel).toBe('3 hours ago')
    expect(feed.posts[0].documents[0].name).toBe('Hall_Ticket.pdf')
    expect(getCmrFeedDocumentUrl({ token: 'cmr token', documentHash: 'a'.repeat(32) })).toContain(
      `/notices/cmr-feed/documents/${'a'.repeat(32)}?token=cmr+token`,
    )
  })
})
