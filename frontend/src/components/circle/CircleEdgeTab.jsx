import { useEffect, useState } from 'react'
import { Users } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import useAppStore from '../../hooks/useAppStore'
import { getCircleStatus } from '../../services/circleApi'

const REFRESH_MS = 60_000
// Pages where the tab would get in the way.
const HIDDEN_ON = ['/app/circle', '/app/arcade']

/**
 * A slim tab on the right edge of the app. It tells students Attendance Circle
 * exists and shows how many friend requests are waiting. Tapping it opens the page.
 */
export default function CircleEdgeTab() {
  const { state: { session } } = useAppStore()
  const token = session?.token
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [waiting, setWaiting] = useState(0)
  const hidden = HIDDEN_ON.some((path) => pathname.startsWith(path))

  useEffect(() => {
    if (!token || hidden) return undefined
    let cancelled = false
    const load = () => {
      getCircleStatus({ token })
        .then((data) => { if (!cancelled) setWaiting(data.incomingRequests || 0) })
        .catch(() => {}) // the tab still works without a count
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [token, hidden])

  if (!token || hidden) return null

  return (
    <button
      type="button"
      onClick={() => navigate('/app/circle')}
      aria-label={waiting ? `Attendance Circle, ${waiting} request${waiting === 1 ? '' : 's'} waiting` : 'Attendance Circle'}
      className="fixed right-0 top-[34%] z-30 flex w-9 flex-col items-center gap-2 rounded-l-2xl border border-r-0 border-white/15 bg-[#1B1A22]/95 py-3 shadow-[0_8px_24px_rgba(0,0,0,0.35)] backdrop-blur transition-transform active:scale-95 md:top-1/2"
    >
      <Users className="h-4 w-4 text-[#7C8CFF]" strokeWidth={2.4} />
      <span
        className="font-['Space_Grotesk'] text-[11px] font-bold tracking-[0.18em] text-[#CFC5E8]"
        style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
      >
        CIRCLE
      </span>
      {waiting > 0 && (
        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#3F5BDB] px-1 text-[11px] font-bold text-white">
          {waiting}
        </span>
      )}
    </button>
  )
}
