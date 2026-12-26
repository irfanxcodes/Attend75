import {
  DEFAULT_COLLEGE_ID,
  normalizeCollegeId,
  resolveCollegeCapabilities,
} from '../colleges/registry'

const configuredApiBaseUrl = String(import.meta.env.VITE_API_BASE_URL || '').trim()

function resolveApiBaseUrl() {
  if (import.meta.env.DEV) {
    return 'http://127.0.0.1:8000'
  }

  if (configuredApiBaseUrl) {
    return configuredApiBaseUrl
  }

  // Always use the absolute backend URL in production.
  // Relative API routes can redirect between hostnames and break CORS on POST.
  return 'https://api.attend75.xyz'
}

const API_BASE_URL = resolveApiBaseUrl()

class ApiError extends Error {
  constructor(message, { code = 'UNKNOWN_ERROR', status = 0, endpoint = 'generic' } = {}) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.endpoint = endpoint
  }
}

const inFlightRequests = new Map()

function withInFlightRequest(key, requestFactory) {
  if (inFlightRequests.has(key)) {
    return inFlightRequests.get(key)
  }

  const requestPromise = Promise.resolve()
    .then(() => requestFactory())
    .finally(() => {
      inFlightRequests.delete(key)
    })

  inFlightRequests.set(key, requestPromise)
  return requestPromise
}

function delay(ms) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

function abortError(message = 'Request cancelled') {
  return new DOMException(message, 'AbortError')
}

function delayWithSignal(ms, signal) {
  if (signal?.aborted) return Promise.reject(abortError())
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(abortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000, callerSignal) {
  if (callerSignal?.aborted) throw abortError()
  const controller = new AbortController()
  let timedOut = false
  const onAbort = () => controller.abort()
  callerSignal?.addEventListener('abort', onAbort, { once: true })
  const timer = window.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } catch (error) {
    if (callerSignal?.aborted) throw abortError()
    if (timedOut) throw new DOMException('Request timed out', 'TimeoutError')
    throw error
  } finally {
    window.clearTimeout(timer)
    callerSignal?.removeEventListener('abort', onAbort)
  }
}

// The college portal's own site can't be reached ("This site can't be
// reached" in a browser), so nothing on our side can load fresh data.
export const PORTAL_DOWN_MESSAGE = 'Your college portal is down right now. Try again in a little while.'

function buildFriendlyMessage(endpoint, code, fallbackMessage) {
  const normalizedCode = (code || '').trim().toUpperCase()
  if (normalizedCode === 'PORTAL_DOWN' || normalizedCode === 'PORTAL_OFFLINE') {
    return PORTAL_DOWN_MESSAGE
  }

  // Portal down/unreachable — same message regardless of endpoint
  if (normalizedCode === 'PORTAL_UNREACHABLE') {
    return 'The portal is busy right now — too many students logging in at once. Give it a minute and try again.'
  }
  if (normalizedCode === 'PORTAL_TIMEOUT') {
    return 'The portal is responding slowly right now. Wait a moment and try again.'
  }
  // The request never reached our server (offline, blocked, or the server is down)
  if (normalizedCode === 'NETWORK_ERROR') {
    return "Can't reach Attend75 right now. Check your internet connection and try again."
  }
  // The request never reached our server (offline, blocked, or the server is down)
  if (normalizedCode === 'NETWORK_ERROR') {
    return "Can't reach Attend75 right now. Check your internet connection and try again."
  }

    if (endpoint === 'login') {
      if (normalizedCode === 'INVALID_USERNAME') {
        return 'Invalid username or roll number. Please check and try again.'
      }
      if (normalizedCode === 'INCORRECT_PASSWORD') {
        return 'Incorrect password. Please try again.'
      }
      if (normalizedCode === 'LOGIN_FAILED') {
        return 'The college portal rejected this sign-in. Please check your login details and try again.'
      }
      if (normalizedCode === 'LOGIN_REQUEST_HTTP_403') {
        return 'The college portal blocked this request. Please try again in a moment.'
      }
      if (normalizedCode === 'LOGIN_REQUEST_HTTP_500') {
        return 'The college portal returned an error. Please try again in a few minutes.'
      }
      return 'Something went wrong. Please try again.'
    }

  if (endpoint === 'attendance' || endpoint === 'attendance-history' || endpoint === 'session-status') {
    if (normalizedCode.startsWith('SESSION_EXPIRED')) {
      return 'Your session has expired. Please log in again.'
    }
    if (normalizedCode === 'SEMESTER_SWITCH_MISMATCH') {
      return 'Unable to switch semester on portal. Please try again.'
    }
    if (normalizedCode.includes('TIMEOUT') || normalizedCode === 'PORTAL_TIMEOUT') {
      return 'The portal is responding slowly right now. Wait a moment and try again.'
    }
    if (normalizedCode === 'DATA_FETCH_FAILED' || normalizedCode === 'PORTAL_UNREACHABLE') {
      return 'The portal is busy right now — too many students logging in at once. Give it a minute and try again.'
    }
    if (normalizedCode.includes('HTTP_403') || normalizedCode.includes('HTTP_429')) {
      return 'The portal is temporarily busy. Give it a moment and try again.'
    }
    return 'Unable to load your data. Please try again later.'
  }

  if (endpoint === 'firebase-login') {
    if (normalizedCode === 'FIREBASE_AUTH_FAILED') {
      return 'Google sign-in is unavailable right now. For local setup, configure backend Firebase Admin credentials and try again.'
    }
    if (normalizedCode === 'PORTAL_CREDENTIALS_INVALID') {
      return 'Your linked portal credentials need to be updated.'
    }
    if (normalizedCode === 'PORTAL_DATA_FETCH_FAILED') {
      return 'Unable to load your data. Please try again later.'
    }
    if (normalizedCode.includes('TIMEOUT')) {
      return 'The portal timed out while signing in. Please try again.'
    }
    return 'Unable to sign in with Google. Please try again.'
  }

  if (endpoint === 'firebase-link') {
    if (normalizedCode === 'FIREBASE_AUTH_FAILED') {
      return 'Authentication failed while linking credentials. For local setup, configure backend Firebase Admin credentials and try again.'
    }
    if (normalizedCode === 'PORTAL_CREDENTIALS_INVALID') {
      return 'Invalid portal credentials. Please check and try again.'
    }
    if (normalizedCode === 'PORTAL_DATA_FETCH_FAILED') {
      return 'Unable to load your data. Please try again later.'
    }
    if (normalizedCode.includes('TIMEOUT')) {
      return 'The portal timed out while linking credentials. Please try again.'
    }
    return 'Authentication failed. Please try again.'
  }

  if (endpoint === 'feedback') {
    if (normalizedCode === 'FEEDBACK_SAVE_FAILED') {
      return 'Unable to save feedback right now. Please try again shortly.'
    }
    return 'Unable to submit feedback right now. Please try again.'
  }

  if (endpoint === 'marks') {
    if (normalizedCode.startsWith('SESSION_EXPIRED')) {
      return 'Your session has expired. Please log in again.'
    }
    if (
      normalizedCode === 'MARKS_TABLE_NOT_FOUND' ||
      normalizedCode === 'MARKS_ROWS_NOT_FOUND' ||
      normalizedCode === 'MARKS_EMPTY_RESPONSE'
    ) {
      return 'Marks are not available yet for this semester.'
    }
    if (normalizedCode === 'MARKS_HTML_STRUCTURE_CHANGED' || normalizedCode === 'MARKS_PARSER_FAILURE') {
      return 'Portal marks format changed. Please try again later.'
    }
    if (normalizedCode.includes('TIMEOUT') || normalizedCode === 'PORTAL_TIMEOUT') {
      return 'The portal is responding slowly right now. Wait a moment and try again.'
    }
    if (normalizedCode === 'DATA_FETCH_FAILED' || normalizedCode === 'PORTAL_UNREACHABLE') {
      return 'The portal is busy right now — too many students logging in at once. Give it a minute and try again.'
    }
    return 'Unable to load marks right now. Please try again.'
  }

  if (endpoint === 'faculty-contacts') {
    if (normalizedCode.startsWith('SESSION_EXPIRED')) {
      return 'Your session has expired. Please log in again.'
    }
    if (normalizedCode.includes('TIMEOUT')) {
      return 'Faculty details are taking too long to load. Please try again.'
    }
    return 'Unable to load faculty email right now. Please try again.'
  }

  return fallbackMessage || 'Something went wrong during sign-in.'
}

function normalizeAttendancePayload(data) {
  const rows = Array.isArray(data?.attendance) ? data.attendance : []

  const subjects = rows
    .map((item, index) => {
      const totalClasses = Number(item.sessions) || 0
      const attendedClasses = Number(item.attended) || 0
      const displayName = (item.subject || '').trim() || (item.code || '').trim()
      const shortName = (item.course_abbr || '').trim() || null

      if (!displayName) {
        return null
      }

      return {
        id: (item.code || `subject-${index}`).toLowerCase(),
        name: displayName,
        shortName,
        totalClasses,
        attendedClasses,
        totalSessions: Number(item.total_sessions) || null,
        // null = the portal gave no planned total for this subject (unknown, not 0)
        remainingClasses:
          item.remaining_classes === null || item.remaining_classes === undefined || item.remaining_classes === ''
            ? null
            : Number(item.remaining_classes),
        maxPossiblePercentage:
          item.max_possible_percentage === null || item.max_possible_percentage === undefined
            ? null
            : Number(item.max_possible_percentage),
      }
    })
    .filter(Boolean)

  return {
    subjects,
    history: [],
    semesters: Array.isArray(data?.semesters) ? data.semesters : [],
    selectedSemester: data?.selected_semester || null,
    programs: Array.isArray(data?.programs) ? data.programs : [],
    selectedProgram: data?.selected_program || null,
    feasibility: data?.feasibility || null,
  }
}

async function parseApiResponse(response, endpoint = 'generic') {
  const payload = await response.json().catch(() => ({}))

  if (!response.ok || payload.status === 'error') {
    const endpointKey = String(endpoint || '').toLowerCase()
    const fallbackCode = endpointKey.startsWith('firebase')
      ? 'FIREBASE_AUTH_FAILED'
      : (response.status === 401 ? 'SESSION_EXPIRED' : 'UNKNOWN_ERROR')
    const errorCode = (payload?.error_code || '').trim() || fallbackCode
    const message = buildFriendlyMessage(endpoint, errorCode, payload?.message)
    throw new ApiError(message, {
      code: errorCode,
      status: response.status,
      endpoint,
    })
  }

  return payload.data || {}
}

export function isSessionExpiredError(error) {
  return (error?.code || '').toUpperCase().startsWith('SESSION_EXPIRED')
}

export function isPortalDownError(error) {
  if (!error) return false
  const code = (error?.code || '').toUpperCase()
  return code === 'PORTAL_UNREACHABLE' || code === 'PORTAL_TIMEOUT' || code === 'PORTAL_DOWN' || code === 'PORTAL_OFFLINE'
    || code === 'DATA_FETCH_FAILED' || code === 'NETWORK_ERROR'
}

export function isFirebaseAuthError(error) {
  if (!error) return false
  const endpoint = (error.endpoint || '').toLowerCase()
  return error.status === 401 && (endpoint === 'firebase-login' || endpoint === 'firebase-link')
}

export function isPortalCredentialError(error) {
  return (error?.code || '').toUpperCase() === 'PORTAL_CREDENTIALS_INVALID'
}

/**
 * Portal login. `onAuthenticated` is called once, as soon as the backend reports
 * that the portal accepted the credentials (attendance is still loading then).
 * Older backends never report it; the login still completes normally.
 */
export async function login(credentials, { signal, onAuthenticated } = {}) {
  const username = credentials?.username?.trim()
  const password = credentials?.password ?? ''
  const collegeId = normalizeCollegeId(credentials?.collegeId || DEFAULT_COLLEGE_ID)

  if (!username || !password) {
    throw new Error('Enter both username and password to continue.')
  }

  let jobId = null
  let terminalResultConsumed = false
  try {
    let startResp
    try {
      startResp = await fetchWithTimeout(`${API_BASE_URL}/login/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roll_number: username,
          password,
          college_id: collegeId,
          // Stay signed in until logout; the server keeps the portal password
          // encrypted to renew the portal login when the portal ends it.
          keep_signed_in: credentials?.keepSignedIn !== false,
        }),
      }, 10000, signal)
    } catch (error) {
      if (signal?.aborted) throw error
      const code = error?.name === 'TimeoutError' ? 'PORTAL_TIMEOUT' : 'NETWORK_ERROR'
      throw new ApiError(buildFriendlyMessage('login', code, ''), {
        code,
        status: error?.name === 'TimeoutError' ? 504 : 0,
        endpoint: 'login',
      })
    }

    const startData = await startResp.json().catch(() => ({}))
    if (!startResp.ok || !startData.job_id) {
      const errorCode = (startData?.error_code || `HTTP_${startResp.status}`).toUpperCase()
      throw new ApiError(
        startData?.message || buildFriendlyMessage('login', errorCode, ''),
        { code: errorCode, status: startResp.status, endpoint: 'login' },
      )
    }
    jobId = startData.job_id

    const pollStart = Date.now()
    let pollAttempt = 0
    while (Date.now() - pollStart < 270000) {
      // Check once immediately. Use a short interval while logins normally
      // finish, then back off to protect the single-process VPS on slow runs.
      if (pollAttempt > 0) {
        await delayWithSignal(pollAttempt <= 10 ? 500 : 1000, signal)
      }
      pollAttempt += 1

      let pollResp
      try {
        pollResp = await fetchWithTimeout(
          `${API_BASE_URL}/login/result?job_id=${encodeURIComponent(jobId)}`,
          {},
          10000,
          signal,
        )
      } catch (error) {
        if (signal?.aborted) throw error
        if (error?.name === 'TimeoutError' || error instanceof TypeError) continue
        throw error
      }

      const pollData = await pollResp.json().catch(() => ({}))
      if (pollData.status === 'pending') {
        if (pollData.stage === 'authenticated' && onAuthenticated) {
          const notify = onAuthenticated
          onAuthenticated = null
          notify()
        }
        continue
      }
      terminalResultConsumed = true
      if (pollData.status === 'success') {
        return _buildLoginResult(pollData.data || {}, username, collegeId)
      }

      const errorCode = (pollData?.error_code || 'PORTAL_UNREACHABLE').toUpperCase()
      throw new ApiError(
        pollData?.message || buildFriendlyMessage('login', errorCode, ''),
        { code: errorCode, status: pollResp.status, endpoint: 'login' },
      )
    }

    throw new ApiError(buildFriendlyMessage('login', 'PORTAL_TIMEOUT', ''), {
      code: 'PORTAL_TIMEOUT', status: 504, endpoint: 'login',
    })
  } finally {
    if (jobId && !terminalResultConsumed) {
      fetch(`${API_BASE_URL}/login/jobs/${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
        keepalive: true,
      }).catch(() => {})
    }
  }
}

function _buildLoginResult(data, username, requestedCollegeId = DEFAULT_COLLEGE_ID) {
  const normalized = normalizeAttendancePayload(data)
  const collegeId = normalizeCollegeId(data.college_id || requestedCollegeId)
  const rollNumber = (data.roll_number || username || '').toUpperCase()
  const studentName = (data.student_name || '').trim() || rollNumber
  return {
    id: rollNumber,
    name: studentName,
    portalName: studentName,
    rollNumber,
    authProvider: 'guest',
    collegeId,
    capabilities: resolveCollegeCapabilities(collegeId, data.capabilities),
    token: data.token,
    expiresAt: data.session_expires_at || null,
    semesters: normalized.semesters,
    selectedSemester: normalized.selectedSemester,
    programs: normalized.programs,
    selectedProgram: normalized.selectedProgram,
    programFull: (data.program_full || '').trim() || null,
    programSn: (data.program_sn || '').trim() || null,
    attendanceData: {
      subjects: normalized.subjects,
      history: normalized.history,
      feasibility: normalized.feasibility,
    },
  }
}

export async function fetchSessionStatus(token) {
  const cleanedToken = (token || '').trim()
  if (!cleanedToken) {
    return { status: 'expired', expiresAt: null }
  }

  const requestKey = `session-status:${cleanedToken}`
  return withInFlightRequest(requestKey, async () => {
    const response = await fetch(`${API_BASE_URL}/session/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: cleanedToken }),
    })

    const data = await parseApiResponse(response, 'session-status')
    return {
      status: data?.session_status || 'unknown',
      // 'down' when the college portal itself can't be reached.
      portalStatus: data?.portal_status || 'unknown',
      expiresAt: data?.session_expires_at || null,
      name: data?.student_name || null,
      collegeId: normalizeCollegeId(data?.college_id || DEFAULT_COLLEGE_ID),
    }
  })
}

/**
 * Whether the Attend75 server answers within `timeoutMs`. /health does not
 * contact the college portal, so a slow portal still counts as reachable;
 * only a missing or unusable connection (or our server being down) fails.
 */
export async function isApiReachable(timeoutMs = 4000) {
  try {
    const response = await fetchWithTimeout(`${API_BASE_URL}/health`, { cache: 'no-store' }, timeoutMs)
    return response.ok
  } catch {
    return false
  }
}

/**
 * What our server last saw of the college portal, without contacting it:
 * { reachable, portalStatus }. `reachable` is false when our own server
 * doesn't answer (no usable internet). `portalStatus` is 'down' when
 * students' requests just found the portal unreachable, else 'up' or 'unknown'.
 */
export async function fetchPortalHealth(collegeId, timeoutMs = 4000) {
  const college = encodeURIComponent(normalizeCollegeId(collegeId || DEFAULT_COLLEGE_ID))
  let response
  try {
    response = await fetchWithTimeout(`${API_BASE_URL}/portal/health?college=${college}`, { cache: 'no-store' }, timeoutMs)
  } catch {
    return { reachable: false, portalStatus: 'unknown' }
  }
  // Our server answered but can't say (an older server without this check).
  if (response.status === 400 || response.status === 404) return { reachable: true, portalStatus: 'unknown' }
  // Our server itself is failing, like /health failing before.
  if (!response.ok) return { reachable: false, portalStatus: 'unknown' }
  try {
    const body = await response.json()
    const status = body?.data?.portal_status
    return { reachable: true, portalStatus: status === 'down' || status === 'up' ? status : 'unknown' }
  } catch {
    return { reachable: true, portalStatus: 'unknown' }
  }
}

export async function revokeSession(token) {
  const cleanedToken = (token || '').trim()
  if (!cleanedToken) return { revoked: false }
  const response = await fetchWithTimeout(`${API_BASE_URL}/session/logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: cleanedToken }),
  }, 5000)
  return parseApiResponse(response, 'session-logout')
}

export async function fetchAttendance({ token, semesterId, programId, forceRefresh = false }) {
  // Don't pre-validate token here - let the backend determine if session is expired.
  // If token is missing/invalid, the backend will return 401.

  const requestKey = `attendance:${token}:${programId || ''}:${semesterId || ''}:${forceRefresh ? 'fresh' : 'cache'}`
  return withInFlightRequest(requestKey, async () => {
    let response
    try {
      response = await fetch(`${API_BASE_URL}/attendance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          token, 
          semester_id: semesterId || null, 
          program_id: programId || null,
          force_refresh: Boolean(forceRefresh) 
        }),
      })
    } catch {
      throw new ApiError(
        buildFriendlyMessage('attendance', 'NETWORK_ERROR', ''),
        { code: 'NETWORK_ERROR', status: 0, endpoint: 'attendance' },
      )
    }

    const data = await parseApiResponse(response, 'attendance')
    const normalized = normalizeAttendancePayload(data)

    return {
      attendanceData: {
        subjects: normalized.subjects,
        history: normalized.history,
        feasibility: normalized.feasibility,
      },
      semesters: normalized.semesters,
      selectedSemester: normalized.selectedSemester,
      programs: normalized.programs,
      selectedProgram: normalized.selectedProgram,
    }
  })
}

function normalizeHistoryEntry(entry, fallbackDate) {
  const hasAttendanceValue = entry?.attended === true || entry?.attended === false
  const explicitStatus = String(entry?.status || '').trim()
  const status = explicitStatus || (entry?.attended === true ? 'Present' : entry?.attended === false ? 'Absent' : 'Not Available')

  return {
    date: entry?.date || fallbackDate,
    subject: entry?.subject_abbr || entry?.subject || entry?.code || 'Class',
    code: entry?.code || null,
    faculty: entry?.faculty || null,
    room: entry?.room || null,
    status,
    attended: hasAttendanceValue ? entry.attended : null,
    start: entry?.start || null,
    end: entry?.end || null,
    startTime: entry?.start_time || null,
    endTime: entry?.end_time || null,
  }
}

// With `date`, returns that day's { entries }. Without it, returns the whole semester as
// { historyByDate: { 'YYYY-MM-DD': entries } } (backend field history_by_date).
export async function fetchAttendanceHistory({ token, semesterId, programId, date }) {
  // Don't pre-validate token here - let the backend determine if session is expired.
  // If token is missing/invalid, the backend will return 401 and parseApiResponse
  // will throw an ApiError with SESSION_EXPIRED code.

  const requestKey = `attendance-history:${token}:${programId || ''}:${semesterId || ''}:${date || 'all'}`
  return withInFlightRequest(requestKey, async () => {
    const response = await fetch(`${API_BASE_URL}/attendance/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, semester_id: semesterId || null, program_id: programId || null, date: date || null }),
    })

    const data = await parseApiResponse(response, 'attendance-history')
    const selectedSemester = data?.selected_semester || semesterId || null

    if (!date) {
      const rawHistory = data?.history_by_date && typeof data.history_by_date === 'object' ? data.history_by_date : {}
      const historyByDate = {}
      Object.entries(rawHistory).forEach(([dateKey, dayEntries]) => {
        historyByDate[dateKey] = (Array.isArray(dayEntries) ? dayEntries : []).map((entry) => normalizeHistoryEntry(entry, dateKey))
      })
      return { selectedSemester, historyByDate }
    }

    const entries = Array.isArray(data?.entries) ? data.entries : []

    return {
      date: data?.date || date,
      selectedSemester,
      entries: entries.map((entry) => normalizeHistoryEntry(entry)),
    }
  })
}

export async function fetchConsolidatedMarks({ token, semesterId, programId, forceRefresh = false }) {
  // Don't pre-validate token here - let the backend determine if session is expired.
  // If token is missing/invalid, the backend will return 401.

  const requestKey = `marks:${token}:${programId || ''}:${semesterId || ''}:${forceRefresh ? 'fresh' : 'cache'}`
  return withInFlightRequest(requestKey, async () => {
    const response = await fetch(`${API_BASE_URL}/marks/consolidated`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        semester_id: semesterId || null,
        program_id: programId || null,
        force_refresh: Boolean(forceRefresh),
      }),
    })

    return parseApiResponse(response, 'marks')
  })
}

export async function fetchMidExaminations({ token, examId = null, forceRefresh = false }) {
  const requestKey = `mid-exams:${token}:${examId || 'latest'}:${forceRefresh ? 'fresh' : 'cache'}`
  return withInFlightRequest(requestKey, async () => {
    const response = await fetch(`${API_BASE_URL}/exams/mid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        exam_id: examId || null,
        force_refresh: Boolean(forceRefresh),
      }),
    })
    return parseApiResponse(response, 'mid-exams')
  })
}

export async function fetchGradeList({ token, forceRefresh = false }) {
  const requestKey = `grade-list:${token}:${forceRefresh ? 'fresh' : 'cache'}`
  return withInFlightRequest(requestKey, async () => {
    const response = await fetch(`${API_BASE_URL}/grades/list`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, force_refresh: Boolean(forceRefresh) }),
    })
    return parseApiResponse(response, 'grade-list')
  })
}

export async function fetchFacultyContacts({ token, semesterId, programId, forceRefresh = false }) {
  // Don't pre-validate token here - let the backend determine if session is expired.
  // If token is missing/invalid, the backend will return 401.

  const requestKey = `faculty-contacts:${token}:${programId || ''}:${semesterId || ''}:${forceRefresh ? 'fresh' : 'cache'}`
  return withInFlightRequest(requestKey, async () => {
    const response = await fetch(`${API_BASE_URL}/faculty/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        semester_id: semesterId || null,
        program_id: programId || null,
        force_refresh: Boolean(forceRefresh),
      }),
    })

    const data = await parseApiResponse(response, 'faculty-contacts')
    const contacts = Array.isArray(data?.faculty_contacts) ? data.faculty_contacts : []

    return {
      contacts,
      selectedSemester: data?.selected_semester || semesterId || null,
      semesters: Array.isArray(data?.semesters) ? data.semesters : [],
    }
  })
}

export async function trackFeatureUsageEvent({
  token,
  featureName,
  actionType,
  subjectCode = null,
  subjectName = null,
  attendanceDate = null,
}) {
  // Don't pre-validate token here - let the backend determine if session is expired.
  // If token is missing/invalid, the backend will return 401.

  const payload = {
    token,
    feature_name: String(featureName || '').trim(),
    action_type: String(actionType || '').trim(),
    subject_code: subjectCode ? String(subjectCode).trim() : null,
    subject_name: subjectName ? String(subjectName).trim() : null,
    attendance_date: attendanceDate ? String(attendanceDate).trim() : null,
  }

  const response = await fetch(`${API_BASE_URL}/feature-usage/track`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true,
  })

  return parseApiResponse(response, 'feature-usage-track')
}

export async function fetchMailsSentCount(token) {
  if (!token) {
    return 0
  }

  try {
    const response = await fetch(`${API_BASE_URL}/feature-usage/mails-sent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })

    const data = await parseApiResponse(response, 'feature-usage-mails-sent')
    return Number(data?.mails_sent) || 0
  } catch {
    return 0
  }
}

// Returns the streak in days, or null when the request fails (so a failure is never shown or cached as 0).
export async function fetchAttendanceStreak({ token, semesterId, programId }) {
  if (!token) return 0

  try {
    const response = await fetch(`${API_BASE_URL}/attendance/streak`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, semester_id: semesterId || null, program_id: programId || null }),
    })

    const data = await parseApiResponse(response, 'attendance-streak')
    const streak = Number(data?.streak)
    return Number.isFinite(streak) ? streak : null
  } catch {
    return null
  }
}

export async function submitRating(token, rating) {
  if (!token) return null
  try {
    const response = await fetch(`${API_BASE_URL}/rating/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, rating }),
    })
    return parseApiResponse(response, 'rating')
  } catch {
    return null
  }
}

export async function fetchUserRating(token) {
  if (!token) return null
  try {
    const response = await fetch(`${API_BASE_URL}/rating/get`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
    const data = await parseApiResponse(response, 'rating')
    return data?.rating || null
  } catch {
    return null
  }
}

export async function submitFeedback(message, userName = null, token = null) {
  const cleanedMessage = (message || '').trim()
  const cleanedUserName = String(userName || '').trim()

  if (!cleanedMessage) {
    throw new Error('Feedback cannot be empty.')
  }

  const response = await fetch(`${API_BASE_URL}/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // The token lets the server file the feedback under the student's college.
    body: JSON.stringify({ message: cleanedMessage, user_name: cleanedUserName || null, token: token || null }),
  })

  const data = await parseApiResponse(response, 'feedback')
  return {
    status: 'success',
    feedbackId: data?.feedback_id || null,
    timestamp: data?.timestamp || null,
  }
}

function buildSessionFromAuthPayload(data, fallbackRollNumber = '') {
  const normalized = normalizeAttendancePayload(data)
  const rollNumber = (data?.roll_number || fallbackRollNumber || '').trim().toUpperCase()
  const firebaseDisplayName = (data?.display_name || '').trim()
  const studentName = (data?.student_name || '').trim()
  const email = (data?.email || '').trim()
  const collegeId = normalizeCollegeId(data?.college_id || DEFAULT_COLLEGE_ID)

  return {
    id: rollNumber,
    name: firebaseDisplayName || studentName || rollNumber,
    portalName: studentName || rollNumber,
    email: email || null,
    rollNumber,
    authProvider: 'firebase',
    collegeId,
    capabilities: resolveCollegeCapabilities(collegeId, data?.capabilities),
    token: data?.token || null,
    expiresAt: data?.session_expires_at || null,
    semesters: normalized.semesters,
    selectedSemester: normalized.selectedSemester,
    attendanceData: {
      subjects: normalized.subjects,
      history: normalized.history,
      feasibility: normalized.feasibility,
    },
  }
}

export async function loginWithFirebase(idToken) {
  const token = (idToken || '').trim()
  if (!token) {
    throw new Error('Missing Firebase ID token.')
  }

  let data
  try {
    const response = await fetch(`${API_BASE_URL}/auth/firebase/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id_token: token }),
    })
    data = await parseApiResponse(response, 'firebase-login')
  } catch (error) {
    const shouldRetry =
      error instanceof TypeError ||
      (error instanceof ApiError && (error.status >= 500 || (error.status === 401 && error.code === 'FIREBASE_AUTH_FAILED')))

    if (!shouldRetry) {
      throw error
    }

    await delay(300)

    const retryResponse = await fetch(`${API_BASE_URL}/auth/firebase/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id_token: token }),
    })
    data = await parseApiResponse(retryResponse, 'firebase-login')
  }

  const linked = Boolean(data?.linked || data?.linked_credentials || data?.credentials_linked)
  const hasSessionPayload = Boolean(data?.token)

  return {
    linked,
    session: hasSessionPayload ? buildSessionFromAuthPayload(data) : null,
    data,
  }
}

export async function linkFirebaseCredentials({ idToken, rollNumber, password }) {
  const token = (idToken || '').trim()
  const roll = (rollNumber || '').trim().toUpperCase()
  const pass = (password || '').trim()

  if (!token) {
    throw new Error('Missing Firebase ID token.')
  }
  if (!roll || !pass) {
    throw new Error('Roll number and password are required.')
  }

  const response = await fetch(`${API_BASE_URL}/auth/firebase/link-credentials`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id_token: token, roll_number: roll, password: pass }),
  })

  const data = await parseApiResponse(response, 'firebase-link')
  const linked = Boolean(data?.linked || data?.linked_credentials || data?.credentials_linked || data?.token)

  return {
    linked,
    session: linked ? buildSessionFromAuthPayload(data, roll) : null,
    data,
  }
}
