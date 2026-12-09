// Splash sound: digital ticks that slow down with the 00% -> 75% counter,
// then one clean beep when it locks at 75%. Synthesized with Web Audio, so
// there is no audio file to download.
//
// Browsers only allow sound before a user gesture in some cases: an installed
// PWA on Android or desktop Chrome, or after the user has already interacted
// with the page. iOS never allows it, installed or not. canAutoplaySplashSound() checks for those
// cases, because creating an AudioContext is not free: on a cold start
// Chrome blocks the main thread for a few hundred ms inside the constructor.
//
// Users can turn it off with localStorage 'attend75.sound' = 'off'.

const SOUND_PREF_KEY = 'attend75.sound'

export function isSplashSoundEnabled() {
  try {
    return window.localStorage.getItem(SOUND_PREF_KEY) !== 'off'
  } catch {
    return true
  }
}

export const easeOutCubic = (t) => 1 - (1 - t) ** 3

const TICK_STEPS = 15 // one tick every 5%

/**
 * Schedules the sound on any BaseAudioContext (also OfflineAudioContext, so
 * it can be rendered and measured in tests). Events already in the past are
 * skipped.
 * @param {BaseAudioContext} ctx
 * @param {number} start     context time when the counter started
 * @param {number} hitIn     seconds from `start` until the counter locks at 75%
 * @param {boolean} withTicks
 */
export function scheduleSplashSound(ctx, start, hitIn, withTicks = true) {
  const hit = start + hitIn
  const now = ctx.currentTime

  const master = ctx.createGain()
  master.gain.value = 0.8
  const soften = ctx.createBiquadFilter()
  soften.type = 'lowpass'
  soften.frequency.value = 6500
  soften.connect(master)
  master.connect(ctx.destination)

  // 1. Ticks at every 5%, timed with the counter's ease-out curve, so they
  //    start as a fast ratchet and slow down as it nears 75.
  if (withTicks) {
    for (let k = 1; k < TICK_STEPS; k++) {
      const at = start + (1 - Math.cbrt(1 - k / TICK_STEPS)) * hitIn // inverse of easeOutCubic
      if (at <= now) continue
      const osc = ctx.createOscillator()
      osc.type = 'square'
      osc.frequency.value = 2000 + k * 45
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0.0001, at)
      gain.gain.exponentialRampToValueAtTime(0.06, at + 0.002)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.018)
      osc.connect(gain)
      gain.connect(soften)
      osc.start(at)
      osc.stop(at + 0.03)
    }
  }

  // 2. The beep: a clean A6 sine with a touch of square for a digital edge.
  if (hit > now) {
    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, hit)
    env.gain.exponentialRampToValueAtTime(0.22, hit + 0.004)
    env.gain.setValueAtTime(0.22, hit + 0.09)
    env.gain.exponentialRampToValueAtTime(0.0001, hit + 0.22)
    env.connect(soften)
    ;[
      { type: 'sine', level: 1 },
      { type: 'square', level: 0.08 },
    ].forEach(({ type, level }) => {
      const osc = ctx.createOscillator()
      osc.type = type
      osc.frequency.value = 1760
      const gain = ctx.createGain()
      gain.gain.value = level
      osc.connect(gain)
      gain.connect(env)
      osc.start(hit)
      osc.stop(hit + 0.25)
    })
  }

  return hit + 0.35 // when everything has died out
}

function isIOS() {
  return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

// Any installed-app display mode, not only "standalone": desktop Chrome
// reports "window-controls-overlay" when the title bar is hidden.
function isInstalledApp() {
  const modes = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay']
  return modes.some((mode) => window.matchMedia?.(`(display-mode: ${mode})`).matches) || window.navigator.standalone === true
}

/**
 * Where the splash sound can play on this device:
 * 'yes' (installed app on Android / desktop), 'install' (browser tab, would
 * work once installed), 'never' (iPhone / iPad block sound before a tap).
 */
export function splashSoundSupport() {
  if (typeof window === 'undefined') return 'never'
  if (isIOS()) return 'never'
  return isInstalledApp() ? 'yes' : 'install'
}

export function canAutoplaySplashSound() {
  if (typeof window === 'undefined' || !isSplashSoundEnabled()) return false
  if (navigator.userActivation?.hasBeenActive) return true
  return splashSoundSupport() === 'yes'
}

/** Creates the AudioContext up front (synchronous and possibly slow). */
export function createSplashAudio() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext
  if (!AudioCtx) return null
  try {
    return new AudioCtx({ latencyHint: 'interactive' })
  } catch {
    return null
  }
}

/**
 * Plays the splash sound in sync with an animation that started at `startedAt`
 * (a performance.now() timestamp). Takes ownership of `ctx` and closes it when
 * done. Returns a cancel function that only stops a sound that has not started.
 */
export function playSplashSound(ctx, { hitAtMs, startedAt = performance.now(), withTicks = true }) {
  let closed = false
  let started = false
  let closeTimer = 0
  const close = () => {
    if (closed) return
    closed = true
    window.clearTimeout(closeTimer)
    ctx.close().catch(() => {})
  }

  const start = () => {
    if (closed || started || ctx.state !== 'running') return
    const elapsedS = (performance.now() - startedAt) / 1000
    if (elapsedS >= hitAtMs / 1000) {
      close() // too late for the beep; stay silent rather than play off-beat
      return
    }
    started = true
    const end = scheduleSplashSound(ctx, ctx.currentTime - elapsedS, hitAtMs / 1000, withTicks)
    closeTimer = window.setTimeout(close, (end - ctx.currentTime) * 1000 + 100)
  }

  // Start from a microtask so a synchronous cancel (React StrictMode's double
  // effect in development) wins before anything is scheduled.
  ctx.resume().then(start).catch(() => {})
  // Some browsers resolve resume() before the state flips; catch that too.
  ctx.onstatechange = () => { if (ctx.state === 'running') start() }
  // A cold start can take a few hundred ms to get the audio device running.
  // Keep waiting until the beep is due; start() skips anything already past,
  // so a late start drops the early ticks but still plays the beep on time.
  // Autoplay blocked after all: give up quietly then.
  const waitMs = Math.max(0, hitAtMs - (performance.now() - startedAt))
  window.setTimeout(() => {
    if (!started && ctx.state !== 'running') close()
  }, waitMs)

  return () => {
    if (!started) close()
  }
}
