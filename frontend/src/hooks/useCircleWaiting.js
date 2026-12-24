import { useEffect, useState } from 'react'
import { getCircleStatus } from '../services/circleApi'

const REFRESH_MS = 60_000

/**
 * Friend Circle status for the edge tab and the request banner: how many
 * requests are waiting and the newest one ({ rollNumber, name, sentAt }).
 * Free for every logged-in student. Refreshes every minute, when the app
 * comes back to the foreground, and whenever `refreshKey` changes (pass the
 * route path so it updates after they answer a request and move on).
 */
export function useCircleStatus(token, refreshKey, enabled = true) {
  const [status, setStatus] = useState({ waiting: 0, latestRequest: null })

  useEffect(() => {
    if (!token || !enabled) return undefined
    let live = true
    const load = () => {
      getCircleStatus({ token })
        .then((data) => {
          if (!live) return
          setStatus({ waiting: data.incomingRequests || 0, latestRequest: data.latestRequest || null })
        })
        .catch(() => {}) // a missing count never breaks navigation
    }
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    load()
    const timer = setInterval(load, REFRESH_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      live = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [token, refreshKey, enabled])

  return status
}

/** How many Friend Circle requests are waiting for this student. */
export default function useCircleWaiting(token, refreshKey, enabled = true) {
  return useCircleStatus(token, refreshKey, enabled).waiting
}
