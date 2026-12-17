import { Users } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import useAppStore from '../../hooks/useAppStore'
import useCircleWaiting from '../../hooks/useCircleWaiting'
import { collegeSupports } from '../../colleges/registry'

// Pages where the tab would get in the way.
const HIDDEN_ON = ['/app/circle', '/app/arcade', '/app/shop']

/**
 * A slim tab on the right edge of the app. It tells every student, free or paid,
 * that Friend Circle exists, and pulses with a count when someone has sent them a
 * request. Tapping it opens the page.
 */
export default function CircleEdgeTab() {
  const { state: { session, user } } = useAppStore()
  const token = session?.token
  const isDemo = user?.authProvider === 'demo'   // demo visitors have no real session
  const isCircleEnabled = collegeSupports(session?.capabilities, 'friendCircle')
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const hidden = HIDDEN_ON.some((path) => pathname.startsWith(path))
  const waiting = useCircleWaiting(token, pathname, isCircleEnabled && !hidden && !isDemo)

  if (!token || hidden || isDemo || !isCircleEnabled) return null

  return (
    <button
      type="button"
      onClick={() => navigate('/app/circle')}
      aria-label={waiting ? `Friend Circle, ${waiting} request${waiting === 1 ? '' : 's'} waiting` : 'Friend Circle'}
      className={`fixed right-0 top-[34%] z-30 flex w-9 flex-col items-center gap-2 rounded-l-2xl border border-r-0 bg-[#1B1A22]/95 py-3 shadow-[0_8px_24px_rgba(0,0,0,0.35)] backdrop-blur transition-transform active:scale-95 md:top-1/2 ${
        waiting ? 'border-[#7C8CFF]/70' : 'border-white/15'
      }`}
    >
      <Users className="h-4 w-4 text-[#7C8CFF]" strokeWidth={2.4} />
      <span
        className="font-['Space_Grotesk'] text-[11px] font-bold tracking-[0.18em] text-[#CFC5E8]"
        style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
      >
        CIRCLE
      </span>
      {waiting > 0 && (
        <span className="relative flex h-5 min-w-5 items-center justify-center">
          <span className="absolute inset-0 rounded-full bg-[#3F5BDB] opacity-70 motion-safe:animate-ping" aria-hidden="true" />
          <span className="relative flex h-5 min-w-5 items-center justify-center rounded-full bg-[#3F5BDB] px-1 text-[11px] font-bold text-white">
            {waiting}
          </span>
        </span>
      )}
    </button>
  )
}
