const configuredApiBaseUrl = String(import.meta.env.VITE_API_BASE_URL || '').trim()

function resolveApiBaseUrl() {
  if (import.meta.env.DEV) return 'http://127.0.0.1:8000'
  if (configuredApiBaseUrl) return configuredApiBaseUrl
  if (typeof window !== 'undefined' && window.location.hostname !== 'localhost')
    return 'https://api.attend75.xyz'
  return 'http://127.0.0.1:8000'
}

const API_BASE_URL = resolveApiBaseUrl()

class AdminApiError extends Error {
  constructor(message, status = 0) {
    super(message)
    this.name = 'AdminApiError'
    this.status = status
  }
}

function buildAdminErrorMessage(status, payload) {
  const apiMessage = payload?.message
  if (status === 401 || status === 403) return apiMessage || 'You are not authorized for admin access.'
  if (status === 404) return 'Admin API is not available on the current backend deployment.'
  if (status === 503) return apiMessage || 'Admin authentication is not configured on the backend.'
  if (status >= 500) return 'Admin service is temporarily unavailable. Please try again.'
  return apiMessage || 'Admin request failed.'
}

const ADMIN_STORAGE_KEY = 'attend75.adminSession'

function parseAdminSession() {
  try {
    const raw = window.localStorage.getItem(ADMIN_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.sessionToken || !parsed?.username) return null
    return parsed
  } catch { return null }
}

function saveAdminSession(session) {
  window.localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(session))
}

function clearAdminSession() {
  window.localStorage.removeItem(ADMIN_STORAGE_KEY)
}

async function parseResponse(response) {
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.status === 'error') {
    const message = buildAdminErrorMessage(response.status, payload)
    throw new AdminApiError(message, response.status)
  }
  return payload?.data || {}
}

async function requestAdminJson(url, options) {
  try {
    const response = await fetch(url, options)
    return parseResponse(response)
  } catch (error) {
    if (error instanceof AdminApiError) throw error
    throw new AdminApiError(`Unable to reach admin backend at ${url}. Check API base URL and backend status.`)
  }
}

function authHeaders(sessionToken) {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` }
}

export async function loginAdminWithPassword(username, password) {
  const u = String(username || '').trim()
  const p = String(password || '').trim()
  if (!u || !p) throw new AdminApiError('Enter both username and password.')
  const data = await requestAdminJson(`${API_BASE_URL}/admin/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: u, password: p }),
  })
  const session = { sessionToken: data?.session_token, username: data?.username || u, signedInAt: Date.now(), sessionTtlSeconds: data?.session_ttl_seconds || null }
  if (!session.sessionToken) throw new AdminApiError('Admin login succeeded but no session token was returned.')
  saveAdminSession(session)
  return session
}

const collegeQuery = (collegeId) => `college_id=${encodeURIComponent(collegeId || 'icfai')}`

export async function fetchAdminOverview(sessionToken, collegeId = 'icfai') {
  return requestAdminJson(`${API_BASE_URL}/admin/overview?${collegeQuery(collegeId)}`, { method: 'GET', headers: authHeaders(sessionToken) })
}

export async function fetchAdminFeedbackLog(sessionToken, options = {}) {
  const params = new URLSearchParams()
  params.set('limit', String(options.limit ?? 50))
  if (options.query) params.set('query', String(options.query))
  if (options.startDate) params.set('start_date', String(options.startDate))
  if (options.endDate) params.set('end_date', String(options.endDate))
  if (options.status) params.set('status', String(options.status))
  if (options.sort) params.set('sort', String(options.sort))
  params.set('college_id', options.collegeId || 'icfai')
  const data = await requestAdminJson(`${API_BASE_URL}/admin/feedback?${params.toString()}`, { method: 'GET', headers: authHeaders(sessionToken) })
  const items = Array.isArray(data?.items) ? data.items : []
  // totalCount/unreadCount are real SQL counts over the whole table, not
  // items.length — items is capped at `limit` (default 50), so counting
  // the array alone undercounts once there are more entries than that.
  return {
    items,
    totalCount: typeof data?.totalCount === 'number' ? data.totalCount : items.length,
    unreadCount: typeof data?.unreadCount === 'number' ? data.unreadCount : items.filter((i) => i.status === 'new').length,
  }
}

export async function updateAdminFeedbackStatus(sessionToken, feedbackId, status) {
  const id = String(feedbackId || '').trim()
  const s = String(status || '').trim().toLowerCase()
  if (!id) throw new AdminApiError('Feedback id is required.')
  if (!['new', 'reviewed', 'resolved'].includes(s)) throw new AdminApiError('Invalid feedback status.')
  const data = await requestAdminJson(`${API_BASE_URL}/admin/feedback/${encodeURIComponent(id)}/status`, {
    method: 'PATCH', headers: authHeaders(sessionToken), body: JSON.stringify({ status: s }),
  })
  return data?.item || null
}

export async function logoutAdminSession(sessionToken) {
  if (!sessionToken) return
  try {
    await requestAdminJson(`${API_BASE_URL}/admin/auth/logout`, { method: 'POST', headers: authHeaders(sessionToken) })
  } catch { /* keep local logout */ }
}

export async function fetchAdminAnalytics(sessionToken, collegeId = 'icfai') {
  return requestAdminJson(`${API_BASE_URL}/admin/analytics?${collegeQuery(collegeId)}`, { method: 'GET', headers: authHeaders(sessionToken) })
}

export async function fetchPushNotificationHealth(sessionToken) {
  return requestAdminJson(`${API_BASE_URL}/admin/notifications/health`, { method: 'GET', headers: authHeaders(sessionToken) })
}

export async function deleteAdminUser(sessionToken, userId) {
  return requestAdminJson(`${API_BASE_URL}/admin/users/${userId}`, { method: 'DELETE', headers: authHeaders(sessionToken) })
}

// ── Storage Cap ───────────────────────────────────────────────────────────────

export async function fetchStorageCaps(sessionToken) {
  return requestAdminJson(`${API_BASE_URL}/admin/storage/caps`, { method: 'GET', headers: authHeaders(sessionToken) })
}

// ── StudyMe Analytics ─────────────────────────────────────────────────────────

export async function fetchStudyMeAdminAnalytics(sessionToken) {
  return requestAdminJson(`${API_BASE_URL}/admin/studyme/analytics`, { method: 'GET', headers: authHeaders(sessionToken) })
}

export async function resetStorageCapBlock(sessionToken, guard = 'all') {
  return requestAdminJson(`${API_BASE_URL}/admin/storage/reset-cap-block`, {
    method: 'POST', headers: authHeaders(sessionToken), body: JSON.stringify({ guard }),
  })
}

export async function resetClassAMonthly(sessionToken) {
  return requestAdminJson(`${API_BASE_URL}/admin/storage/reset-class-a-monthly`, {
    method: 'POST', headers: authHeaders(sessionToken),
  })
}

export async function syncStorageCount(sessionToken) {
  return requestAdminJson(`${API_BASE_URL}/admin/storage/sync-count`, {
    method: 'POST', headers: authHeaders(sessionToken),
  })
}

export async function triggerStorageHealthCheck(sessionToken) {
  return requestAdminJson(`${API_BASE_URL}/admin/storage/trigger-health-check`, {
    method: 'POST', headers: authHeaders(sessionToken),
  })
}

export { ADMIN_STORAGE_KEY, AdminApiError, parseAdminSession, saveAdminSession, clearAdminSession }

// ── Support Contributions ─────────────────────────────────────────────────────
export async function getAdminContributions(limit = 100, offset = 0) {
  const session = parseAdminSession()
  return requestAdminJson(
    `${API_BASE_URL}/admin/support/contributions?limit=${limit}&offset=${offset}`,
    { headers: authHeaders(session?.sessionToken) }
  )
}

export async function updateContributionStatus(id, payload) {
  const session = parseAdminSession()
  return requestAdminJson(`${API_BASE_URL}/admin/support/contributions/${id}`, {
    method: 'PATCH',
    headers: authHeaders(session?.sessionToken),
    body: JSON.stringify(payload),
  })
}

export async function fetchPremiumAnalytics(sessionToken) {
  return requestAdminJson(`${API_BASE_URL}/admin/premium/analytics`, {
    method: 'GET',
    headers: authHeaders(sessionToken),
  })
}

export async function queueAdminBroadcast(sessionToken, {
  title,
  body,
  audience,
  program,
  targetRoll,
  priority = 'standard',
  deepLink,
}) {
  return requestAdminJson(`${API_BASE_URL}/admin/broadcast`, {
    method: 'POST',
    headers: authHeaders(sessionToken),
    body: JSON.stringify({
      title,
      body,
      audience,
      program: audience === 'program' ? program : undefined,
      target_roll: audience === 'individual' ? targetRoll : undefined,
      priority,
      deep_link: deepLink || undefined,
    }),
  })
}

// ── Friend Circle access ──────────────────────────────────────────────────
export async function getCircleRequests(status, q, collegeId = 'icfai') {
  const session = parseAdminSession()
  const params = new URLSearchParams()
  params.set('college_id', collegeId)
  if (status) params.set('status', status)
  if (q) params.set('q', q)
  const query = params.toString() ? `?${params}` : ''
  return requestAdminJson(`${API_BASE_URL}/admin/circle/requests${query}`, {
    headers: authHeaders(session?.sessionToken),
  })
}

export async function getCircleSummary(collegeId = 'icfai') {
  const session = parseAdminSession()
  return requestAdminJson(`${API_BASE_URL}/admin/circle/summary?college_id=${encodeURIComponent(collegeId)}`, {
    headers: authHeaders(session?.sessionToken),
  })
}

export async function grantCircleAccess(rollNumber, payerName, collegeId = 'icfai') {
  const session = parseAdminSession()
  return requestAdminJson(`${API_BASE_URL}/admin/circle/grant`, {
    method: 'POST',
    headers: authHeaders(session?.sessionToken),
    body: JSON.stringify({ roll_number: rollNumber, payer_name: payerName || null, college_id: collegeId }),
  })
}

export async function decideCircleRequest(rollNumber, status, collegeId = 'icfai') {
  const session = parseAdminSession()
  return requestAdminJson(`${API_BASE_URL}/admin/circle/requests/${encodeURIComponent(rollNumber)}?college_id=${encodeURIComponent(collegeId)}`, {
    method: 'PATCH',
    headers: authHeaders(session?.sessionToken),
    body: JSON.stringify({ status }),
  })
}

export async function replyToAdminFeedback(sessionToken, feedbackId, message) {
  const id = String(feedbackId || '').trim()
  if (!id) throw new AdminApiError('Feedback id is required.')
  return requestAdminJson(`${API_BASE_URL}/admin/feedback/${encodeURIComponent(id)}/reply`, {
    method: 'POST',
    headers: authHeaders(sessionToken),
    body: JSON.stringify({ message }),
  })
}

// ── Dashboard posts (club events and messages on the dashboard slot) ──────
/** { pending, live, past, counts } for one college. Nothing shows to students until approved. */
export async function fetchAdminDashboardPosts(sessionToken, collegeId = 'icfai') {
  return requestAdminJson(`${API_BASE_URL}/admin/dashboard-posts?${collegeQuery(collegeId)}`, {
    method: 'GET',
    headers: authHeaders(sessionToken),
  })
}

/** action: "approve" (show it, replacing the one shown now), "reject" or "remove". */
export async function decideAdminDashboardPost(sessionToken, postId, action, collegeId = 'icfai') {
  if (!['approve', 'reject', 'remove'].includes(action)) throw new AdminApiError('Unknown action.')
  return requestAdminJson(`${API_BASE_URL}/admin/dashboard-posts/${encodeURIComponent(postId)}/${action}?${collegeQuery(collegeId)}`, {
    method: 'POST',
    headers: authHeaders(sessionToken),
  })
}
