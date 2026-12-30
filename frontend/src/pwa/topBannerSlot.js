import { useEffect, useState, useSyncExternalStore } from 'react'

/**
 * The top-of-screen banner spot (Friend Circle requests, Arcade "beaten"
 * news). One banner holds it at a time; the next waits until it leaves,
 * plus a short gap so the two never overlap while one slides out.
 */
export const TOP_BANNER_GAP_MS = 450

const slot = { holder: null, freeAt: 0 }
const listeners = new Set()

function emit() {
  listeners.forEach((fn) => fn())
}

function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function getHolder() {
  return slot.holder
}

function release(name) {
  if (slot.holder !== name) return
  slot.holder = null
  slot.freeAt = Date.now() + TOP_BANNER_GAP_MS
  emit()
}

/** True while `name` may show its banner. Pass `wanted` = it has one to show. */
export function useTopBannerSlot(name, wanted) {
  const holder = useSyncExternalStore(subscribe, getHolder, getHolder)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!wanted) {
      release(name)
      return undefined
    }
    if (slot.holder !== null) return undefined
    const wait = slot.freeAt - Date.now()
    if (wait > 0) {
      const id = window.setTimeout(() => setRetry((n) => n + 1), wait)
      return () => window.clearTimeout(id)
    }
    slot.holder = name
    emit()
    return undefined
  }, [name, wanted, holder, retry])

  useEffect(() => () => release(name), [name])

  return wanted && holder === name
}

/** Test helper. */
export function __resetTopBannerSlot() {
  slot.holder = null
  slot.freeAt = 0
  emit()
}
