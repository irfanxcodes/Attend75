import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import useAppStore from '../hooks/useAppStore'
import { collegeSupports } from '../colleges/registry'
// Eager: the splash is the first screen, so it must not wait for a lazy chunk.
import Splash from '../pages/Splash'

const isRollNumber = (value, roll) => !value || String(value).trim().toUpperCase() === String(roll || '').trim().toUpperCase()
import DashboardSkeleton from '../components/skeleton/DashboardSkeleton'
import { parseAdminSession } from '../services/adminApi'
import { fetchAttendance, fetchPortalHealth, fetchSessionStatus, loginWithFirebase } from '../services/attendanceApi'
import { fetchRestoredCmrAttendance } from '../services/cmrAttendanceRefresh'
import { subscribeToFirebaseAuthState } from '../services/firebaseAuth'
import {
  clearPersistedSession,
  loadAttendanceSnapshot,
  loadPersistedSession,
} from '../services/sessionPersistence'

const AppLayout = lazy(() => import('../components/layout/AppLayout'))
const Dashboard = lazy(() => import('../pages/Dashboard'))
const History = lazy(() => import('../pages/History'))
const Loading = lazy(() => import('../pages/Loading'))
const Login = lazy(() => import('../pages/Login'))
const Marks = lazy(() => import('../pages/Marks'))
const Notices = lazy(() => import('../pages/Notices'))
const Profile = lazy(() => import('../pages/Profile'))
const StudyMe = lazy(() => import('../pages/StudyMe'))
const SubjectDetail = lazy(() => import('../pages/SubjectDetail'))
const LessonPlayer = lazy(() => import('../pages/LessonPlayer'))
const WorkspacePlayer = lazy(() => import('../pages/WorkspacePlayer'))
const AdaptiveLesson = lazy(() => import('../pages/AdaptiveLesson'))
const ChapterUpload = lazy(() => import('../pages/ChapterUpload'))
const AdminLogin = lazy(() => import('../pages/admin/AdminLogin'))
const AdminDashboard = lazy(() => import('../pages/admin/AdminDashboard'))
const NotificationSettings = lazy(() => import('../pages/NotificationSettings'))
const NotificationHistory = lazy(() => import('../pages/NotificationHistory'))
const Premium = lazy(() => import('../pages/Premium'))
const Circle = lazy(() => import('../pages/Circle'))
const ArcadeHome = lazy(() => import('../pages/ArcadeHome'))
const ArcadeGamePage = lazy(() => import('../pages/ArcadeGamePage'))
const Terms = lazy(() => import('../pages/Terms'))
const Shop = lazy(() => import('../pages/Shop'))

// How long to wait for the session check before opening the app with the
// session saved on this device. The check scrapes the portal, so it can take
// a few seconds online; with no usable connection it never answers.
const SAVED_SESSION_WAIT_MS = 8000
// After that, how long a quick check that our own server answers may take.
// No answer means no usable internet. The same check says whether students'
// requests just found the college portal unreachable.
const CONNECTION_PROBE_TIMEOUT_MS = 4000
// While waiting on a slow portal, ask again this often whether it is down.
const PORTAL_HEALTH_POLL_MS = 4000
// With internet but a slow college portal, keep waiting up to this long
// (from app start) for real data before opening with the saved copy. In
// production 99% of session checks finish in under 3s.
const SLOW_PORTAL_MAX_WAIT_MS = 60000

// Routes that open the dashboard show its skeleton instead of a text card,
// so the dashboard fills in rather than switching from a loading screen.
const DASHBOARD_PATHS = ['/loading', '/dashboard', '/app', '/app/dashboard']

const SLOW_PORTAL_MESSAGE = 'Your college portal is slow right now. Still loading your latest attendance…'
// Shown on the dashboard after opening with the copy saved on this device.
const PORTAL_DOWN_NOTICE = 'Your college portal is down right now. Showing your last saved attendance.'
const PORTAL_DOWN_NO_COPY_NOTICE = "Your college portal is down right now. Your attendance will show once it's back."
const PORTAL_TOO_SLOW_NOTICE = 'Your college portal is too slow right now. Showing your last saved attendance.'

function portalNotice(reason, hasSavedAttendance) {
  if (reason === 'portal-down') return hasSavedAttendance ? PORTAL_DOWN_NOTICE : PORTAL_DOWN_NO_COPY_NOTICE
  return hasSavedAttendance ? PORTAL_TOO_SLOW_NOTICE : ''
}

function RouteFallback({ message = 'Loading page...', notice = '' }) {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  if (DASHBOARD_PATHS.includes(path)) {
    return (
      <>
        <DashboardSkeleton />
        {notice ? (
          <p role="status" className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-sm rounded-xl a75-card px-4 py-3 text-center text-xs font-medium text-[#F7F4FF]">
            {notice}
          </p>
        ) : null}
      </>
    )
  }
  return (
    <div className="a75-page-bg flex min-h-dvh items-center justify-center px-4 sm:px-6">
      <div className="w-full max-w-sm a75-card rounded-2xl p-5 text-center">
        <p role="status" className="text-sm font-medium text-[#F7F4FF]">{notice || message}</p>
      </div>
    </div>
  )
}

function ProtectedAppRoutes({ isAuthBootstrapComplete, isPortalSlow = false }) {
  const {
    state: { user },
  } = useAppStore()

  if (!isAuthBootstrapComplete) {
    return <RouteFallback message="Restoring session..." notice={isPortalSlow ? SLOW_PORTAL_MESSAGE : ''} />
  }

  if (!user.isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  return <AppLayout />
}

// Layout-less protected wrapper for full-screen pages (WorkspacePlayer, LessonPlayer).
// These pages use fixed inset-0 and must NOT be nested inside AppLayout because
// AppLayout's transition-[padding] creates a CSS stacking context that traps fixed children.
function ProtectedFullScreen({ isAuthBootstrapComplete, isPortalSlow = false }) {
  const {
    state: { user },
  } = useAppStore()

  if (!isAuthBootstrapComplete) {
    return <RouteFallback message="Restoring session..." notice={isPortalSlow ? SLOW_PORTAL_MESSAGE : ''} />
  }

  if (!user.isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  return <Outlet />
}

export function CapabilityRoute({ capability, children }) {
  const {
    state: { session },
  } = useAppStore()

  if (!collegeSupports(session.capabilities, capability)) {
    return <Navigate to="/app/dashboard" replace />
  }

  return children
}

function PublicLoginRoute({ isAuthBootstrapComplete, isPortalSlow = false }) {
  const {
    state: { user },
  } = useAppStore()

  if (!isAuthBootstrapComplete) {
    return <RouteFallback message="Restoring session..." notice={isPortalSlow ? SLOW_PORTAL_MESSAGE : ''} />
  }

  // Allow access to login even in demo mode (demo users should be able to login for real)
  if (user.isAuthenticated && user.authProvider !== 'demo') {
    return <Navigate to="/app/dashboard" replace />
  }

  return <Login />
}

function AdminProtectedRoute() {
  const session = parseAdminSession()
  if (!session?.sessionToken) {
    return <Navigate to="/bunk/login" replace />
  }

  return <AdminDashboard />
}

function AdminPublicRoute() {
  const session = parseAdminSession()
  if (session?.sessionToken) {
    return <Navigate to="/bunk" replace />
  }

  return <AdminLogin />
}

function StudyRedirectOrPublic() {
  const {
    state: { user },
  } = useAppStore()
  const location = useLocation()

  if (user.isAuthenticated) {
    const appPath = `/app${location.pathname}${location.search}`
    return <Navigate to={appPath} replace />
  }

  return <StudyMe />
}

function AppRoutes() {
  const {
    state: { user, session },
    actions,
  } = useAppStore()
  const [isAuthBootstrapComplete, setAuthBootstrapComplete] = useState(false)
  // Internet works but the college portal is slow to answer the session check.
  const [isPortalSlow, setIsPortalSlow] = useState(false)

  useEffect(() => {
    const handleStorage = (event) => {
      if (event.key !== 'attend75.authEvent' || !event.newValue) {
        return
      }

      try {
        const payload = JSON.parse(event.newValue)
        if (payload?.type === 'logout') {
          actions.logout()
          setAuthBootstrapComplete(true)
        }
      } catch {
        // Ignore invalid payloads from local storage.
      }
    }

    window.addEventListener('storage', handleStorage)
    return () => {
      window.removeEventListener('storage', handleStorage)
    }
  }, [actions])

  useEffect(() => {
    if (!user.isAuthenticated || !session.token) return () => {}
    if (!collegeSupports(session.capabilities, 'pushNotifications')) return () => {}
    if (!('Notification' in window) || Notification.permission !== 'granted') return () => {}

    let isActive = true
    import('../pwa/push/subscribe')
      .then(({ ensurePushRegistered }) => {
        if (isActive) ensurePushRegistered(session.token)
      })
      .catch(() => {})

    return () => {
      isActive = false
    }
  }, [session.capabilities, session.token, user.isAuthenticated])

  useEffect(() => {
    if (isAuthBootstrapComplete) {
      return () => {}
    }

    let isActive = true
    // Fast path: try to restore a persisted guest session first
    const persistedSession = loadPersistedSession()
    const cleanupRef = { current: null }
    let isSettled = false

    // Open the app with the session and data saved on this device. Used when
    // the server can't be reached, so a student without internet sees their
    // last data instead of the login page. Any later request that finds the
    // session expired still logs them out.
    // `reason` is 'portal-down' or 'portal-slow' when the portal, not the
    // internet, is the problem; the dashboard then says why the data is old.
    const restoreSavedSession = (reason = null) => {
      if (!isActive || isSettled) return
      isSettled = true
      actions.setAuthSession({
        id: persistedSession.rollNumber,
        name: persistedSession.name,
        portalName: persistedSession.portalName,
        rollNumber: persistedSession.rollNumber,
        authProvider: persistedSession.authProvider,
        collegeId: persistedSession.collegeId,
        capabilities: persistedSession.capabilities,
        token: persistedSession.token,
        expiresAt: persistedSession.expiresAt,
        semesters: persistedSession.semesters,
        selectedSemester: persistedSession.selectedSemester,
        programs: persistedSession.programs,
        selectedProgram: persistedSession.selectedProgram,
        programFull: persistedSession.programFull || null,
        programSn: persistedSession.programSn || null,
      })
      // No saved attendance: show an empty dashboard rather than sample data.
      const savedAttendance = loadAttendanceSnapshot(persistedSession)
      const cachedAttendance = savedAttendance || { subjects: [], feasibility: null }
      actions.setAttendanceData(cachedAttendance, persistedSession, { restoredFromSnapshot: true })
      if (reason) actions.setError(portalNotice(reason, Boolean(savedAttendance)))
      setAuthBootstrapComplete(true)
    }

    const hasSavedSession = Boolean(persistedSession && persistedSession.token)
    let slowPortalCapId = null
    let portalPollId = null
    const collegeId = persistedSession?.collegeId
    // Keep asking whether the portal is down while the session check waits.
    const pollPortalHealth = () => {
      portalPollId = window.setTimeout(async () => {
        const { portalStatus } = await fetchPortalHealth(collegeId, CONNECTION_PROBE_TIMEOUT_MS)
        if (!isActive || isSettled) return
        if (portalStatus === 'down') restoreSavedSession('portal-down')
        else pollPortalHealth()
      }, PORTAL_HEALTH_POLL_MS)
    }
    const bootstrapTimeoutId = window.setTimeout(async () => {
      if (!isActive) return
      if (!hasSavedSession || isSettled) {
        setAuthBootstrapComplete(true)
        return
      }
      // The session check hasn't answered. Find out why before using saved
      // data. If our server doesn't answer, the connection is unusable and the
      // saved data is the best we have. If it says the college portal can't be
      // reached, waiting won't help either. Otherwise the portal is only slow,
      // so keep waiting for real data.
      const { reachable, portalStatus } = await fetchPortalHealth(collegeId, CONNECTION_PROBE_TIMEOUT_MS)
      if (!isActive || isSettled) return
      if (!reachable) {
        restoreSavedSession()
        return
      }
      if (portalStatus === 'down') {
        restoreSavedSession('portal-down')
        return
      }
      setIsPortalSlow(true)
      pollPortalHealth()
      // Don't wait forever on a portal that never answers.
      slowPortalCapId = window.setTimeout(() => restoreSavedSession('portal-slow'), SLOW_PORTAL_MAX_WAIT_MS - SAVED_SESSION_WAIT_MS)
    }, hasSavedSession ? SAVED_SESSION_WAIT_MS : 10000)

    if (hasSavedSession && typeof navigator !== 'undefined' && navigator.onLine === false) {
      // No connection at all: don't wait for a request that can't succeed.
      restoreSavedSession()
    } else if (hasSavedSession) {
      // Validate the token with the server in the background
      fetchSessionStatus(persistedSession.token)
        .then(async ({ status, portalStatus, expiresAt, name: serverName, collegeId: serverCollegeId }) => {
          if (!isActive || isSettled) return

          if (status === 'linked' || status === 'unknown') {
            // Session validation force-refreshes the portal. Read the
            // refreshed attendance back before opening, so a student with
            // internet sees today's attendance, not the copy saved last time.
            const resolvedCollegeId = serverCollegeId || persistedSession.collegeId
            let freshCmrAttendance = null
            if (status === 'linked') {
              try {
                freshCmrAttendance = resolvedCollegeId === 'cmr'
                  ? await fetchRestoredCmrAttendance({
                    ...persistedSession,
                    collegeId: resolvedCollegeId,
                  })
                  : await fetchAttendance({
                    token: persistedSession.token,
                    semesterId: persistedSession.selectedSemester,
                    programId: persistedSession.selectedProgram,
                  })
              } catch {
                // Keep offline/session restoration available when the portal is busy.
              }
              if (!isActive || isSettled) return
            }
            isSettled = true

            // Only reuse cached attendance when a fresh response was not available.
            const cachedAttendance = freshCmrAttendance ? null : loadAttendanceSnapshot(persistedSession)
            const restoredSemester = freshCmrAttendance?.selectedSemester || persistedSession.selectedSemester
            const restoredProgram = freshCmrAttendance?.selectedProgram ?? persistedSession.selectedProgram
            const restoredSemesters = freshCmrAttendance?.semesters?.length
              ? freshCmrAttendance.semesters
              : persistedSession.semesters
            const restoredPrograms = freshCmrAttendance?.programs?.length
              ? freshCmrAttendance.programs
              : persistedSession.programs

            // Older sessions saved the roll number as the name; the server
            // now sends the real one.
            const savedName = isRollNumber(persistedSession.portalName, persistedSession.rollNumber) ? '' : persistedSession.portalName
            const restoredSession = {
              id: persistedSession.rollNumber,
              name: isRollNumber(persistedSession.name, persistedSession.rollNumber) && serverName ? serverName : persistedSession.name,
              portalName: savedName || serverName || persistedSession.portalName,
              rollNumber: persistedSession.rollNumber,
              authProvider: persistedSession.authProvider,
              collegeId: resolvedCollegeId,
              capabilities: persistedSession.capabilities,
              token: persistedSession.token,
              expiresAt: expiresAt || persistedSession.expiresAt,
              semesters: restoredSemesters,
              selectedSemester: restoredSemester,
              programs: restoredPrograms,
              selectedProgram: restoredProgram,
              programFull: persistedSession.programFull || null,
              programSn: persistedSession.programSn || null,
            }
            actions.setAuthSession(restoredSession)

            if (freshCmrAttendance) {
              actions.setAttendanceData(freshCmrAttendance.attendanceData, restoredSession)
            } else if (cachedAttendance) {
              actions.setAttendanceData(cachedAttendance, persistedSession, { restoredFromSnapshot: true })
            }
            if (status === 'unknown' && portalStatus === 'down') {
              actions.setError(portalNotice('portal-down', Boolean(cachedAttendance)))
            }

            setAuthBootstrapComplete(true)
          } else {
            // Token expired — clear and fall through to Firebase check
            isSettled = true
            clearPersistedSession()
            startFirebaseBootstrap()
          }
        })
        .catch(() => {
          // Network error or timeout: open with the data saved on this device.
          restoreSavedSession()
        })
    } else {
      startFirebaseBootstrap()
    }

    function startFirebaseBootstrap() {
      const unsubscribe = subscribeToFirebaseAuthState(async (firebaseUser) => {
        if (!isActive) {
          return
        }

        if (!firebaseUser) {
          setAuthBootstrapComplete(true)
          return
        }

        if (user.isAuthenticated) {
          setAuthBootstrapComplete(true)
          return
        }

        try {
          const result = await Promise.race([
            (async () => {
              const idToken = await firebaseUser.getIdToken(true)
              return loginWithFirebase(idToken)
            })(),
            new Promise((_, reject) => {
              window.setTimeout(() => {
                reject(new Error('Firebase bootstrap timed out'))
              }, 7000)
            }),
          ])

          if (result.linked && result.session) {
            actions.setAuthSession(result.session)
            actions.setAttendanceData(result.session.attendanceData, result.session)
          }
        } catch {
          // Keep guest path unaffected when Firebase auto-login fails.
        } finally {
          if (isActive) {
            setAuthBootstrapComplete(true)
          }
        }
      })

      // Store unsubscribe for cleanup
      cleanupRef.current = unsubscribe
    }

    return () => {
      isActive = false
      window.clearTimeout(bootstrapTimeoutId)
      window.clearTimeout(slowPortalCapId)
      window.clearTimeout(portalPollId)
      if (cleanupRef.current) {
        cleanupRef.current()
      }
    }
  }, [actions, isAuthBootstrapComplete, user.isAuthenticated])

  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path="/" element={<Splash />} />
        <Route path="/login" element={<PublicLoginRoute isAuthBootstrapComplete={isAuthBootstrapComplete} isPortalSlow={isPortalSlow} />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/bunk/login" element={<AdminPublicRoute />} />
        <Route path="/bunk" element={<AdminProtectedRoute />} />
        <Route path="/bunk-monitor" element={<AdminProtectedRoute />} />
        <Route path="/loading" element={<Loading />} />
        <Route path="/dashboard" element={<Navigate to="/app/dashboard" replace />} />
        <Route path="/history" element={<Navigate to="/app/history" replace />} />
        <Route path="/marks" element={<Navigate to="/app/marks" replace />} />
        <Route path="/study" element={<StudyRedirectOrPublic />} />
        <Route path="/profile" element={<Navigate to="/app/profile" replace />} />
        {/* Full-screen routes — outside AppLayout to avoid stacking context from transition-[padding] */}
        <Route element={<ProtectedFullScreen isAuthBootstrapComplete={isAuthBootstrapComplete} isPortalSlow={isPortalSlow} />}>
          <Route path="/app/study/:subjectId/:lessonId/play" element={<CapabilityRoute capability="studyTools"><LessonPlayer /></CapabilityRoute>} />
          <Route path="/app/study/:subjectId/:lessonId/workspace" element={<CapabilityRoute capability="studyTools"><WorkspacePlayer /></CapabilityRoute>} />
          <Route path="/app/study/:subjectId/:uploadId/adaptive" element={<CapabilityRoute capability="studyTools"><AdaptiveLesson /></CapabilityRoute>} />
        </Route>

        {/* Standard app routes — wrapped in AppLayout with sidebar + bottom nav */}
        <Route path="/app" element={<ProtectedAppRoutes isAuthBootstrapComplete={isAuthBootstrapComplete} isPortalSlow={isPortalSlow} />}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="history" element={<CapabilityRoute capability="attendanceHistory"><History /></CapabilityRoute>} />
          <Route path="marks" element={<CapabilityRoute capability="marks"><Marks /></CapabilityRoute>} />
          <Route path="notices" element={<CapabilityRoute capability="notices"><Notices /></CapabilityRoute>} />
          <Route path="study" element={<CapabilityRoute capability="studyTools"><StudyMe /></CapabilityRoute>} />
          <Route path="study/:subjectId" element={<CapabilityRoute capability="studyTools"><SubjectDetail /></CapabilityRoute>} />
          <Route path="study/:subjectId/upload" element={<CapabilityRoute capability="studyTools"><ChapterUpload /></CapabilityRoute>} />
          <Route path="profile" element={<Profile />} />
          <Route path="premium" element={<Premium />} />
          <Route path="shop" element={<Shop />} />
          <Route path="circle" element={<CapabilityRoute capability="friendCircle"><Circle /></CapabilityRoute>} />
          <Route path="arcade" element={<CapabilityRoute capability="arcade"><ArcadeHome /></CapabilityRoute>} />
          <Route path="arcade/:gameSlug" element={<CapabilityRoute capability="arcade"><ArcadeGamePage /></CapabilityRoute>} />
          <Route path="notification-settings" element={<CapabilityRoute capability="pushNotifications"><NotificationSettings /></CapabilityRoute>} />
          <Route path="notifications" element={<CapabilityRoute capability="pushNotifications"><NotificationHistory /></CapabilityRoute>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}

export default AppRoutes
