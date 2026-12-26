/**
 * Dashboard posts (club events and messages on the dashboard slot).
 * A student's post waits for the admin; the approved one shows to everyone in
 * the college. Session tokens travel in JSON bodies, never in URLs.
 */
const configuredApiBaseUrl = String(import.meta.env.VITE_API_BASE_URL || '').trim()
function resolveApiBaseUrl() {
  if (import.meta.env.DEV) return 'http://127.0.0.1:8000'
  if (configuredApiBaseUrl) return configuredApiBaseUrl
  if (typeof window !== 'undefined' && window.location.hostname !== 'localhost') return 'https://api.attend75.xyz'
  return 'http://127.0.0.1:8000'
}
const API_BASE_URL = resolveApiBaseUrl()

export class DashboardPostError extends Error {
  constructor(message, { code = 'UNKNOWN_ERROR', status = 0 } = {}) {
    super(message)
    this.name = 'DashboardPostError'
    this.code = code
    this.status = status
  }
}

async function post(path, body) {
  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new DashboardPostError("Can't reach Attend75 right now. Check your connection and try again.", { code: 'NETWORK_ERROR' })
  }
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload.status === 'error') {
    throw new DashboardPostError(payload.message || 'Something went wrong. Please try again.', {
      code: payload.error_code || `HTTP_${response.status}`,
      status: response.status,
    })
  }
  return payload.data ?? {}
}

export function normalizeEvent(item) {
  if (!item || !item.title) return null
  return {
    id: item.id,
    kind: 'event',
    club: item.club || '',
    title: item.title,
    date: item.date || null,
    startTime: item.start_time || null,
    endTime: item.end_time || null,
    place: item.place || null,
    details: item.details || null,
    showUntil: item.show_until || null,
  }
}

export function normalizeMessage(item) {
  if (!item || !item.text) return null
  return {
    id: item.id,
    kind: 'message',
    text: item.text,
    anonymous: Boolean(item.anonymous),
    name: item.anonymous ? null : item.name || null,
    postedAt: item.posted_at || null,
  }
}

/** The approved club event and message for the student's college. */
export async function fetchLivePosts({ token = null, collegeId = null } = {}) {
  const data = await post('/dashboard-posts/live', { token: token || null, college_id: collegeId || null })
  return { event: normalizeEvent(data.event), message: normalizeMessage(data.message) }
}

/**
 * Send a club event or a message. It waits for the Attend75 team.
 * event: { club, title, date: 'YYYY-MM-DD', startTime: 'HH:MM', endTime, place, details, showUntil: ISO }
 * message: { text, anonymous }
 */
export async function sendDashboardPost(token, kind, fields) {
  const body = kind === 'event'
    ? {
      token,
      kind,
      club: fields.club,
      title: fields.title,
      date: fields.date,
      start_time: fields.startTime,
      end_time: fields.endTime || null,
      place: fields.place || null,
      details: fields.details || null,
      show_until: fields.showUntil,
    }
    : { token, kind, text: fields.text, anonymous: Boolean(fields.anonymous) }
  return post('/dashboard-posts', body)
}
