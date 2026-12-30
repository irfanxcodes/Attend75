import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchPortalHealth } from '../services/attendanceApi'

function reply(status, body) {
  return Promise.resolve(new Response(JSON.stringify(body ?? {}), { status, headers: { 'Content-Type': 'application/json' } }))
}

describe('fetchPortalHealth', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reports a portal that students just found unreachable', async () => {
    const fetchMock = vi.fn(() => reply(200, { status: 'success', data: { college_id: 'icfai', portal_status: 'down' } }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await fetchPortalHealth('icfai')).toEqual({ reachable: true, portalStatus: 'down' })
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/portal\/health\?college=icfai$/)
  })

  it('treats an older server without the check as reachable but unknown', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(404, { detail: 'Not Found' })))
    expect(await fetchPortalHealth('icfai')).toEqual({ reachable: true, portalStatus: 'unknown' })
  })

  it('treats a failing server or no connection as unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(() => reply(503, {})))
    expect((await fetchPortalHealth('icfai')).reachable).toBe(false)
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    expect(await fetchPortalHealth('icfai')).toEqual({ reachable: false, portalStatus: 'unknown' })
  })
})
