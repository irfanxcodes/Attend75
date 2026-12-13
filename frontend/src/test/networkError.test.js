import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isPortalDownError, login } from '../services/attendanceApi'

describe('login when the server cannot be reached', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('says it cannot reach Attend75, not that the portal is busy', async () => {
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    const error = await login({ username: 'ROLL1', password: 'secret' }).catch((e) => e)

    expect(error.code).toBe('NETWORK_ERROR')
    expect(error.message).toMatch(/can't reach attend75/i)
    expect(error.message).not.toMatch(/portal is busy/i)
    expect(isPortalDownError(error)).toBe(true)
  })

  it('still blames the portal when the portal itself is unreachable', async () => {
    fetch.mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => ({ status: 'error', error_code: 'PORTAL_UNREACHABLE' }),
    })

    const error = await login({ username: 'ROLL1', password: 'secret' }).catch((e) => e)

    expect(error.code).toBe('PORTAL_UNREACHABLE')
    expect(error.message).toMatch(/portal is busy/i)
  })
})
