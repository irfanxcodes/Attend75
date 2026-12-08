import { useEffect, useState } from 'react'

/** True while the element is on screen. Used to pause looping animations off screen. */
function useInView(ref) {
  const [inView, setInView] = useState(true)

  useEffect(() => {
    const node = ref.current
    if (!node || typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0 })
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref])

  return inView
}

export default useInView
