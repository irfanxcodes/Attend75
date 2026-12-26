/**
 * ContributionSlot: one dashboard slot that holds three cards and moves to
 * the next one every 5 seconds, looping.
 *   1. The contribution card (SupportCard, unchanged)
 *   2. Club events invite
 *   3. Messages invite (signed or anonymous)
 * Cards 2 and 3 show the club event and the message the admin approved, or
 * an invite when there is none. Tapping one opens it in full, or the form to
 * send one (it waits for the admin before it shows).
 *
 * It holds still while a finger, the mouse or keyboard focus is on it, while
 * a sheet is open, while it is off screen or the app is in the background,
 * and during the walkthrough. With "reduce motion" on it never moves by
 * itself; the dots and swipes still work.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import useInView from '../../hooks/useInView'
import useMediaQuery from '../../hooks/useMediaQuery'
import SupportCard from './SupportCard'
import SlotPostSheet from './SlotPostSheet'
import { SlotInviteCard } from './SlotInviteCards'
import { HOLD_MS, SLIDE_MS, getSlotLookForToday, isStillShowing } from './contributionSlotData'
import useLivePosts from './useLivePosts'
import './contributionSlot.css'

const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)'
const NAMES = ['Contribute', 'Club events', 'Messages']
const COUNT = NAMES.length

const StillSupportCard = memo(SupportCard)
const StillInviteCard = memo(SlotInviteCard)
// Where slide i sits while slide `current` shows: 0 in view, 1 to the right, -1 to the left.
function sideOf(i, current) {
  const d = (i - current + COUNT) % COUNT
  if (d === 0) return 0
  return d === 1 ? 1 : -1
}

// The slide in view gets no transform at all, so the contribution card's
// thank-you sheet (position: fixed) still covers the whole screen.
function restTransform(side) {
  return side === 0 ? 'none' : `translateX(${side * 100}%)`
}

function isKeyboardFocus(element) {
  try {
    return element.matches(':focus-visible')
  } catch {
    return false
  }
}

function usePageHidden() {
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.visibilityState === 'hidden')
  useEffect(() => {
    const onChange = () => setHidden(document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return hidden
}

// The walkthrough puts `a75-touring` on <html> while it runs.
function useTouring() {
  const [touring, setTouring] = useState(() => typeof document !== 'undefined' && document.documentElement.classList.contains('a75-touring'))
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return undefined
    const html = document.documentElement
    let last = html.classList.contains('a75-touring')
    const observer = new MutationObserver(() => {
      const now = html.classList.contains('a75-touring')
      if (now === last) return
      last = now
      setTouring(now)
    })
    observer.observe(html, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
  return touring
}

export default function ContributionSlot() {
  const [look] = useState(getSlotLookForToday)
  const [slide, setSlide] = useState({ index: 0, from: 0, animate: false })
  // A new cycle starts the 5 second wait again: after every move, and after
  // the student lets go of the slot.
  const [cycle, setCycle] = useState({ seq: 0, delay: 0 })
  const [pressed, setPressed] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [sheet, setSheet] = useState(null)
  const live = useLivePosts()
  // An event comes down at its show-until time even if the page stays open;
  // the slot re-renders on every move, so this is checked every few seconds.
  const posts = { event: isStillShowing(live.event) ? live.event : null, message: live.message }
  const postsRef = useRef(posts)
  useLayoutEffect(() => { postsRef.current = posts })

  const rootRef = useRef(null)
  const viewRef = useRef(null)
  const slideRefs = useRef([])
  const indexRef = useRef(0)
  const dragRef = useRef(null)
  const suppressClickRef = useRef(false)
  const lastMoveRef = useRef({ at: 0, animate: false })

  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const inView = useInView(rootRef)
  const pageHidden = usePageHidden()
  const touring = useTouring()

  const userHold = pressed || hovered || focused || modalOpen || sheet !== null
  const autoplay = !reduceMotion
  const running = autoplay && !userHold && inView && !pageHidden && !touring

  const go = useCallback((target, { animate = !reduceMotion } = {}) => {
    const index = ((target % COUNT) + COUNT) % COUNT
    if (index === indexRef.current) return
    indexRef.current = index
    lastMoveRef.current = { at: Date.now(), animate }
    setSlide((current) => ({ index, from: current.index, animate }))
    setCycle((current) => ({ seq: current.seq + 1, delay: animate ? SLIDE_MS : 0 }))
  }, [reduceMotion])

  // Place the slides. Neighbours slide; the one that wraps round to the other
  // side jumps, because it is out of view before and after.
  useLayoutEffect(() => {
    slideRefs.current.forEach((element, i) => {
      if (!element) return
      const side = sideOf(i, slide.index)
      const wasSide = sideOf(i, slide.from)
      const slides = slide.animate && Math.abs(side - wasSide) === 1
      element.style.transition = slides ? `transform ${SLIDE_MS}ms ${EASE}` : 'none'
      element.style.transform = restTransform(side)
    })
  }, [slide])

  // The 5 second wait. A pause keeps the time left; a new cycle starts over.
  const timerRef = useRef({ seq: -1, left: HOLD_MS })
  useEffect(() => {
    if (!running) return undefined
    const timer = timerRef.current
    if (timer.seq !== cycle.seq) {
      timer.seq = cycle.seq
      timer.left = HOLD_MS + cycle.delay
    }
    const startedAt = Date.now()
    const id = window.setTimeout(() => {
      timer.left = 0
      go(indexRef.current + 1)
    }, timer.left)
    return () => {
      window.clearTimeout(id)
      timer.left = Math.max(0, timer.left - (Date.now() - startedAt))
    }
  }, [running, cycle, go])

  // Letting go of the slot (finger, mouse, focus or a sheet) gives the card a
  // fresh 5 seconds, counted once the slide that a swipe started is done.
  const restart = useCallback(() => {
    const last = lastMoveRef.current
    const delay = last.animate ? Math.max(0, SLIDE_MS - (Date.now() - last.at)) : 0
    setCycle((current) => ({ seq: current.seq + 1, delay }))
  }, [])

  // A sheet opened from inside a card (the thank-you sheet after "Copy UPI
  // ID") holds the slot, and brings its card into view at rest.
  useEffect(() => {
    const root = rootRef.current
    if (!root || typeof MutationObserver === 'undefined') return undefined
    let wasOpen = false
    const check = () => {
      const dialog = root.querySelector('[aria-modal="true"]')
      if (Boolean(dialog) !== wasOpen) {
        wasOpen = Boolean(dialog)
        setModalOpen(wasOpen)
        if (!wasOpen) {
          // The mouse was on the sheet, not on the slot.
          setHovered(false)
          restart()
        }
      }
      if (!dialog) return
      const owner = slideRefs.current.findIndex((element) => element?.contains(dialog))
      if (owner >= 0 && owner !== indexRef.current) go(owner, { animate: false })
    }
    const observer = new MutationObserver(check)
    observer.observe(root, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [go, restart])

  // ── Swipe ────────────────────────────────────────────────────────────────
  const settle = useCallback(() => {
    slideRefs.current.forEach((element, i) => {
      if (!element) return
      element.style.transition = `transform ${Math.round(SLIDE_MS * 0.6)}ms ${EASE}`
      element.style.transform = restTransform(sideOf(i, indexRef.current))
    })
  }, [])

  const endGesture = useCallback((event, cancelled) => {
    const drag = dragRef.current
    if (!drag || (event && event.pointerId !== drag.id)) return
    dragRef.current = null
    window.removeEventListener('pointermove', drag.onMove)
    window.removeEventListener('pointerup', drag.onUp)
    window.removeEventListener('pointercancel', drag.onCancel)
    setPressed(false)
    if (drag.mode !== 'drag') {
      restart()
      return
    }
    suppressClickRef.current = !cancelled
    const far = Math.min(70, drag.width * 0.2)
    const fast = Math.abs(drag.velocity) > 0.45 && Math.abs(drag.dx) > 24
    if (!cancelled && (drag.dx <= -far || (fast && drag.velocity < 0))) go(indexRef.current + 1, { animate: true })
    else if (!cancelled && (drag.dx >= far || (fast && drag.velocity > 0))) go(indexRef.current - 1, { animate: true })
    else settle()
    restart()
  }, [go, restart, settle])

  const handlePointerDown = (event) => {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return
    if (event.target.closest?.('[aria-modal="true"]')) return
    if (dragRef.current) endGesture(null, true)
    suppressClickRef.current = false
    const drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      dx: 0,
      lastX: event.clientX,
      lastT: performance.now(),
      velocity: 0,
      mode: 'pending',
      width: viewRef.current?.clientWidth || 360,
    }
    drag.onMove = (move) => {
      if (move.pointerId !== drag.id) return
      const dx = move.clientX - drag.x
      const dy = move.clientY - drag.y
      if (drag.mode === 'pending') {
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.2) drag.mode = 'drag'
        else if (Math.abs(dy) > 8) drag.mode = 'scroll'
        else return
      }
      if (drag.mode !== 'drag') return
      const now = performance.now()
      const step = Math.max(1, now - drag.lastT)
      drag.velocity = 0.7 * ((move.clientX - drag.lastX) / step) + 0.3 * drag.velocity
      drag.lastX = move.clientX
      drag.lastT = now
      drag.dx = dx
      slideRefs.current.forEach((element, i) => {
        if (!element) return
        element.style.transition = 'none'
        element.style.transform = `translateX(calc(${sideOf(i, indexRef.current) * 100}% + ${dx}px))`
      })
    }
    drag.onUp = (up) => endGesture(up, false)
    drag.onCancel = (cancel) => endGesture(cancel, true)
    dragRef.current = drag
    window.addEventListener('pointermove', drag.onMove, { passive: true })
    window.addEventListener('pointerup', drag.onUp)
    window.addEventListener('pointercancel', drag.onCancel)
    setPressed(true)
  }

  useEffect(() => () => {
    const drag = dragRef.current
    if (!drag) return
    window.removeEventListener('pointermove', drag.onMove)
    window.removeEventListener('pointerup', drag.onUp)
    window.removeEventListener('pointercancel', drag.onCancel)
  }, [])

  // A swipe is not a tap: drop the click that follows it.
  const handleClickCapture = (event) => {
    if (!suppressClickRef.current) return
    suppressClickRef.current = false
    event.preventDefault()
    event.stopPropagation()
  }

  const handleKeyDown = (event) => {
    if (event.target.closest?.('[aria-modal="true"]')) return
    if (event.key === 'ArrowRight') { event.preventDefault(); go(indexRef.current + 1) }
    if (event.key === 'ArrowLeft') { event.preventDefault(); go(indexRef.current - 1) }
  }

  const openSheet = useCallback((kind) => setSheet({ kind, mode: postsRef.current[kind] ? 'detail' : 'form' }), [])
  const writePost = useCallback((kind) => setSheet({ kind, mode: 'form' }), [])
  const closeSheet = useCallback(() => {
    setSheet(null)
    setHovered(false)
    restart()
  }, [restart])

  // Hover counts only on the slot itself, never on a sheet opened from it.
  const handlePointerOver = (event) => {
    if (event.pointerType !== 'mouse' || event.target.closest?.('[aria-modal="true"]')) return
    setHovered(true)
  }
  const handlePointerLeave = (event) => {
    if (event.pointerType !== 'mouse') return
    setHovered(false)
    restart()
  }

  const current = slide.index
  return (
    <section
      ref={rootRef}
      className="cs-slot"
      data-tour-pause=""
      aria-roledescription="carousel"
      aria-label="Contribute, club events and messages"
      onFocus={(event) => { if (isKeyboardFocus(event.target)) setFocused(true) }}
      onBlur={(event) => {
        if (!focused || rootRef.current?.contains(event.relatedTarget)) return
        setFocused(false)
        restart()
      }}
    >
      <div onKeyDown={handleKeyDown} onPointerOver={handlePointerOver} onPointerLeave={handlePointerLeave}>
        <div
          ref={viewRef}
          className="cs-view"
          aria-live={autoplay ? 'off' : 'polite'}
          onPointerDown={handlePointerDown}
          onClickCapture={handleClickCapture}
          onDragStart={(event) => event.preventDefault()}
        >
          {NAMES.map((name, i) => {
            const off = i !== current
            return (
              <div
                key={name}
                ref={(element) => { slideRefs.current[i] = element }}
                className="cs-slide"
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} of ${COUNT}: ${name}`}
                aria-hidden={off || undefined}
                inert={off || undefined}
                data-off={off ? '' : undefined}
              >
                {i === 0 ? <div><StillSupportCard /></div> : null}
                {i === 1 ? <StillInviteCard kind="event" look={look} post={posts.event} onOpen={openSheet} /> : null}
                {i === 2 ? <StillInviteCard kind="message" look={look} post={posts.message} onOpen={openSheet} /> : null}
              </div>
            )
          })}
        </div>
        <div className="cs-dots">
          {NAMES.map((name, i) => (
            <button
              key={name}
              type="button"
              className="cs-dot"
              aria-label={`Show ${name.toLowerCase()}`}
              aria-current={i === current ? 'true' : undefined}
              onClick={() => go(i)}
            >
              <i>
                {i === current ? (
                  <b
                    key={cycle.seq}
                    data-still={autoplay ? undefined : ''}
                    style={{ '--cs-hold': `${HOLD_MS}ms`, '--cs-delay': `${cycle.delay}ms`, '--cs-play': running ? 'running' : 'paused' }}
                  />
                ) : null}
              </i>
            </button>
          ))}
        </div>
      </div>
      <SlotPostSheet
        kind={sheet?.kind ?? null}
        mode={sheet?.mode}
        post={sheet ? posts[sheet.kind] : null}
        onClose={closeSheet}
        onWrite={writePost}
      />
    </section>
  )
}
