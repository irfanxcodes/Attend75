/**
 * Session Persistence Service
 *
 * Persists the opaque session token and minimal user metadata
 * so that guest users remain logged in when the PWA is reopened.
 *
 * Security notes:
 * - We NEVER store passwords or credentials locally.
 * - Only the opaque session token is stored (expiry is issued by the server).
 * - Token validation is always done server-side via POST /session/status.
 * - Firebase users don't need this — Firebase SDK handles its own persistence.
 */

import { DEFAULT_COLLEGE_ID, normalizeCollegeId, resolveCollegeCapabilities } from '../colleges/registry'
import { clearOfflineCopies } from './offlineCache'

const SESSION_KEY = 'attend75.persistedSession'
const ATTENDANCE_CACHE_KEY = 'attend75.cachedAttendance'
const MARKS_CACHE_KEY = 'attend75.cachedMarks'
const STREAK_CACHE_PREFIX = 'attend75.streak.'

// Expiry is issued by the backend; the browser does not invent a separate TTL.

/**
 * Persist a guest session after successful login.
 * Only stores the token + non-sensitive user info.
 */
export function persistSession({ token, expiresAt, rollNumber, name, portalName, authProvider, collegeId = DEFAULT_COLLEGE_ID, capabilities, semesters, selectedSemester, programs, selectedProgram, programFull, programSn }) {
  const expiresAtMs = Date.parse(expiresAt || '')
  if (!token || authProvider === 'firebase' || !Number.isFinite(expiresAtMs)) {
    // Firebase sessions are handled by Firebase SDK — no need to persist here.
    return
  }

  const payload = {
    token,
    rollNumber: rollNumber || '',
    name: name || '',
    portalName: portalName || '',
    authProvider: authProvider || 'guest',
    collegeId: normalizeCollegeId(collegeId),
    capabilities: resolveCollegeCapabilities(collegeId, capabilities),
    semesters: semesters || [],
    selectedSemester: selectedSemester || null,
    programs: programs || [],
    selectedProgram: selectedProgram || null,
    programFull: programFull || null,
    programSn: programSn || null,
    expiresAt,
  }

  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(payload))
  } catch {
    // Storage full or disabled — silent fail, user just won't have persistence
  }
}

/**
 * Load a previously persisted guest session.
 * Returns null if no session exists or if it has expired client-side.
 */
export function loadPersistedSession() {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY)
    if (!raw) return null

    const payload = JSON.parse(raw)
    const expiresAtMs = Date.parse(payload?.expiresAt || '')
    if (!payload?.token || !Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
      clearPersistedSession()
      return null
    }

    return {
      token: payload.token,
      rollNumber: payload.rollNumber || '',
      name: payload.name || '',
      portalName: payload.portalName || '',
      authProvider: payload.authProvider || 'guest',
      collegeId: normalizeCollegeId(payload.collegeId || DEFAULT_COLLEGE_ID),
      capabilities: resolveCollegeCapabilities(
        payload.collegeId || DEFAULT_COLLEGE_ID,
        payload.capabilities,
      ),
      expiresAt: payload.expiresAt,
      semesters: payload.semesters || [],
      selectedSemester: payload.selectedSemester || null,
      programs: payload.programs || [],
      selectedProgram: payload.selectedProgram || null,
      programFull: payload.programFull || null,
      programSn: payload.programSn || null,
    }
  } catch {
    clearPersistedSession()
    return null
  }
}

/**
 * Clear persisted session data.
 * Called on logout or when session is confirmed expired by server.
 */
export function clearPersistedSession() {
  try {
    window.localStorage.removeItem(SESSION_KEY)
  } catch {
    // Ignore
  }
}

/**
 * Owner fields stored with each cached snapshot: which student, semester and program
 * the data was fetched for. Empty semester/program ids normalise to null.
 */
function buildSnapshotOwner({ rollNumber, selectedSemester, selectedProgram, collegeId = DEFAULT_COLLEGE_ID } = {}) {
  return {
    rollNumber: String(rollNumber || '').trim().toUpperCase(),
    selectedSemester: selectedSemester ? String(selectedSemester) : null,
    selectedProgram: selectedProgram ? String(selectedProgram) : null,
    collegeId: normalizeCollegeId(collegeId),
  }
}

/**
 * True only if the snapshot was cached for this session's roll number, semester and program.
 * Snapshots saved before the owner fields existed can't be attributed, so they never match.
 */
function isSnapshotForSession(payload, session) {
  const hasOwnerFields = ['rollNumber', 'selectedSemester', 'selectedProgram'].every((field) => field in payload)
  if (!hasOwnerFields) return false

  const stored = buildSnapshotOwner(payload)
  const current = buildSnapshotOwner(session)
  return Boolean(stored.rollNumber)
    && stored.rollNumber === current.rollNumber
    && stored.selectedSemester === current.selectedSemester
    && stored.selectedProgram === current.selectedProgram
    && stored.collegeId === current.collegeId
}

/**
 * Cache attendance data snapshot for instant display on next app open.
 * This is non-sensitive aggregate data (subject names, percentages).
 * `owner` is the session the data was fetched for: { rollNumber, selectedSemester, selectedProgram }.
 */
export function persistAttendanceSnapshot(attendanceData, owner) {
  if (!attendanceData) return

  try {
    const payload = {
      ...buildSnapshotOwner(owner),
      subjects: attendanceData.subjects || [],
      feasibility: attendanceData.feasibility || null,
      cachedAt: Date.now(),
    }
    window.localStorage.setItem(ATTENDANCE_CACHE_KEY, JSON.stringify(payload))
  } catch {
    // Storage full — silent fail
  }
}

/**
 * Load cached attendance snapshot for `session` ({ rollNumber, selectedSemester, selectedProgram }).
 * Returns null if no cache exists or it belongs to another student, semester or program.
 * Includes `cachedAt` timestamp for UI to show "last updated" info.
 */
export function loadAttendanceSnapshot(session) {
  try {
    const raw = window.localStorage.getItem(ATTENDANCE_CACHE_KEY)
    if (!raw) return null

    const payload = JSON.parse(raw)
    if (!payload?.subjects) return null
    if (!isSnapshotForSession(payload, session)) return null

    return {
      subjects: payload.subjects,
      feasibility: payload.feasibility || null,
      cachedAt: payload.cachedAt || null,
    }
  } catch {
    return null
  }
}

/**
 * Clear cached attendance data.
 * Called on logout.
 */
export function clearAttendanceSnapshot() {
  try {
    window.localStorage.removeItem(ATTENDANCE_CACHE_KEY)
  } catch {
    // Ignore
  }
}

/**
 * Cache marks data snapshot for offline viewing.
 * `owner` is the session the marks were fetched for: { rollNumber, selectedSemester, selectedProgram }.
 */
export function persistMarksSnapshot(marksData, owner) {
  if (!marksData) return

  try {
    const payload = {
      ...buildSnapshotOwner(owner),
      subjects: marksData.subjects || [],
      semesters: marksData.semesters || [],
      cachedAt: Date.now(),
    }
    window.localStorage.setItem(MARKS_CACHE_KEY, JSON.stringify(payload))
  } catch {
    // Storage full — silent fail
  }
}

/**
 * Load cached marks snapshot for `session` ({ rollNumber, selectedSemester, selectedProgram }).
 * Returns null if no cache exists or it belongs to another student, semester or program.
 */
export function loadMarksSnapshot(session) {
  try {
    const raw = window.localStorage.getItem(MARKS_CACHE_KEY)
    if (!raw) return null

    const payload = JSON.parse(raw)
    if (!payload?.subjects) return null
    if (!isSnapshotForSession(payload, session)) return null

    return {
      subjects: payload.subjects,
      semesters: payload.semesters || [],
      selectedSemester: payload.selectedSemester || null,
      cachedAt: payload.cachedAt || null,
    }
  } catch {
    return null
  }
}

/**
 * Clear all cached data (attendance + marks + streaks + timetable).
 * Called on logout.
 */
export function clearAllCachedData() {
  clearAttendanceSnapshot()
  try {
    window.localStorage.removeItem(MARKS_CACHE_KEY)
  } catch {
    // Ignore
  }
  // Remove every cached streak (attend75.streak.<roll>.<program>.<semester>.<date>, see HistoryPage)
  try {
    const streakKeys = []
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index)
      if (key && key.startsWith(STREAK_CACHE_PREFIX)) streakKeys.push(key)
    }
    streakKeys.forEach((key) => window.localStorage.removeItem(key))
  } catch {
    // Ignore
  }
  // Clear timetable from sessionStorage — prevents next user on same browser
  // from seeing the previous user's timetable
  try {
    sessionStorage.removeItem('attend75_timetable_cache')
  } catch {
    // Ignore
  }
  // Offline copies of the timetable, notices and attendance history
  clearOfflineCopies()
}

/**
 * Get a human-readable "time ago" string from a timestamp.
 * Used for "Last updated X ago" display.
 */
export function formatTimeAgo(timestamp) {
  if (!timestamp) return null

  const seconds = Math.floor((Date.now() - timestamp) / 1000)

  if (seconds < 30) return 'just now'
  if (seconds < 60) return `${seconds}s ago`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86400)}d ago`
}
