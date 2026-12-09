/**
 * Attention queue: decides when each popup may appear, so a new student
 * sees one thing at a time instead of a tour, an install prompt and a
 * notification prompt all at once.
 *
 * Rules:
 *   1. Nothing shows until the first-run tour (Bunky) is finished, or
 *      while it is running (it can also be replayed with ?tour).
 *   2. One popup at a time. A popup holds its turn until it closes.
 *   3. Quiet gaps: TOUR_GAP_MS after the tour, POPUP_GAP_MS after a popup.
 *   4. At most MAX_PER_SESSION prompts per app open; the rest wait for
 *      the next visit.
 *   5. When several are waiting, the highest priority goes first.
 *
 * Usage:
 *   const cancel = requestTurn('install', { priority: 2, onGranted: () => setShow(true) })
 *   ...when the popup closes: releaseTurn('install')
 */
import { isWalkthroughDone } from './installCoordinator'

export const TOUR_GAP_MS = 12000
export const POPUP_GAP_MS = 30000
export const MAX_PER_SESSION = 2
// Requests arriving this close together compete on priority.
const BATCH_MS = 400

const waiting = new Map() // name -> { priority, onGranted, order }
let holder = null
let tourActive = false
let quietUntil = 0
let shownThisSession = 0
let order = 0
let lastRequestAt = 0
let timer = 0
const listeners = new Set()

function now() {
  return Date.now()
}

function emit() {
  listeners.forEach((fn) => fn())
}

function schedule() {
  window.clearTimeout(timer)
  if (holder || tourActive || !waiting.size) return
  if (!isWalkthroughDone()) return
  if (shownThisSession >= MAX_PER_SESSION) return
  const wait = Math.max(quietUntil - now(), BATCH_MS - (now() - lastRequestAt))
  if (wait > 0) {
    timer = window.setTimeout(schedule, wait + 50)
    return
  }
  const [name, entry] = [...waiting.entries()].sort((a, b) => b[1].priority - a[1].priority || a[1].order - b[1].order)[0]
  waiting.delete(name)
  holder = name
  if (entry.counts) shownThisSession += 1
  emit()
  entry.onGranted()
  if (!entry.holds) releaseTurn(name)
}

/**
 * Ask for a turn. `onGranted` runs once it's this popup's turn.
 * `holds: false` is for inline, non-blocking things (the Instagram card):
 * they wait their turn but don't block others afterwards beyond the gap.
 * `counts: false` keeps them out of the per-session cap.
 * Returns a cancel function.
 */
export function requestTurn(name, { priority = 1, onGranted, holds = true, counts = true }) {
  waiting.set(name, { priority, onGranted, holds, counts, order: order++ })
  lastRequestAt = now()
  schedule()
  return () => {
    waiting.delete(name)
    if (holder === name) releaseTurn(name)
  }
}

/** The popup closed (or never really showed). Starts the quiet gap. */
export function releaseTurn(name) {
  if (holder !== name) return
  holder = null
  quietUntil = Math.max(quietUntil, now() + POPUP_GAP_MS)
  emit()
  schedule()
}

/** Called by the tour when it starts and ends. */
export function setTourActive(active) {
  if (tourActive === active) return
  tourActive = active
  if (!active) quietUntil = Math.max(quietUntil, now() + TOUR_GAP_MS)
  emit()
  schedule()
}

export function isTourActive() {
  return tourActive
}

/** Subscribe to queue changes (tour start/end, turns). Returns unsubscribe. */
export function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// The tour can finish in another component; re-check then.
if (typeof window !== 'undefined') {
  window.addEventListener('attend75:walkthrough-done', () => schedule())
}

/** Test helper: reset all state. */
export function __resetAttentionQueue() {
  window.clearTimeout(timer)
  waiting.clear()
  holder = null
  tourActive = false
  quietUntil = 0
  shownThisSession = 0
  order = 0
  lastRequestAt = 0
}
