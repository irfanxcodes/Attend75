import { afterEach, describe, expect, it, vi } from 'vitest'


describe('CMR frontend release gate', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('is hidden when the rollback flag is explicitly false', async () => {
    vi.stubEnv('VITE_CMR_ENABLED', 'false')
    vi.resetModules()
    const { getLoginEnabledColleges } = await import('./registry')

    expect(getLoginEnabledColleges().map((college) => college.id)).toEqual(['icfai'])
  })

  it('appears in released builds when no rollback flag is set', async () => {
    vi.unstubAllEnvs()
    vi.resetModules()
    const { getLoginEnabledColleges } = await import('./registry')

    expect(getLoginEnabledColleges().map((college) => college.id)).toEqual(['icfai', 'cmr'])
  })
})
