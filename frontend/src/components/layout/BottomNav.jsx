import { useEffect, useMemo, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import { Award, Bell, BookOpen, CalendarDays, House, User } from 'lucide-react'
import '@fontsource/space-grotesk/700.css'
import useAppStore from '../../hooks/useAppStore'
import LiquidTabBar from './LiquidTabBar'
import { fetchNoticeStats } from '../../services/noticesApi'

const STUDYME_BETA_NOTICE_KEY = 'attend75.studyme.betaNotice.v2'

const navItems = [
  { label: 'Home',    to: '/app/dashboard', icon: House },
  { label: 'History', to: '/app/history',   icon: CalendarDays },
  { label: 'Study',   to: '/app/study',     icon: BookOpen },
  { label: 'Notices', to: '/app/notices',   icon: Bell },
  { label: 'Marks',   to: '/app/marks',     icon: Award },
]
const RING_C = 2 * Math.PI * 19.5

function walkthroughId(to) {
  if (to.endsWith('/history')) return 'nav-history'
  if (to.endsWith('/study')) return 'nav-study'
  if (to.endsWith('/notices')) return 'nav-notices'
  if (to.endsWith('/marks')) return 'nav-marks'
  return undefined
}

function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'A'
  if (parts.length === 1) return parts[0][0].toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

function BottomNav() {
  const navigate = useNavigate()
  const location = useLocation()
  const [showStudyMeModal, setShowStudyMeModal] = useState(false)
  const { state: { user, session, attendance, selectedTarget } } = useAppStore()
  const [unreadNotices, setUnreadNotices] = useState(0)
  const isProfileActive = location.pathname.startsWith('/app/profile')
  const isOnNotices = location.pathname.startsWith('/app/notices')
  // Only real names give initials; a roll number alone shows the person icon
  const displayName = user?.portalName || user?.name || ''
  const initials = /[A-Za-z]/.test(displayName) ? initialsOf(displayName) : null
  const ringPct = Math.max(0, Math.min(100, Number(attendance?.overallPercentage) || 0))
  const ringColor = ringPct >= (Number(selectedTarget) || 75) ? '#4EF0A0' : ringPct >= 60 ? '#FFB23E' : '#FF5B5B'

  // Unread badge on Notices: refresh on open and whenever you leave the Notices page
  useEffect(() => {
    if (!session?.token || user?.authProvider === 'demo' || isOnNotices) return undefined
    let cancelled = false
    fetchNoticeStats({ token: session.token })
      .then((stats) => { if (!cancelled) setUnreadNotices(Number(stats?.unread) || 0) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [session?.token, user?.authProvider, isOnNotices])

  // Tapping the tab you're already on scrolls that page back to the top
  const handleSameTab = (event, active) => {
    if (!active) return
    event.preventDefault()
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const isStudyRouteActive = useMemo(() => {
    return (
      location.pathname === '/study' ||
      location.pathname.startsWith('/study/') ||
      location.pathname === '/app/study' ||
      location.pathname.startsWith('/app/study/')
    )
  }, [location.pathname])

  const [hasSeenStudyMeNotice, setHasSeenStudyMeNotice] = useState(() => {
    try {
      return window.localStorage.getItem(STUDYME_BETA_NOTICE_KEY) === 'seen'
    } catch {
      return false
    }
  })

  useEffect(() => {
    if (!showStudyMeModal) {
      return undefined
    }

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [showStudyMeModal])

  const markStudyMeNoticeSeen = () => {
    try {
      window.localStorage.setItem(STUDYME_BETA_NOTICE_KEY, 'seen')
    } catch {
      // Ignore storage failures and keep navigation usable.
    }
    setHasSeenStudyMeNotice(true)
  }

  const closeStudyMeModal = () => {
    setShowStudyMeModal(false)
    markStudyMeNoticeSeen()
  }

  const continueToStudyMe = () => {
    closeStudyMeModal()
    navigate(location.pathname.startsWith('/app') ? '/app/study' : '/study')
  }

  const tabItems = navItems.map((item) => ({
    ...item,
    walkthrough: walkthroughId(item.to),
    onActivate: item.to.endsWith('/study') ? () => handleStudyMeClick() : undefined,
    badge: item.to.endsWith('/notices') && unreadNotices > 0 && !isOnNotices ? (unreadNotices > 9 ? '9+' : String(unreadNotices)) : null,
  }))
  const activeIndex = navItems.findIndex((item) => (item.to.endsWith('/study') ? isStudyRouteActive : location.pathname.startsWith(item.to)))

  const handleStudyMeClick = () => {
    if (hasSeenStudyMeNotice) {
      navigate(location.pathname.startsWith('/app') ? '/app/study' : '/study')
      return
    }

    setShowStudyMeModal(true)
  }

  return (
    <>
      {/* Floating nav: coral-lens glass capsule + avatar button (G1 + G2) */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 px-3 pb-[calc(12px+env(safe-area-inset-bottom))] pt-1 md:hidden">
        {/* soft dark fade so the bar separates from cards scrolling underneath */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-28 bg-gradient-to-t from-[#16122C] via-[#16122C]/75 to-transparent" />
        <MotionConfig reducedMotion="user">
          <div className="mx-auto flex max-w-md items-center gap-2">
            <LiquidTabBar
              items={tabItems}
              activeIndex={activeIndex}
              onNavigate={(i) => {
                const item = tabItems[i]
                if (item.onActivate) item.onActivate()
                else navigate(item.to)
              }}
              onSameTab={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            />

            <NavLink
              to="/app/profile"
              aria-label="Me"
              aria-current={isProfileActive ? 'page' : undefined}
              onClick={(e) => handleSameTab(e, isProfileActive)}
              className={`a75-glass relative flex h-[60px] w-[60px] shrink-0 items-center justify-center rounded-full transition-shadow ${isProfileActive ? 'ring-2 ring-[#FF916C]' : ''}`}
            >
              <svg viewBox="0 0 44 44" className="absolute inset-1 -rotate-90" aria-hidden="true">
                <circle cx="22" cy="22" r="19.5" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="2.5" />
                <circle
                  cx="22" cy="22" r="19.5" fill="none" stroke={ringColor} strokeWidth="2.5" strokeLinecap="round"
                  strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - ringPct / 100)}
                  className="transition-[stroke-dashoffset] duration-700"
                />
              </svg>
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E8A88C] font-['Space_Grotesk'] text-[13px] font-bold text-[#1D183E]">
                {initials || <User className="h-5 w-5" strokeWidth={2.2} />}
              </span>
            </NavLink>
          </div>
        </MotionConfig>
      </nav>

      {showStudyMeModal ? (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/55 px-4 pb-4 pt-10 backdrop-blur-sm sm:items-center sm:py-6"
          role="presentation"
          onClick={closeStudyMeModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="studyme-beta-title"
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#4A466A] p-4 shadow-2xl ring-1 ring-white/10"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.14em] text-[#9F9AB5]">StudyMe</p>
                <h2 id="studyme-beta-title" className="mt-0.5 text-base font-semibold text-[#F7F4FF]">
                  StudyMe (Beta)
                </h2>
              </div>
              <button
                type="button"
                onClick={closeStudyMeModal}
                className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] font-semibold text-[#F7F4FF] hover:bg-white/10"
                aria-label="Close"
              >
                Close
              </button>
            </div>

            <p className="mt-2.5 text-xs leading-relaxed text-[#D8D4E7]">
              For the best experience, we recommend using StudyMe on a <span className="font-semibold text-[#F7F4FF]">laptop or larger screen</span>.
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#D8D4E7]">
              Use it as a <span className="font-semibold text-[#F7F4FF]">guide to understand topics and prepare efficiently</span>, not as the only source of study.
            </p>

            <div className="mt-3">
              <button
                type="button"
                onClick={continueToStudyMe}
                className="inline-flex items-center justify-center rounded-full bg-[#FF916C] px-4 py-1.5 text-xs font-semibold text-[#201C31] transition hover:bg-[#FFAA8D]"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}

export default BottomNav
