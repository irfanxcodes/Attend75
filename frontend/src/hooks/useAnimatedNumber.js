import { useEffect, useRef, useState } from 'react'

const easeOutCubic = (t) => 1 - (1 - t) ** 3

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * Animates from the previous value to `value` (from `from` on first render).
 * Returns the in-between number for the current frame. Returns the value
 * directly when the phone asks for reduced motion.
 */
function useAnimatedNumber(value, { duration = 800, from = 0 } = {}) {
  const target = Number.isFinite(value) ? value : 0
  const reduced = prefersReducedMotion()
  const [shown, setShown] = useState(from)
  const shownRef = useRef(from)

  useEffect(() => {
    if (reduced) return undefined
    const start = shownRef.current
    if (start === target) return undefined
    let raf = 0
    const startedAt = performance.now()
    const step = (now) => {
      const t = Math.min(1, (now - startedAt) / duration)
      const next = t >= 1 ? target : start + (target - start) * easeOutCubic(t)
      shownRef.current = next
      setShown(next)
      if (t < 1) raf = window.requestAnimationFrame(step)
    }
    raf = window.requestAnimationFrame(step)
    return () => window.cancelAnimationFrame(raf)
  }, [target, duration, reduced])

  return reduced ? target : shown
}

export default useAnimatedNumber
