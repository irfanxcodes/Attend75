import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import '@fontsource/doto/900.css'
import '@fontsource/space-grotesk/700.css'
import '@fontsource/jetbrains-mono/500.css'
import { canAutoplaySplashSound, createSplashAudio, easeOutCubic, playSplashSound } from '../utils/splashSound'
import './Splash.css'

// Timeline in ms from the moment the animation starts:
//    0  counter runs 00% -> 75%, bar fills to the 75 mark, ticks slow down
//  600  lock: 75% flashes orange, beep
//  780  "75%" slides into the A75 logo, ATTEND75 appears
// 1250  fade out, then /login
const COUNT_MS = 600
const LOGO_AT_MS = 780
const EXIT_AT_MS = 1250
const EXIT_DURATION_MS = 240
const REDUCED_MOTION_EXIT_AT_MS = 700
// Never hold the first frame longer than this while fonts or audio get ready.
const START_WAIT_MAX_MS = 500

const INK = '#0A0A0A'
// index.html adds this class on "/" so the page is dark before React loads.
const BOOT_CLASS = 'a75-splash-boot'
const FONTS = ['900 96px "Doto"', '700 14px "Space Grotesk"', '500 11px "JetBrains Mono"']

// Dev only: /?preview waits for a tap (a tap is a user gesture, so the browser
// allows sound), stays on the splash, and replays on every tap. In production
// builds import.meta.env.DEV is false, so this and the preview code are removed.
const IS_PREVIEW =
  import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('preview')

function getThemeMeta() {
  return document.querySelector('meta[name="theme-color"]')
}

function Splash() {
  const navigate = useNavigate()
  const [phase, setPhase] = useState('idle') // idle | count | lock | logo
  const [isExiting, setIsExiting] = useState(false)
  const exitingRef = useRef(false)
  const navTimerRef = useRef(0)
  const audioRef = useRef(null)
  const digitsRef = useRef(null)
  const fillRef = useRef(null)
  const isPlaying = phase !== 'idle'
  const isPreview = IS_PREVIEW

  const releaseChrome = useCallback(() => {
    document.documentElement.classList.remove(BOOT_CLASS)
    const meta = getThemeMeta()
    const original = meta?.getAttribute('data-a75-original')
    if (meta && original) meta.setAttribute('content', original)
  }, [])

  const exit = useCallback(() => {
    if (exitingRef.current) return
    exitingRef.current = true
    setIsExiting(true)
    // Reveal the normal app background behind the fading splash.
    releaseChrome()
    navTimerRef.current = window.setTimeout(() => navigate('/login', { replace: true }), EXIT_DURATION_MS)
  }, [navigate, releaseChrome])

  const replay = useCallback(() => {
    audioRef.current?.close().catch(() => {})
    audioRef.current = createSplashAudio()
    audioRef.current?.resume().catch(() => {})
    if (digitsRef.current) digitsRef.current.textContent = '00'
    if (fillRef.current) fillRef.current.style.width = '0%'
    setPhase('idle')
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => setPhase('count')))
  }, [])

  // Setup: status bar color, preloading, then start on a clean frame.
  useEffect(() => {
    if (isPreview) return undefined

    // Reset for React StrictMode's mount-unmount-mount in development.
    exitingRef.current = false

    const meta = getThemeMeta()
    if (meta) {
      if (!meta.hasAttribute('data-a75-original')) meta.setAttribute('data-a75-original', meta.getAttribute('content') || '')
      meta.setAttribute('content', INK)
    }

    // Warm the login chunk so the hand-off has nothing to wait for.
    import('./Login').catch(() => {})

    // Only create audio where it can actually play. Creating an AudioContext
    // can block for a few hundred ms, so it happens before the animation.
    const audio = canAutoplaySplashSound() ? createSplashAudio() : null
    audioRef.current = audio

    // Hold everything invisible until the fonts are ready (no fallback-font
    // flash) and two frames have painted (no stutter from start-up work).
    let done = false
    let raf1 = 0
    let raf2 = 0
    let waitTimer = 0
    const start = () => {
      if (done) return
      done = true
      window.clearTimeout(waitTimer)
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => setPhase('count'))
      })
    }
    waitTimer = window.setTimeout(start, START_WAIT_MAX_MS)
    const fontsReady = document.fonts ? Promise.all(FONTS.map((font) => document.fonts.load(font))) : null
    Promise.all([fontsReady, audio ? audio.resume() : null]).then(start, start)

    const onKeyDown = (event) => {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'Escape') exit()
    }
    window.addEventListener('keydown', onKeyDown)

    return () => {
      done = true
      window.clearTimeout(waitTimer)
      window.cancelAnimationFrame(raf1)
      window.cancelAnimationFrame(raf2)
      window.clearTimeout(navTimerRef.current)
      window.removeEventListener('keydown', onKeyDown)
      if (audioRef.current) {
        audioRef.current.close().catch(() => {})
        audioRef.current = null
      }
      releaseChrome()
    }
  }, [exit, isPreview, releaseChrome])

  // The animation clock. Counter, sound and phases are all timed from here.
  useEffect(() => {
    if (!isPlaying) return undefined
    const startedAt = performance.now()
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

    let stopSound = () => {}
    if (audioRef.current) {
      // playSplashSound now owns the context and closes it when done.
      stopSound = playSplashSound(audioRef.current, {
        hitAtMs: reduceMotion ? 80 : COUNT_MS,
        startedAt,
        withTicks: !reduceMotion,
      })
      audioRef.current = null
    }

    const timers = []
    let raf = 0
    if (reduceMotion) {
      if (digitsRef.current) digitsRef.current.textContent = '75'
      timers.push(window.setTimeout(() => setPhase('logo'), 0))
      if (!isPreview) timers.push(window.setTimeout(exit, REDUCED_MOTION_EXIT_AT_MS))
    } else {
      // Written straight to the DOM: one React render per frame is not needed.
      const step = (now) => {
        const t = Math.min(1, (now - startedAt) / COUNT_MS)
        const progress = easeOutCubic(t)
        if (digitsRef.current) digitsRef.current.textContent = String(Math.round(progress * 75)).padStart(2, '0')
        if (fillRef.current) fillRef.current.style.width = `${progress * 75}%`
        if (t < 1) raf = window.requestAnimationFrame(step)
        else setPhase('lock')
      }
      raf = window.requestAnimationFrame(step)
      timers.push(window.setTimeout(() => setPhase('logo'), LOGO_AT_MS))
      if (!isPreview) timers.push(window.setTimeout(exit, EXIT_AT_MS))
    }

    return () => {
      window.cancelAnimationFrame(raf)
      timers.forEach((id) => window.clearTimeout(id))
      stopSound()
    }
  }, [isPlaying, isPreview, exit])

  return (
    <section
      className={`a75-splash a75-splash--${phase}${isExiting ? ' a75-splash--exit' : ''}`}
      onPointerDown={isPreview ? replay : exit}
      aria-label="Attend75 is starting"
    >
      <div className="a75s-stage">
        <div className="a75s-glow" aria-hidden="true" />
        <div className="a75s-display" aria-hidden="true">
          <span className="a75s-cell a75s-cell--a">A</span>
          <span className="a75s-digits" ref={digitsRef}>00</span>
          <span className="a75s-cell a75s-cell--pct">%</span>
        </div>

        <div className="a75s-bar" aria-hidden="true">
          <div className="a75s-fill" ref={fillRef} />
          <div className="a75s-mark" />
        </div>

        <p className="a75s-word">ATTEND75</p>
        <p className="a75s-label">
          SYNCING ATTENDANCE<span className="a75s-caret">_</span>
        </p>
      </div>
      {isPreview ? <p className="a75s-preview">PREVIEW · TAP TO {isPlaying ? 'REPLAY' : 'PLAY'}</p> : null}
    </section>
  )
}

export default Splash
