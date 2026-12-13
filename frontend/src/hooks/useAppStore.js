import { useMemo } from 'react'
import { signOutFirebaseUser } from '../services/firebaseAuth'
import { revokeSession } from '../services/attendanceApi'
import { useAppDispatch, useAppState } from '../store/AppStateProvider'
import {
  clearAllCachedData,
  clearPersistedSession,
  persistAttendanceSnapshot,
  persistSession,
} from '../services/sessionPersistence'

function useAppStore() {
  const state = useAppState()
  const dispatch = useAppDispatch()

  const actions = useMemo(
    () => ({
      setAuthSession: (session) => {
        dispatch({ type: 'SET_AUTH_SESSION', payload: session })

        // Clear saved semester/program on fresh login so the portal's current selection takes priority
        // This prevents stale semester overrides when the college advances to a new semester
        window.localStorage.removeItem('attend75.selectedSemester')
        window.localStorage.removeItem('attend75.selectedProgram')
        window.localStorage.removeItem('attend75.notifBanner.dismissed')
        if (state.user.rollNumber) {
          window.localStorage.removeItem(`attend75.notifBanner.dismissed:${state.user.rollNumber}`)
        }

        // Persist guest session token for PWA session recovery
        persistSession(session)
      },
      setSessionSemesters: (semesters, selectedSemester, programs, selectedProgram) => {
        dispatch({
          type: 'SET_SESSION_SEMESTERS',
          payload: { semesters, selectedSemester, programs, selectedProgram },
        })
        // Re-persist so programs list survives page reload
        // Only update programs in persistence if we actually got some back
        const persistedPrograms = programs?.length > 0 ? programs : state.session.programs
        const persistedSemesters = semesters?.length > 0 ? semesters : state.session.semesters
        persistSession({
          token: state.session.token,
          rollNumber: state.user.rollNumber,
          name: state.user.name,
          portalName: state.user.portalName,
          authProvider: state.user.authProvider,
          collegeId: state.session.collegeId,
          capabilities: state.session.capabilities,
          expiresAt: state.session.expiresAt,
          semesters: persistedSemesters || [],
          selectedSemester: selectedSemester || null,
          programs: persistedPrograms || [],
          selectedProgram: selectedProgram !== undefined ? selectedProgram : (state.session.selectedProgram || null),
          programFull: state.session.programFull || null,
          programSn: state.session.programSn || null,
        })
      },
      setSelectedSemester: (semesterId) => dispatch({ type: 'SET_SELECTED_SEMESTER', payload: semesterId }),
      setSelectedProgram: (programId) => dispatch({ type: 'SET_SELECTED_PROGRAM', payload: programId }),
      logout: async () => {
        const token = state.session?.token

        let pushSubscription = null
        try {
          if ('serviceWorker' in navigator && 'PushManager' in window) {
            const swReady = await Promise.race([
              navigator.serviceWorker.ready,
              new Promise((resolve) => setTimeout(resolve, 2000)),
            ])
            pushSubscription = await swReady?.pushManager.getSubscription()
          }
        } catch {
          // Notification cleanup is best effort and must not block local logout.
        }

        // Delete the authenticated backend registration before local subscriptions.
        try {
          if (token && pushSubscription) {
            const { unsubscribePush } = await import('../services/pushApi')
            await unsubscribePush({ token, endpoint: pushSubscription.endpoint })
          }
        } catch {
          // Continue with local cleanup even when backend deletion fails.
        }

        try {
          await pushSubscription?.unsubscribe()
        } catch {
          // Continue logout when browser unsubscription fails.
        }

        try {
          const { deleteFCMToken } = await import('../services/firebaseMessaging')
          await deleteFCMToken()
        } catch {
          // Continue logout when Firebase token deletion fails.
        }

        try {
          if (token) await revokeSession(token)
        } catch {
          // Network failure must not trap the user in the local session.
        }

        try {
          if (state.user.authProvider === 'firebase') {
            await signOutFirebaseUser()
          }
        } catch {
          // Ensure local logout still proceeds if Firebase sign-out fails.
        }

        window.localStorage.removeItem('attend75.selectedSemester')
        window.localStorage.removeItem('attend75.selectedProgram')
        window.localStorage.setItem(
          'attend75.authEvent',
          JSON.stringify({ type: 'logout', ts: Date.now() }),
        )

        // Clear persisted PWA session and cached data
        clearPersistedSession()
        clearAllCachedData()

        dispatch({ type: 'LOGOUT' })
      },
      // `owner` is the session the data was fetched for ({ rollNumber, selectedSemester, selectedProgram }).
      // Pass it whenever the session changes in the same tick (login, semester/program switch):
      // `state` here is still the previous render's session.
      // Pass `{ restoredFromSnapshot: true }` when the data came from the saved snapshot:
      // re-saving it would reset its cachedAt and the "Updated X ago" badge would call old data fresh.
      setAttendanceData: (attendanceData, owner, { restoredFromSnapshot = false } = {}) => {
        dispatch({ type: 'SET_ATTENDANCE_DATA', payload: attendanceData })
        if (restoredFromSnapshot) return

        // Cache attendance snapshot for instant display on next PWA open
        persistAttendanceSnapshot(attendanceData, owner || {
          rollNumber: state.user.rollNumber,
          selectedSemester: state.session.selectedSemester,
          selectedProgram: state.session.selectedProgram,
          collegeId: state.session.collegeId,
        })
      },
      setSelectedTarget: (target) => dispatch({ type: 'SET_SELECTED_TARGET', payload: target }),
      setLoading: (isLoading) => dispatch({ type: 'SET_LOADING', payload: isLoading }),
      setError: (errorMessage) => dispatch({ type: 'SET_ERROR', payload: errorMessage }),
    }),
    [dispatch, state.user.authProvider, state.user.name, state.user.portalName, state.user.rollNumber, state.session],
  )

  return {
    state,
    actions,
  }
}

export default useAppStore
