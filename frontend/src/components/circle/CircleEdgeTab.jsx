import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import useAppStore from '../../hooks/useAppStore'
import { useCircleStatus } from '../../hooks/useCircleWaiting'
import { collegeSupports } from '../../colleges/registry'
import CircleRequestToast from './CircleRequestToast'

// Pages where the tab would get in the way.
const HIDDEN_ON = ['/app/circle', '/app/arcade', '/app/shop']

// How long after scrolling stops before the tucked ribbon slides back.
export const RIBBON_RETURN_DELAY_MS = 900

const INK = '#16131F'

// One friend face: a colored circle with two eyes.
function Face({ color, className = '' }) {
  return (
    <span
      aria-hidden="true"
      className={`relative block h-4 w-4 rounded-full border-[1.5px] ${className}`}
      style={{ background: color, borderColor: INK }}
    >
      <span className="absolute left-[3px] top-[5px] h-[2px] w-[2px] rounded-full" style={{ background: INK }} />
      <span className="absolute right-[3px] top-[5px] h-[2px] w-[2px] rounded-full" style={{ background: INK }} />
    </span>
  )
}

/**
 * Whether the page is scrolling right now. Turns false RIBBON_RETURN_DELAY_MS
 * after the last scroll event, so the ribbon tucks away while the student
 * scrolls and comes back once they stop.
 */
function useIsScrolling(enabled) {
  const [isScrolling, setIsScrolling] = useState(false)
  const scrollingRef = useRef(false)

  useEffect(() => {
    if (!enabled) return undefined
    let timer = null
    const onScroll = () => {
      if (!scrollingRef.current) {
        scrollingRef.current = true
        setIsScrolling(true)
      }
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        scrollingRef.current = false
        setIsScrolling(false)
      }, RIBBON_RETURN_DELAY_MS)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.clearTimeout(timer)
      scrollingRef.current = false
    }
  }, [enabled])

  return enabled && isScrolling
}

/**
 * A yellow bookmark ribbon on the right edge of the app. It tells every
 * student, free or paid, that Friend Circle exists, and shows a coral stamp
 * with a count when someone has sent them a request. Tapping it opens the page.
 * A new request also slides in a top banner (CircleRequestToast).
 */
export default function CircleEdgeTab() {
  const { state: { session, user } } = useAppStore()
  const token = session?.token
  const isDemo = user?.authProvider === 'demo'   // demo visitors have no real session
  const isCircleEnabled = collegeSupports(session?.capabilities, 'friendCircle')
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const hidden = HIDDEN_ON.some((path) => pathname.startsWith(path))
  const isShown = Boolean(token) && !hidden && !isDemo && isCircleEnabled
  const { waiting, latestRequest } = useCircleStatus(token, pathname, isCircleEnabled && !hidden && !isDemo)
  const isScrolling = useIsScrolling(isShown)

  if (!isShown) return null

  return (
    <>
    <CircleRequestToast
      latestRequest={latestRequest}
      waiting={waiting}
      collegeId={session?.collegeId}
      rollNumber={user?.rollNumber}
      onOpen={() => navigate('/app/circle')}
    />
    <button
      type="button"
      onClick={() => navigate('/app/circle')}
      aria-label={waiting ? `Friend Circle, ${waiting} request${waiting === 1 ? '' : 's'} waiting` : 'Friend Circle'}
      data-tucked={isScrolling ? 'true' : 'false'}
      // 44px wide tap area; the ribbon itself is 34px and sits on the edge.
      className="a75-ribbon-dock a75-ribbon-button fixed right-0 top-[34%] z-30 flex w-11 justify-end rounded-l-2xl [-webkit-tap-highlight-color:transparent] md:top-1/2"
    >
      <span className="a75-ribbon-in block">
        <span className="a75-ribbon relative block h-[104px] w-[34px]">
          <svg viewBox="0 0 34 104" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
            <path d="M34 1 H10 L1 9 V95 L10 103 H34" fill="#FFE27A" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
          </svg>
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-[7px] pl-1.5">
            <span className="flex flex-col items-center">
              <Face color="#4EF0A0" className="z-[1]" />
              <Face color="#FF8A7A" className="-mt-[5px]" />
            </span>
            <span
              className="font-['Space_Grotesk'] text-[10px] font-bold tracking-[0.2em]"
              style={{ color: INK, writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
            >
              CIRCLE
            </span>
          </span>
          {waiting > 0 && (
            <span
              aria-hidden="true"
              className="a75-ribbon-stamp absolute -left-[9px] -top-2 flex h-[22px] min-w-[22px] items-center justify-center rounded-full border-2 bg-[#FF8A7A] px-1 font-['Space_Grotesk'] text-[11px] font-bold leading-none"
              style={{ borderColor: INK, color: INK }}
            >
              {waiting > 9 ? '9+' : waiting}
            </span>
          )}
        </span>
      </span>
    </button>
    </>
  )
}
