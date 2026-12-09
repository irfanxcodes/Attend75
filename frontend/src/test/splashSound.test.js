import { afterEach, describe, expect, it, vi } from 'vitest'
import { canAutoplaySplashSound, splashSoundSupport } from '../utils/splashSound'

function setDevice({ ua, modes = [], maxTouchPoints = 0, platform = 'Linux' }) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
  Object.defineProperty(navigator, 'maxTouchPoints', { value: maxTouchPoints, configurable: true })
  window.matchMedia = (q) => ({ matches: modes.some((m) => q.includes(m)) })
}

describe('splashSoundSupport', () => {
  afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

  it('plays in the installed app on Android', () => {
    setDevice({ ua: 'Mozilla/5.0 (Linux; Android 14) Chrome/130', modes: ['standalone'] })
    expect(splashSoundSupport()).toBe('yes')
    expect(canAutoplaySplashSound()).toBe(true)
  })

  it('counts a desktop app with the title bar hidden as installed', () => {
    setDevice({ ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', modes: ['window-controls-overlay'] })
    expect(splashSoundSupport()).toBe('yes')
  })

  it('needs installing in a browser tab', () => {
    setDevice({ ua: 'Mozilla/5.0 (Linux; Android 14) Chrome/130' })
    expect(splashSoundSupport()).toBe('install')
  })

  it('is never available on iPhone, even installed', () => {
    setDevice({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', modes: ['standalone'] })
    expect(splashSoundSupport()).toBe('never')
  })

  it('respects the off switch', () => {
    setDevice({ ua: 'Mozilla/5.0 (Linux; Android 14) Chrome/130', modes: ['standalone'] })
    localStorage.setItem('attend75.sound', 'off')
    expect(canAutoplaySplashSound()).toBe(false)
  })
})
