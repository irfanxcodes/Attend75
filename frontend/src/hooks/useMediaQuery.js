import { useEffect, useState } from 'react'

function matches(query) {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches
}

/** True while the CSS media query matches, e.g. '(min-width: 768px)'. */
export default function useMediaQuery(query) {
  const [isMatch, setIsMatch] = useState(() => matches(query))

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const list = window.matchMedia(query)
    const onChange = () => setIsMatch(list.matches)
    onChange()
    list.addEventListener?.('change', onChange)
    return () => list.removeEventListener?.('change', onChange)
  }, [query])

  return isMatch
}

/** Same breakpoint as Tailwind's `md:` (768px). */
export const DESKTOP_QUERY = '(min-width: 768px)'
