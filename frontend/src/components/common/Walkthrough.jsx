import '@fontsource/space-grotesk/700.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, MotionConfig, motion as Motion } from 'framer-motion'
import { notifyWalkthroughDone } from '../../pwa/installCoordinator'
import { setTourActive } from '../../pwa/attentionQueue'
import useAppStore from '../../hooks/useAppStore'
import { calculatePrediction } from '../../utils/calculations'
import Bunky from './bunky/Bunky'
import { buildBunkySteps } from './bunky/bunkySteps'

const WALKTHROUGH_STORAGE_KEY = 'attend75.walkthrough.completed'
const INK = '#16131F'
const STEP_MS = 3000
const MASCOT = 64
const GAP = 10
const EDGE = 12
const SPOT_PAD = 6
const FADE_MS = 280
const HOLE_SPRING = { type: 'spring', stiffness: 260, damping: 30 }

function isDesktopViewport() {
  return typeof window !== 'undefined' && window.innerWidth >= 768
}

/** Bounding box of every visible element matching the selector (tab bar = all tabs). */
function measure(selector) {
  if (!selector) return null
  let box = null
  document.querySelectorAll(selector).forEach((el) => {
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return
    box = box
      ? { left: Math.min(box.left, r.left), top: Math.min(box.top, r.top), right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom) }
      : { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  })
  return box ? { ...box, width: box.right - box.left, height: box.bottom - box.top } : null
}

/** Where Bunky stands and where its speech bubble goes, for a target box. */
function layout(rect, vw, vh) {
  const bubbleW = Math.min(280, vw - EDGE * 2)
  const clampX = (x, w) => Math.max(EDGE, Math.min(x, vw - w - EDGE))
  if (!rect) {
    const mascot = { x: vw / 2 - MASCOT / 2, y: vh * 0.52 }
    return { mascot, bubble: { x: clampX(vw / 2 - bubbleW / 2, bubbleW), y: mascot.y - GAP, width: bubbleW, above: true } }
  }
  const spaceBelow = vh - rect.bottom
  const below = spaceBelow > 230 || spaceBelow > rect.top
  const mascotX = clampX(rect.right - MASCOT - 6, MASCOT)
  const mascotY = below ? rect.bottom + GAP + SPOT_PAD : rect.top - MASCOT - GAP - SPOT_PAD
  const bubbleX = clampX(mascotX + MASCOT / 2 - bubbleW + 40, bubbleW)
  return {
    mascot: { x: mascotX, y: Math.max(EDGE, Math.min(mascotY, vh - MASCOT - EDGE)) },
    bubble: below
      ? { x: bubbleX, y: Math.min(mascotY + MASCOT + 8, vh - 140), width: bubbleW, above: false }
      : { x: bubbleX, y: mascotY - 8, width: bubbleW, above: true },
  }
}

/**
 * First-run tour with Bunky the mascot. Bunky hops to each part of the
 * dashboard and says one line about it, using the student's own numbers.
 * Each step moves on by itself after STEP_MS, or straight away on a tap
 * anywhere. Skip ends it.
 */
function Walkthrough({ onComplete }) {
  const { state: { attendance, selectedTarget, ui } } = useAppStore()
  const uiLoading = Boolean(ui?.isLoading)
  const [isDesktop, setIsDesktop] = useState(isDesktopViewport)
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState(null)
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  const [started, setStarted] = useState(false)
  const [paused, setPaused] = useState(false)
  // False while the page scrolls to the next target; the bubble and timer wait for it.
  const [ready, setReady] = useState(false)
  const finishedRef = useRef(false)
  const [closing, setClosing] = useState(false)

  const steps = useMemo(() => {
    const subjects = attendance.subjects || []
    const prediction = calculatePrediction(subjects, selectedTarget)
    const riskiest = subjects.length
      ? [...subjects].sort((a, b) => (Number(a.percentage) || 0) - (Number(b.percentage) || 0))[0]
      : null
    return buildBunkySteps({
      overall: attendance.overallPercentage,
      target: selectedTarget,
      canMiss: Math.max(0, prediction.canMiss || 0),
      // The walkthrough says "attend the next N to get back to target", the running number
      toAttend: Math.max(0, prediction.recoveryToAttend || 0),
      riskiest: riskiest ? { name: riskiest.shortName || riskiest.name, percentage: riskiest.percentage } : null,
      isDesktop,
    })
  }, [attendance.subjects, attendance.overallPercentage, selectedTarget, isDesktop])

  const step = steps[index]

  const finish = useCallback(() => {
    if (finishedRef.current) return
    finishedRef.current = true
    try { window.localStorage.setItem(WALKTHROUGH_STORAGE_KEY, 'true') } catch { /* storage unavailable */ }
    // Fade out first, then hand the page back. Un-pausing the dashboard
    // happens after the fade, so its cost lands when nothing is moving.
    setClosing(true)
    window.setTimeout(() => {
      notifyWalkthroughDone()
      onComplete?.()
    }, FADE_MS)
  }, [onComplete])

  const indexRef = useRef(0)
  const next = useCallback(() => {
    if (indexRef.current >= steps.length - 1) {
      finish()
      return
    }
    indexRef.current += 1
    setIndex(indexRef.current)
  }, [steps.length, finish])

  // Hold every other popup back from the moment the tour is mounted.
  useEffect(() => {
    setTourActive(true)
    return () => setTourActive(false)
  }, [])

  // Start only when the dashboard is really on screen: done loading, and its
  // cards have finished their entrance (fully opaque, not mid-fade). Then
  // wait for an idle moment. Gives up waiting after 10 s and starts anyway.
  useEffect(() => {
    if (started) return undefined
    // Phone and desktop share the same attendance card
    const firstTarget = '[data-walkthrough="attendance-ring"]'
    const startedAt = Date.now()
    let poll = 0
    let idle = 0
    const isSettled = (el) => {
      for (let node = el; node && node !== document.body; node = node.parentElement) {
        if (Number(getComputedStyle(node).opacity) < 0.99) return false
      }
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    }
    const check = () => {
      const el = document.querySelector(firstTarget)
      const ready = !uiLoading && el && isSettled(el)
      if (ready || Date.now() - startedAt > 10000) {
        const go = () => setStarted(true)
        if (window.requestIdleCallback) idle = window.requestIdleCallback(go, { timeout: 800 })
        else go()
        return
      }
      poll = window.setTimeout(check, 250)
    }
    poll = window.setTimeout(check, 900)
    return () => {
      window.clearTimeout(poll)
      if (idle) window.cancelIdleCallback?.(idle)
    }
  }, [started, uiLoading])

  // Pause the dashboard's loops only while Bunky is actually showing.
  useEffect(() => {
    if (!started) return undefined
    document.documentElement.classList.add('a75-touring')
    return () => document.documentElement.classList.remove('a75-touring')
  }, [started])

  useEffect(() => {
    const onResize = () => {
      setIsDesktop(isDesktopViewport())
      setViewport({ w: window.innerWidth, h: window.innerHeight })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Bring the target into view, then track it while the page settles.
  useEffect(() => {
    if (!started || !step) return undefined
    if (step.target) {
      // Skip steps whose target isn't on screen (no subjects yet, hidden card).
      const el = document.querySelector(step.target)
      if (!el || !measure(step.target)) {
        const skip = window.setTimeout(next, 0)
        return () => window.clearTimeout(skip)
      }
    }
    const el = step.target ? document.querySelector(step.target) : null
    const r = el?.getBoundingClientRect()
    const needsScroll = Boolean(r) && (r.top < 70 || r.bottom > window.innerHeight - 90)
    if (needsScroll) {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' })
    }
     
    // Hide the bubble while the page scrolls to the next target (intentional).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReady(false)
    // Bunky and the spotlight stay on the previous spot until the page has
    // finished scrolling, then hop over together.
    let settled = false
    const update = () => { if (settled) setRect(measure(step.target)) }
    const id = window.setTimeout(() => {
      settled = true
      update()
      setReady(true)
    }, needsScroll ? 650 : 40)
    window.addEventListener('scroll', update, true)
    return () => {
      window.clearTimeout(id)
      window.removeEventListener('scroll', update, true)
    }
  }, [started, step, next])

  // Auto-advance. Pauses while the app is in the background.
  useEffect(() => {
    if (!started || paused || !ready || closing) return undefined
    const id = window.setTimeout(next, STEP_MS)
    return () => window.clearTimeout(id)
  }, [started, paused, ready, closing, index, next])

  useEffect(() => {
    const onVisibility = () => setPaused(document.visibilityState === 'hidden')
    const onKey = (event) => {
      if (event.key === 'Escape') finish()
      else if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowRight') { event.preventDefault(); next() }
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('keydown', onKey)
    }
  }, [finish, next])

  if (!started || !step) return null
  const target = step.target ? rect : null
  if (step.target && !target && ready) return null
  const { mascot, bubble } = layout(target, viewport.w, viewport.h)
  const bunkyAt = mascot
  const hole = target
    ? { x: target.left - SPOT_PAD, y: target.top - SPOT_PAD, width: target.width + SPOT_PAD * 2, height: target.height + SPOT_PAD * 2 }
    : { x: viewport.w / 2, y: viewport.h / 2, width: 0, height: 0 }

  return createPortal(
    <MotionConfig reducedMotion="user">
      <Motion.div
        className="fixed inset-0 z-[200] cursor-pointer select-none"
        initial={{ opacity: 0 }}
        animate={{ opacity: closing ? 0 : 1 }}
        transition={{ duration: FADE_MS / 1000, ease: 'easeOut' }}
        style={{ pointerEvents: closing ? 'none' : 'auto', willChange: 'opacity' }}
        onClick={next}
        role="dialog"
        aria-modal="true"
        aria-label="Bunky shows you around Attend75"
      >
        {/* Dim everything except the thing Bunky is talking about. One SVG
            layer with a mask: moving the hole only repaints this layer, unlike
            a giant box-shadow, which repaints the whole screen each frame. */}
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" style={{ willChange: 'transform' }}>
          <defs>
            <mask id="a75-bunky-hole">
              <rect width="100%" height="100%" fill="white" />
              <Motion.rect
                initial={false}
                animate={hole}
                transition={HOLE_SPRING}
                rx="16"
                fill="black"
              />
            </mask>
          </defs>
          <rect width="100%" height="100%" fill="rgba(10, 8, 24, 0.62)" mask="url(#a75-bunky-hole)" />
          <Motion.rect
            initial={false}
            animate={{ ...hole, opacity: target ? 1 : 0 }}
            transition={HOLE_SPRING}
            rx="16"
            fill="none"
            stroke="#FF916C"
            strokeWidth="3"
          />
        </svg>

        {/* Skip */}
        <button
          type="button"
          onClick={(event) => { event.stopPropagation(); finish() }}
          className="absolute right-4 top-[calc(14px+env(safe-area-inset-top))] rounded-full border-2 bg-white px-3 py-1.5 text-xs font-bold shadow-[2px_2px_0_#16131F]"
          style={{ borderColor: INK, color: INK }}
        >
          Skip
        </button>

        {/* Bunky hops along an arc to each spot */}
        <Motion.div
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0"
          initial={{ x: bunkyAt.x, y: viewport.h + 20 }}
          animate={{ x: bunkyAt.x, y: [null, Math.min(bunkyAt.y, viewport.h) - 46, bunkyAt.y] }}
          transition={{ x: { duration: 0.45, ease: [0.22, 1, 0.36, 1] }, y: { duration: 0.45, times: [0, 0.45, 1], ease: ['easeOut', 'easeIn'] } }}
        >
          <Bunky mood={step.mood} hopKey={ready ? index : -1} size={MASCOT} />
        </Motion.div>

        {/* Speech bubble */}
        <AnimatePresence mode="wait">
          {ready ? (
          <Motion.div
            key={step.id}
            className="pointer-events-none absolute rounded-2xl border-2 bg-white px-3.5 pb-3 pt-2.5 shadow-[3px_3px_0_#16131F]"
            style={{
              left: bubble.x,
              top: bubble.y,
              width: bubble.width,
              borderColor: INK,
              color: INK,
              transformOrigin: bubble.above ? 'bottom right' : 'top right',
              y: bubble.above ? '-100%' : 0,
            }}
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1, transition: { type: 'spring', stiffness: 420, damping: 22, delay: 0.28 } }}
            exit={{ opacity: 0, scale: 0.85, transition: { duration: 0.12 } }}
          >
            <p className="font-['Space_Grotesk'] text-[17px] font-bold leading-tight" aria-live="polite">{step.title}</p>
            <p className="mt-1 text-[12.5px] leading-snug opacity-75">{step.text}</p>
            <div className="mt-2.5 flex items-center gap-2">
              <span className="flex flex-1 gap-1" aria-label={`Step ${index + 1} of ${steps.length}`}>
                {steps.map((s, i) => (
                  <span key={s.id} className="relative h-1 flex-1 overflow-hidden rounded-full bg-[#16131F]/15">
                    {i < index ? <span className="absolute inset-0 bg-[#16131F]" /> : null}
                    {i === index ? (
                      <span
                        className="a75-bunky-timer absolute inset-0 origin-left bg-[#16131F]"
                        style={{ animationDuration: `${STEP_MS}ms`, animationPlayState: paused ? 'paused' : 'running' }}
                      />
                    ) : null}
                  </span>
                ))}
              </span>
              <span className="shrink-0 font-mono text-[9.5px] font-bold uppercase tracking-wider opacity-45">tap to skip ahead</span>
            </div>
          </Motion.div>
          ) : null}
        </AnimatePresence>
      </Motion.div>
    </MotionConfig>,
    document.body,
  )
}

/**
 * Check if walkthrough has been completed.
 */
export function hasCompletedWalkthrough() {
  try {
    return window.localStorage.getItem(WALKTHROUGH_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

export default Walkthrough
