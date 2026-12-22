import { useEffect, useRef, useState } from 'react'

/** Counts from the last shown number to `value` with an ease-out, after an optional delay. */
export default function CountUp({ value, duration = 900, delay = 0 }) {
  const [shown, setShown] = useState(0)
  const fromRef = useRef(0)
  useEffect(() => {
    const from = fromRef.current
    let frame = 0
    let start = 0
    const tick = (now) => {
      if (!start) start = now + delay
      const progress = Math.min(1, Math.max(0, (now - start) / duration))
      const current = Math.round(from + (value - from) * (1 - (1 - progress) ** 3))
      fromRef.current = current
      setShown(current)
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [delay, duration, value])
  return shown
}
