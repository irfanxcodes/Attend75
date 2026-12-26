import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AppRoutes from '../routes/AppRoutes'
import { AppStateProvider, useAppState } from '../store/AppStateProvider'
import { fetchAttendance, fetchPortalHealth, fetchSessionStatus } from '../services/attendanceApi'
import {
  clearOfflineCopies,
  isOfflineError,
  loadOfflineCopy,
  saveOfflineCopy,
} from '../services/offlineCache'
import { clearAllCachedData } from '../services/sessionPersistence'

vi.mock('../services/attendanceApi', () => ({
  fetchAttendance: vi.fn(),
  fetchSessionStatus: vi.fn(),
  fetchPortalHealth: vi.fn(),
  loginWithFirebase: vi.fn(),
  revokeSession: vi.fn(),
}))
vi.mock('../services/firebaseAuth', () => ({
  subscribeToFirebaseAuthState: (callback) => { callback(null); return () => {} },
  signOutFirebaseUser: vi.fn(),
}))
vi.mock('../services/cmrAttendanceRefresh', () => ({ fetchRestoredCmrAttendance: vi.fn() }))

function SubjectNames() {
  const { attendance, ui } = useAppState()
  return (
    <>
      <div>{attendance.subjects.map((s) => s.name).join(', ') || 'no subjects'}</div>
      {ui.error ? <p role="alert">{ui.error}</p> : null}
    </>
  )
}
vi.mock('../components/layout/AppLayout', () => ({ default: () => <div>app opened<SubjectNames /></div> }))
vi.mock('../pages/Login', () => ({ default: () => <div>login page</div> }))

const ROLL = '24FMUCHH014059'
const SAVED_SESSION = {
  token: 'saved-token',
  rollNumber: ROLL,
  name: 'Student',
  portalName: 'Student',
  authProvider: 'guest',
  collegeId: 'icfai',
  semesters: [{ id: '12', label: 'Semester - VI' }],
  selectedSemester: '12',
  programs: [],
  selectedProgram: null,
  expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
}

function saveSessionWithAttendance() {
  window.localStorage.setItem('attend75.persistedSession', JSON.stringify(SAVED_SESSION))
  window.localStorage.setItem('attend75.cachedAttendance', JSON.stringify({
    rollNumber: ROLL,
    selectedSemester: '12',
    selectedProgram: null,
    collegeId: 'icfai',
    subjects: [{ id: 'bs', name: 'Business Strategy', totalClasses: 24, attendedClasses: 20 }],
    feasibility: null,
    cachedAt: Date.now() - 3600000,
  }))
}

function renderApp(path = '/app/dashboard') {
  return render(
    <AppStateProvider>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AppStateProvider>,
  )
}

describe('opening the app without internet', () => {
  let onLine
  beforeEach(() => {
    window.localStorage.clear()
    vi.clearAllMocks()
    onLine = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true)
  })
  afterEach(() => onLine.mockRestore())

  it('opens with the saved session and attendance when the device is offline', async () => {
    saveSessionWithAttendance()
    onLine.mockReturnValue(false)
    renderApp()
    expect(await screen.findByText('app opened')).toBeInTheDocument()
    expect(screen.getByText('Business Strategy')).toBeInTheDocument()
    expect(fetchSessionStatus).not.toHaveBeenCalled()
  })

  it('opens with the saved session when the session check cannot reach the server', async () => {
    saveSessionWithAttendance()
    fetchSessionStatus.mockRejectedValue(new TypeError('Failed to fetch'))
    renderApp()
    expect(await screen.findByText('app opened')).toBeInTheDocument()
    expect(screen.getByText('Business Strategy')).toBeInTheDocument()
  })

  it('opens with the saved session when the check hangs and the server is unreachable', async () => {
    saveSessionWithAttendance()
    fetchSessionStatus.mockReturnValue(new Promise(() => {}))
    fetchPortalHealth.mockResolvedValue({ reachable: false, portalStatus: 'unknown' })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      renderApp()
      await vi.advanceTimersByTimeAsync(8000)
      expect(await screen.findByText('app opened')).toBeInTheDocument()
      expect(screen.getByText('Business Strategy')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps waiting for real data when internet works but the portal is slow', async () => {
    saveSessionWithAttendance()
    let answerSessionCheck
    fetchSessionStatus.mockReturnValue(new Promise((resolve) => { answerSessionCheck = resolve }))
    fetchPortalHealth.mockResolvedValue({ reachable: true, portalStatus: 'unknown' })
    fetchAttendance.mockResolvedValue({
      attendanceData: { subjects: [{ id: 'bs', name: 'Fresh Strategy', totalClasses: 25, attendedClasses: 21 }] },
      selectedSemester: '12',
      selectedProgram: null,
      semesters: [],
      programs: [],
    })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      renderApp()
      await vi.advanceTimersByTimeAsync(20000)
      expect(screen.queryByText('app opened')).not.toBeInTheDocument()
      expect(await screen.findByText(/college portal is slow/i)).toBeInTheDocument()
      answerSessionCheck({ status: 'linked', expiresAt: null, collegeId: 'icfai' })
      expect(await screen.findByText('Fresh Strategy')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens with the saved copy if a slow portal never answers', async () => {
    saveSessionWithAttendance()
    fetchSessionStatus.mockReturnValue(new Promise(() => {}))
    fetchPortalHealth.mockResolvedValue({ reachable: true, portalStatus: 'unknown' })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      renderApp()
      await vi.advanceTimersByTimeAsync(59000)
      expect(screen.queryByText('app opened')).not.toBeInTheDocument()
      await vi.advanceTimersByTimeAsync(2000)
      expect(await screen.findByText('app opened')).toBeInTheDocument()
      expect(screen.getByText('Business Strategy')).toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent('too slow right now. Showing your last saved attendance')
    } finally {
      vi.useRealTimers()
    }
  })

  it("opens with the saved copy and says so when the college portal can't be reached", async () => {
    saveSessionWithAttendance()
    fetchSessionStatus.mockReturnValue(new Promise(() => {}))
    fetchPortalHealth.mockResolvedValue({ reachable: true, portalStatus: 'down' })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      renderApp()
      await vi.advanceTimersByTimeAsync(8000)
      expect(await screen.findByText('app opened')).toBeInTheDocument()
      expect(screen.getByText('Business Strategy')).toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent('Your college portal is down right now. Showing your last saved attendance.')
      expect(screen.queryByText(/college portal is slow/i)).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops waiting as soon as the portal is found unreachable', async () => {
    saveSessionWithAttendance()
    fetchSessionStatus.mockReturnValue(new Promise(() => {}))
    fetchPortalHealth
      .mockResolvedValueOnce({ reachable: true, portalStatus: 'unknown' })
      .mockResolvedValue({ reachable: true, portalStatus: 'down' })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      renderApp()
      await vi.advanceTimersByTimeAsync(9000)
      expect(await screen.findByText(/college portal is slow/i)).toBeInTheDocument()
      await vi.advanceTimersByTimeAsync(4500)
      expect(await screen.findByText('app opened')).toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent('college portal is down right now')
    } finally {
      vi.useRealTimers()
    }
  })

  it('says the portal is down when the session check reports it', async () => {
    saveSessionWithAttendance()
    fetchSessionStatus.mockResolvedValue({ status: 'unknown', portalStatus: 'down', expiresAt: null, collegeId: 'icfai' })
    renderApp()
    expect(await screen.findByText('app opened')).toBeInTheDocument()
    expect(screen.getByText('Business Strategy')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Your college portal is down right now. Showing your last saved attendance.')
    expect(fetchAttendance).not.toHaveBeenCalled()
  })

  it('says attendance will show later when the portal is down and nothing was saved', async () => {
    window.localStorage.setItem('attend75.persistedSession', JSON.stringify(SAVED_SESSION))
    fetchSessionStatus.mockResolvedValue({ status: 'unknown', portalStatus: 'down', expiresAt: null, collegeId: 'icfai' })
    renderApp()
    expect(await screen.findByText('app opened')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent("Your attendance will show once it's back.")
  })

  it('shows fresh attendance, not the saved copy, when online', async () => {
    saveSessionWithAttendance()
    fetchSessionStatus.mockResolvedValue({ status: 'linked', expiresAt: null, collegeId: 'icfai' })
    fetchAttendance.mockResolvedValue({
      attendanceData: { subjects: [{ id: 'bs', name: 'Fresh Strategy', totalClasses: 25, attendedClasses: 21 }] },
      selectedSemester: '12',
      selectedProgram: null,
      semesters: [],
      programs: [],
    })
    renderApp()
    expect(await screen.findByText('Fresh Strategy')).toBeInTheDocument()
    expect(fetchAttendance).toHaveBeenCalledWith({ token: 'saved-token', semesterId: '12', programId: null })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('opens without sample data when no attendance was saved', async () => {
    window.localStorage.setItem('attend75.persistedSession', JSON.stringify(SAVED_SESSION))
    fetchSessionStatus.mockRejectedValue(new TypeError('Failed to fetch'))
    renderApp()
    expect(await screen.findByText('app opened')).toBeInTheDocument()
    expect(screen.getByText('no subjects')).toBeInTheDocument()
  })

  it('still sends an expired session to the login page', async () => {
    saveSessionWithAttendance()
    fetchSessionStatus.mockResolvedValue({ status: 'expired', expiresAt: null })
    renderApp()
    expect(await screen.findByText('login page')).toBeInTheDocument()
    expect(window.localStorage.getItem('attend75.persistedSession')).toBeNull()
  })
})

describe('offline copies', () => {
  beforeEach(() => window.localStorage.clear())

  const owner = { rollNumber: ROLL, collegeId: 'icfai', selectedSemester: '12', selectedProgram: null }

  it('returns a copy only for the same student, college, semester and program', () => {
    saveOfflineCopy('timetable', owner, { schedule: { Monday: [] } })
    expect(loadOfflineCopy('timetable', { ...owner, rollNumber: ROLL.toLowerCase() })?.data)
      .toEqual({ schedule: { Monday: [] } })
    expect(loadOfflineCopy('timetable', { ...owner, rollNumber: '24FMUCHH000001' })).toBeNull()
    expect(loadOfflineCopy('timetable', { ...owner, selectedSemester: '10' })).toBeNull()
    expect(loadOfflineCopy('timetable', { ...owner, collegeId: 'cmr' })).toBeNull()
  })

  it('is removed on logout', () => {
    saveOfflineCopy('notices', { rollNumber: ROLL, collegeId: 'icfai' }, { notices: [], total: 0 })
    clearAllCachedData()
    expect(loadOfflineCopy('notices', { rollNumber: ROLL, collegeId: 'icfai' })).toBeNull()
    clearOfflineCopies()
  })

  it('treats only network failures as offline', () => {
    expect(isOfflineError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isOfflineError(Object.assign(new Error('Session expired'), { status: 401 }))).toBe(false)
  })
})
