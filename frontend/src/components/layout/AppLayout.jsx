import { Suspense, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import BottomNav from './BottomNav'
import GuestBanner from '../common/GuestBanner'
import CircleEdgeTab from '../circle/CircleEdgeTab'
import DashboardSkeleton from '../skeleton/DashboardSkeleton'
import Sidebar from './Sidebar'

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
  const [isSidebarCollapsed, setSidebarCollapsed] = useState(true)
  const location = useLocation()
  const sidebarPadding = isSidebarCollapsed ? 'md:pl-16 lg:pl-56' : 'md:pl-56'
  
  // Hide bottom nav on arcade page
  const hideBottomNav = location.pathname.includes('/arcade')

  return (
    <div className="min-h-dvh w-full text-[#F7F4FF]">
      <Sidebar isCollapsed={isSidebarCollapsed} onToggleCollapse={() => setSidebarCollapsed((current) => !current)} />
      <div className={`${sidebarPadding} transition-[padding]`}>
        <main className={`mx-auto w-full max-w-[1280px] px-4 pt-3 sm:px-5 sm:pt-4 md:px-6 md:pt-0 lg:px-8 ${hideBottomNav ? 'pb-0' : 'pb-28 sm:pb-32 md:pb-6'}`}>
          <GuestBanner />
          {/* Pages load inside the layout, so the nav bar stays mounted (and its lens can animate) */}
          <Suspense fallback={<PageFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <CircleEdgeTab />
      {!hideBottomNav && <BottomNav />}
    </div>
  )
}

export default AppLayout
