import { useEffect, useState } from 'react'
import { getCircleStatus } from '../services/circleApi'

const REFRESH_MS = 60_000

/**
 * How many Friend Circle requests are waiting for this student.
 * Free for every logged-in student. Refreshes every minute and whenever
 * `refreshKey` changes (pass the route path so the count updates after they
 * answer a request and move on).
 */
export default function useCircleWaiting(token, refreshKey, enabled = true) {
  const [waiting, setWaiting] = useState(0)

  useEffect(() => {
    if (!token || !enabled) return undefined
    let live = true
    const load = () => {
      getCircleStatus({ token })
        .then((data) => { if (live) setWaiting(data.incomingRequests || 0) })
        .catch(() => {}) // a missing count never breaks navigation
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [token, refreshKey, enabled])

  return waiting
}
