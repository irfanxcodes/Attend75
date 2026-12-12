import { afterEach, describe, expect, it, vi } from 'vitest'


describe('CMR frontend release gate', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('is hidden by default', async () => {
    vi.stubEnv('VITE_CMR_ENABLED', '')
    vi.resetModules()
    const { getLoginEnabledColleges } = await import('./registry')

    expect(getLoginEnabledColleges().map((college) => college.id)).toEqual(['icfai'])
  })

  it('appears only when the build explicitly enables it', async () => {
    vi.stubEnv('VITE_CMR_ENABLED', 'true')
    vi.resetModules()
    const { getLoginEnabledColleges } = await import('./registry')

    expect(getLoginEnabledColleges().map((college) => college.id)).toEqual(['icfai', 'cmr'])
  })
})
