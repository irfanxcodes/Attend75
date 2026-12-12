import { createContext, useContext, useMemo, useReducer } from 'react'
import { attendanceSeedData, userSeedData } from '../constants/dummyData'
import {
  calculateOverallAttendance,
  enrichSubjectsWithPercentage,
} from '../utils/calculations'
import {
  DEFAULT_COLLEGE_ID,
  resolveCollegeCapabilities,
} from '../colleges/registry'

const AppStateContext = createContext(null)
const AppDispatchContext = createContext(null)

function buildAttendanceState(rawAttendance = attendanceSeedData) {
  const subjects = enrichSubjectsWithPercentage(rawAttendance.subjects || [])
  const overall = calculateOverallAttendance(subjects)

  return {
    subjects,
    overallPercentage: overall.percentage,
    feasibility: rawAttendance.feasibility || null,
  }
}

const initialState = {
  user: {
    id: userSeedData.id,
    name: userSeedData.name,
    portalName: userSeedData.name,
    email: null,
    rollNumber: userSeedData.id,
    authProvider: 'guest',
    isAuthenticated: false,
  },
  session: {
    token: null,
    collegeId: DEFAULT_COLLEGE_ID,
    capabilities: resolveCollegeCapabilities(DEFAULT_COLLEGE_ID),
    expiresAt: null,
    semesters: [],
    selectedSemester: null,
    programs: [],
    selectedProgram: null,
    programFull: null,
    programSn: null,
  },
  attendance: buildAttendanceState(attendanceSeedData),
  selectedTarget: 75,
  ui: {
    isLoading: false,
    error: '',
  },
}

function appStateReducer(state, action) {
  switch (action.type) {
    case 'SET_AUTH_SESSION': {
      const collegeId = action.payload.collegeId || DEFAULT_COLLEGE_ID
      return {
        ...state,
        user: {
          ...state.user,
          id: action.payload.id || state.user.id,
          name: action.payload.name || state.user.name,
          portalName: action.payload.portalName || action.payload.name || state.user.portalName,
          email: action.payload.email || null,
          rollNumber: action.payload.rollNumber || action.payload.id || state.user.rollNumber,
          authProvider: action.payload.authProvider || state.user.authProvider || 'guest',
          isAuthenticated: true,
        },
        session: {
          token: action.payload.token,
          collegeId,
          capabilities: resolveCollegeCapabilities(collegeId, action.payload.capabilities),
          expiresAt: action.payload.expiresAt || null,
          semesters: action.payload.semesters || [],
          selectedSemester: action.payload.selectedSemester || null,
          programs: action.payload.programs || [],
          selectedProgram: action.payload.selectedProgram || null,
          programFull: action.payload.programFull || null,
          programSn: action.payload.programSn || null,
        },
      }
    }

    case 'LOGOUT':
      return {
        ...state,
        user: {
          ...state.user,
          email: null,
          authProvider: 'guest',
          isAuthenticated: false,
        },
        session: {
          token: null,
          collegeId: state.session.collegeId || DEFAULT_COLLEGE_ID,
          capabilities: resolveCollegeCapabilities(state.session.collegeId || DEFAULT_COLLEGE_ID),
          semesters: [],
          selectedSemester: null,
          programs: [],
          selectedProgram: null,
          programFull: null,
          programSn: null,
        },
      }

    case 'SET_SESSION_SEMESTERS':
      return {
        ...state,
        session: {
          ...state.session,
          // Keep the known list when a semester page comes back without one
          // (e.g. a semester with no data yet); otherwise the picker disappears.
          semesters: action.payload.semesters?.length > 0 ? action.payload.semesters : state.session.semesters,
          selectedSemester: action.payload.selectedSemester || null,
          programs: action.payload.programs?.length > 0 ? action.payload.programs : state.session.programs,
          selectedProgram: action.payload.selectedProgram !== undefined ? action.payload.selectedProgram : state.session.selectedProgram,
        },
      }

    case 'SET_SELECTED_SEMESTER':
      return {
        ...state,
        session: {
          ...state.session,
          selectedSemester: action.payload,
        },
      }

    case 'SET_SELECTED_PROGRAM':
      return {
        ...state,
        session: {
          ...state.session,
          selectedProgram: action.payload,
        },
      }

    case 'SET_ATTENDANCE_DATA':
      return {
        ...state,
        attendance: buildAttendanceState(action.payload),
      }

    case 'SET_SELECTED_TARGET':
      return {
        ...state,
        selectedTarget: action.payload,
      }

    case 'SET_LOADING':
      return {
        ...state,
        ui: {
          ...state.ui,
          isLoading: action.payload,
        },
      }

    case 'SET_ERROR':
      return {
        ...state,
        ui: {
          ...state.ui,
          error: action.payload,
        },
      }

    default:
      return state
  }
}

function AppStateProvider({ children, initialSession = null }) {
  const [state, dispatch] = useReducer(
    appStateReducer,
    initialSession,
    (session) => (
      session
        ? appStateReducer(initialState, { type: 'SET_AUTH_SESSION', payload: session })
        : initialState
    ),
  )

  const value = useMemo(() => state, [state])

  return (
    <AppStateContext.Provider value={value}>
      <AppDispatchContext.Provider value={dispatch}>{children}</AppDispatchContext.Provider>
    </AppStateContext.Provider>
  )
}

function useAppState() {
  const context = useContext(AppStateContext)

  if (!context) {
    throw new Error('useAppState must be used within AppStateProvider')
  }

  return context
}

function useAppDispatch() {
  const context = useContext(AppDispatchContext)

  if (!context) {
    throw new Error('useAppDispatch must be used within AppStateProvider')
  }

  return context
}

// Context hooks intentionally live beside their provider so every consumer
// shares these private contexts.
// eslint-disable-next-line react-refresh/only-export-components
export { AppStateProvider, useAppDispatch, useAppState }
