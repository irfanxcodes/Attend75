import { useEffect, useState } from 'react'
import useAppStore from '../../hooks/useAppStore'
import { fetchLivePosts } from '../../services/dashboardPostsApi'

const LIVE_REFRESH_MS = 5 * 60 * 1000
const NO_POSTS = { event: null, message: null }

// The last approved posts per college, so coming back to the dashboard shows
// them straight away while they are fetched again.
const liveCache = new Map()

/** For tests. */
export function resetLivePostsCache() {
  liveCache.clear()
}

/**
 * The approved club event and message for the student's college. Fetched on
 * open, when the app comes back to the front, and every 5 minutes. Guests
 * (demo mode) see their college's posts too.
 */
export default function useLivePosts() {
  const { state: { session, user } } = useAppStore()
  const isDemo = user?.authProvider === 'demo'
  const token = isDemo ? null : session?.token || null
  const collegeId = session?.collegeId || 'icfai'
  const [live, setLive] = useState(() => liveCache.get(collegeId) || NO_POSTS)
  useEffect(() => {
    let alive = true
    const load = () => {
      fetchLivePosts({ token, collegeId })
        .then((posts) => {
          liveCache.set(collegeId, posts)
          if (alive) setLive(posts)
        })
        .catch(() => { /* keep what is shown */ })
    }
    load()
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    const timer = window.setInterval(load, LIVE_REFRESH_MS)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(timer)
    }
  }, [token, collegeId])
  return live
}
