import { Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import BottomNav from './BottomNav'
import DesktopNav from './DesktopNav'
import GuestBanner from '../common/GuestBanner'
import ArcadeBeatenToast from '../arcade/ArcadeBeatenToast'
import CircleAccessNotice from '../circle/CircleAccessNotice'
import CircleEdgeTab from '../circle/CircleEdgeTab'
import DashboardSkeleton from '../skeleton/DashboardSkeleton'
import useMediaQuery, { DESKTOP_QUERY } from '../../hooks/useMediaQuery'

function PageFallback() {
  const path = window.location.pathname.replace(/\/+$/, '')
  if (path === '/app' || path === '/app/dashboard') return <DashboardSkeleton inline />
  return (
    <div className="space-y-3 pt-2" aria-label="Loading page">
      <div className="h-8 w-40 animate-pulse rounded-lg bg-white/10" />
      <div className="a75-card h-40 animate-pulse rounded-2xl" />
      <div className="h-14 animate-pulse rounded-xl bg-white/[0.07]" />
      <div className="h-14 animate-pulse rounded-xl bg-white/[0.07]" />
    </div>
  )
}

function AppLayout() {
  const location = useLocation()
  const isDesktop = useMediaQuery(DESKTOP_QUERY)

  // Arcade pages are full screen, so they get no navigation bar
  const hideNav = location.pathname.includes('/arcade')
  // A game (or its leaderboard) is open: no score news over it. Leaving
  // remounts the banner, so it checks again after the new run.
  const inGame = /^\/app\/arcade\/[^/]+/.test(location.pathname)

  return (
    <div className="min-h-dvh w-full text-[#F7F4FF]">
      {/* Only one bar is mounted, so the unread-notices check runs once */}
      {!hideNav && isDesktop ? <DesktopNav /> : null}
      <main className={`mx-auto w-full max-w-[1280px] px-4 pt-3 sm:px-5 sm:pt-4 md:px-6 md:pt-[92px] lg:px-8 ${hideNav ? 'pb-0' : 'pb-28 sm:pb-32 md:pb-10'}`}>
        <GuestBanner />
        {/* Pages load inside the layout, so the nav bar stays mounted (and its lens can animate) */}
        <Suspense fallback={<PageFallback />}>
          <Outlet />
        </Suspense>
      </main>
      <CircleEdgeTab />
      {inGame ? null : <ArcadeBeatenToast />}
      <CircleAccessNotice />
      {!hideNav && !isDesktop ? <BottomNav /> : null}
    </div>
  )
}

export default AppLayout
