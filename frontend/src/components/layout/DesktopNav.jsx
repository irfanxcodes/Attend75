import { useEffect, useMemo, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import { Award, Bell, BookOpen, CalendarDays, Gamepad2, Gem, House, User } from 'lucide-react'
import '@fontsource/doto/900.css'
import '@fontsource/space-grotesk/700.css'
import useAppStore from '../../hooks/useAppStore'
import LiquidTabBar from './LiquidTabBar'
import { fetchNoticeStats } from '../../services/noticesApi'
import { collegeSupports, getCollegeConfig } from '../../colleges/registry'
import { hasSeenShop } from '../../utils/shop'

// Same tabs, order, labels and college rules as the phone's bottom bar.
const navItems = [
  { label: 'Home',    to: '/app/dashboard', icon: House },
  { label: 'History', to: '/app/history',   icon: CalendarDays, capability: 'attendanceHistory' },
  { label: 'Study',   to: '/app/study',     icon: BookOpen, capability: 'studyTools' },
  { label: 'Notices', to: '/app/notices',   icon: Bell, capability: 'notices' },
  { label: 'Marks',   to: '/app/marks',     icon: Award, capability: 'marks' },
]
const RING_C = 2 * Math.PI * 19.5

function walkthroughId(to) {
  if (to.endsWith('/history')) return 'desktop-nav-history'
  if (to.endsWith('/study')) return 'desktop-nav-study'
  if (to.endsWith('/notices')) return 'desktop-nav-notices'
  if (to.endsWith('/marks')) return 'desktop-nav-marks'
  return undefined
}

function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'A'
  if (parts.length === 1) return parts[0][0].toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

/**
 * Desktop navigation: a floating glass bar across the top with the brand, the
 * phone's liquid tab bar, Arcade, and the profile avatar with the attendance ring.
 */
function DesktopNav() {
  const navigate = useNavigate()
  const location = useLocation()
  const { state: { user, session, attendance, selectedTarget } } = useAppStore()
  const [unreadNotices, setUnreadNotices] = useState(0)
  const college = getCollegeConfig(session?.collegeId)
  const noticesEnabled = collegeSupports(session?.capabilities, 'notices')
  // CMR's notices tab is its portal feed, which has no unread count
  const noticeStatsEnabled = noticesEnabled && session?.collegeId !== 'cmr'
  const arcadeEnabled = collegeSupports(session?.capabilities, 'arcade')
  const visibleNavItems = useMemo(
    () => navItems.filter((item) => !item.capability || collegeSupports(session?.capabilities, item.capability)),
    [session?.capabilities],
  )
  const isProfileActive = location.pathname.startsWith('/app/profile')
  const isArcadeActive = location.pathname.startsWith('/app/arcade')
  const isShopActive = location.pathname.startsWith('/app/shop')
  // Pink dot until the shop has been opened once on this browser
  const showShopDot = !isShopActive && !hasSeenShop()
  const isOnNotices = location.pathname.startsWith('/app/notices')
  const displayName = user?.portalName || user?.name || ''
  const initials = /[A-Za-z]/.test(displayName) ? initialsOf(displayName) : null
  const ringPct = Math.max(0, Math.min(100, Number(attendance?.overallPercentage) || 0))
  const ringColor = ringPct >= (Number(selectedTarget) || 75) ? '#4EF0A0' : ringPct >= 60 ? '#FFB23E' : '#FF5B5B'

  // Unread badge on Notices: refresh on open and whenever you leave the Notices page
  useEffect(() => {
    if (!session?.token || user?.authProvider === 'demo' || isOnNotices || !noticeStatsEnabled) return undefined
    let cancelled = false
    fetchNoticeStats({ token: session.token })
      .then((stats) => { if (!cancelled) setUnreadNotices(Number(stats?.unread) || 0) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [session?.token, user?.authProvider, isOnNotices, noticeStatsEnabled])

  const isStudyRouteActive = useMemo(() => (
    location.pathname === '/app/study' || location.pathname.startsWith('/app/study/')
  ), [location.pathname])

  const tabItems = visibleNavItems.map((item) => ({
    ...item,
    label: session?.collegeId === 'cmr' && item.to.endsWith('/notices') ? 'Feed' : item.label,
    walkthrough: walkthroughId(item.to),
    badge: item.to.endsWith('/notices') && unreadNotices > 0 && !isOnNotices ? (unreadNotices > 9 ? '9+' : String(unreadNotices)) : null,
  }))
  const activeIndex = visibleNavItems.findIndex((item) => (item.to.endsWith('/study') ? isStudyRouteActive : location.pathname.startsWith(item.to)))

  const scrollTop = () => window.scrollTo({ top: 0, behavior: 'smooth' })
  const handleSameRoute = (event, active) => {
    if (!active) return
    event.preventDefault()
    scrollTop()
  }

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-30 hidden px-6 pt-4 md:block lg:px-8">
      <MotionConfig reducedMotion="user">
        {/* Three columns keep the tab bar centred whatever the side widths are */}
        <div className="mx-auto grid max-w-[1280px] grid-cols-[1fr_auto_1fr] items-center gap-4">
          <NavLink
            to="/app/dashboard"
            onClick={(e) => handleSameRoute(e, location.pathname.startsWith('/app/dashboard'))}
            className="a75-glass pointer-events-auto flex h-[52px] items-center gap-2 justify-self-start rounded-full px-5 outline-none focus-visible:ring-2 focus-visible:ring-[#FF916C]"
            aria-label={`Attend75 × ${college.partnerLabel} home`}
          >
            <span aria-hidden="true" className="font-['Doto'] text-[24px] font-black leading-none text-[#F2F2F2]">
              A<span className="text-[#FF6B3D]">75</span>
            </span>
            <span aria-hidden="true" className="hidden text-sm font-medium leading-none text-[#B7AECF] lg:inline">×</span>
            <span aria-hidden="true" className="hidden font-['Times_New_Roman',Times,'Noto_Serif',Georgia,serif] text-[19px] leading-none tracking-[0.02em] text-[#F5F5F5] lg:inline">
              {college.partnerLabel}
            </span>
          </NavLink>

          <nav aria-label="Main" className="pointer-events-auto">
            <LiquidTabBar
              layout="top"
              items={tabItems}
              activeIndex={activeIndex}
              onNavigate={(i) => navigate(tabItems[i].to)}
              onSameTab={scrollTop}
            />
          </nav>

          <div className="pointer-events-auto flex items-center gap-2.5 justify-self-end">
            <NavLink
              to="/app/shop"
              aria-label="The Jewel Box"
              title="The Jewel Box"
              aria-current={isShopActive ? 'page' : undefined}
              onClick={(e) => handleSameRoute(e, isShopActive)}
              className={`a75-glass relative flex h-[52px] w-[52px] items-center justify-center rounded-full text-[#FFD1E0] outline-none transition hover:text-white focus-visible:ring-2 focus-visible:ring-[#FF916C] ${isShopActive ? 'ring-2 ring-[#FF916C]' : ''}`}
            >
              <Gem className="h-5 w-5" strokeWidth={2} />
              {showShopDot ? <span aria-hidden="true" className="absolute right-3 top-3 h-2.5 w-2.5 rounded-full border-2 border-[#241C3A] bg-[#F37BA6]" /> : null}
            </NavLink>
            {arcadeEnabled ? (
            <NavLink
              to="/app/arcade"
              aria-label="Arcade"
              title="Arcade"
              aria-current={isArcadeActive ? 'page' : undefined}
              onClick={(e) => handleSameRoute(e, isArcadeActive)}
              className={`a75-glass flex h-[52px] w-[52px] items-center justify-center rounded-full text-[#E6E1F5] outline-none transition hover:text-white focus-visible:ring-2 focus-visible:ring-[#FF916C] ${isArcadeActive ? 'ring-2 ring-[#FF916C]' : ''}`}
            >
              <Gamepad2 className="h-5 w-5" strokeWidth={2} />
            </NavLink>
            ) : null}
            <NavLink
              to="/app/profile"
              aria-label="Me"
              title="Profile"
              aria-current={isProfileActive ? 'page' : undefined}
              onClick={(e) => handleSameRoute(e, isProfileActive)}
              className={`a75-glass relative flex h-[52px] w-[52px] items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#FF916C] ${isProfileActive ? 'ring-2 ring-[#FF916C]' : ''}`}
            >
              <svg viewBox="0 0 44 44" className="absolute inset-1 -rotate-90" aria-hidden="true">
                <circle cx="22" cy="22" r="19.5" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="2.5" />
                <circle
                  cx="22" cy="22" r="19.5" fill="none" stroke={ringColor} strokeWidth="2.5" strokeLinecap="round"
                  strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - ringPct / 100)}
                  className="transition-[stroke-dashoffset] duration-700"
                />
              </svg>
              <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-[#E8A88C] font-['Space_Grotesk'] text-[12px] font-bold text-[#1D183E]">
                {initials || <User className="h-4 w-4" strokeWidth={2.2} />}
              </span>
            </NavLink>
          </div>
        </div>
      </MotionConfig>
    </header>
  )
}

export default DesktopNav
