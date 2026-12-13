import { CheckCircle2, Gamepad2, Users } from 'lucide-react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import useAppStore from '../../hooks/useAppStore'
import useCircleWaiting from '../../hooks/useCircleWaiting'
import { collegeSupports, getCollegeConfig } from '../../colleges/registry'


const navItems = [
  { label: 'Dashboard', to: '/app/dashboard', icon: '/dashboard-icon.png' },
  { label: 'History', to: '/app/history', icon: '/history-icon.svg', capability: 'attendanceHistory' },
  { label: 'Notices', to: '/app/notices', icon: '/notices-icon.svg', capability: 'notices' },
  { label: 'Study', to: '/app/study', icon: '/studyme-icon.svg', capability: 'studyTools' },
  { label: 'Marks', to: '/app/marks', icon: '/marks.png', capability: 'marks' },
  { label: 'Arcade', to: '/app/arcade', icon: null, useInlineSvg: 'arcade', capability: 'arcade' },
  { label: 'Friend Circle', to: '/app/circle', icon: null, useInlineSvg: 'circle', capability: 'friendCircle' },
  { label: 'Profile', to: '/app/profile', icon: '/profile-icon.svg' },
]

function Sidebar({ isCollapsed, onToggleCollapse }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { state: { session, user } } = useAppStore()
  const isDemo = user?.authProvider === 'demo'   // demo visitors have no real session
  const circleEnabled = collegeSupports(session?.capabilities, 'friendCircle')
  const college = getCollegeConfig(session?.collegeId)
  const visibleNavItems = navItems.filter((item) => (
    (!item.capability || collegeSupports(session?.capabilities, item.capability))
    && !(isDemo && item.useInlineSvg === 'circle')
  ))
  const circleWaiting = useCircleWaiting(session?.token, location.pathname, circleEnabled && !isDemo)




  const widthClass = isCollapsed ? 'md:w-16 lg:w-56' : 'md:w-56 lg:w-56'
  const labelClass = isCollapsed ? 'md:hidden lg:inline' : 'inline'
  const itemPadding = isCollapsed
    ? 'md:justify-center md:px-2 lg:justify-start lg:px-4'
    : 'md:justify-start md:px-4'

  return (
    <>
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden border-r border-white/5 bg-[#4B496B] md:flex md:flex-col ${widthClass}`}
        aria-label="Primary"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-4">
          <button
            type="button"
            className={`flex items-center gap-2.5 text-base font-extrabold text-[#F7F4FF] transition hover:text-[#FF916C] ${itemPadding}`}
            onClick={() => navigate('/app/dashboard')}
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full text-[#FF916C]">
              <CheckCircle2 className="h-6 w-6" strokeWidth={2.4} />
            </span>
            <span className={labelClass}>
              {college.id === 'icfai' ? (
                <>Attend<span className="text-[#FF916C]">75</span></>
              ) : (
                <>A<span className="text-[#FF916C]">75</span> × {college.partnerLabel}</>
              )}
            </span>
          </button>
          <button
            type="button"
            onClick={onToggleCollapse}
            className={`hidden rounded-md border border-white/10 bg-white/5 px-2 py-1.5 text-[10px] font-semibold text-[#D8D4E7] transition hover:bg-white/10 md:flex lg:hidden ${isCollapsed ? 'rotate-180' : ''}`}
            aria-label="Toggle sidebar"
          >
            <span className="inline-flex h-3.5 w-3.5 items-center justify-center">❮</span>
          </button>
        </div>

        <nav className="flex-1 px-3 pb-3 pt-3">
          <ul className="space-y-1">
            {visibleNavItems.map((item) => (
              <li key={item.to} data-walkthrough={item.to.endsWith('/history') ? 'sidebar-history' : item.to.endsWith('/study') ? 'sidebar-study' : item.to.endsWith('/notices') ? 'sidebar-notices' : item.to.endsWith('/marks') ? 'sidebar-marks' : undefined}>
                  <NavLink
                    to={item.to}
                    className={({ isActive }) =>
                      `flex w-full items-center gap-3 rounded-lg border border-transparent py-2 text-sm font-semibold transition ${itemPadding} ${
                        isActive
                          ? 'bg-[#746177] text-[#FF916C]'
                          : 'text-[#C8C4D8] hover:bg-white/5 hover:text-[#FF916C]'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {item.useInlineSvg === 'circle' ? (
                          <span className="relative shrink-0">
                            <Users
                              className={isActive ? 'drop-shadow-[0_0_8px_rgba(255,145,108,0.45)]' : 'opacity-70'}
                              style={{ width: '18px', height: '18px' }}
                              aria-hidden="true"
                            />
                            {circleWaiting > 0 && (
                              <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-[#3F5BDB] ring-2 ring-[#4B496B] motion-safe:animate-pulse" aria-hidden="true" />
                            )}
                          </span>
                        ) : item.useInlineSvg === 'arcade' ? (
                          <Gamepad2
                            className={`shrink-0 ${
                              isActive ? 'drop-shadow-[0_0_8px_rgba(255,145,108,0.45)]' : 'opacity-70'
                            }`}
                            style={{ width: '18px', height: '18px' }}
                            aria-hidden="true"
                          />
                        ) : (
                          <img
                            src={item.icon}
                            alt=""
                            aria-hidden="true"
                            className={`shrink-0 rounded-sm object-cover ${
                              isActive ? 'brightness-125 saturate-150 drop-shadow-[0_0_8px_rgba(255,145,108,0.45)]' : 'opacity-70'
                            }`}
                            style={{ width: '18px', height: '18px' }}
                          />
                        )}
                        <span className={labelClass}>
                          {college.id === 'cmr' && item.to.endsWith('/notices') ? 'Feed' : item.label}
                        </span>
                        {item.useInlineSvg === 'circle' && circleWaiting > 0 && (
                          <span
                            className={`ml-auto rounded-full bg-[#3F5BDB] px-1.5 py-0.5 text-[10px] font-bold text-white ${labelClass}`}
                            aria-label={`${circleWaiting} request${circleWaiting === 1 ? '' : 's'} waiting`}
                          >
                            {circleWaiting}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        {/* Follow the creator */}
        <div className="border-t border-white/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium text-[#9F9AB5]">Follow the creator</span>
            <a href="https://www.instagram.com/attend.75/" target="_blank" rel="noopener noreferrer" className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#3D3660] border border-white/10 text-[#D8D4E7] transition hover:border-[#E1306C]/40 hover:text-[#E1306C]">
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="5" ry="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1.2" /></svg>
            </a>
          </div>
        </div>

        <div className={`border-t border-white/10 px-4 py-3 text-[11px] font-medium text-[#9F9AB5] ${labelClass}`}>
          Synced Today, 8:42 AM
        </div>
      </aside>

    </>
  )
}

export default Sidebar
