/**
 * Friend Circle API client.
 *
 * Search covers everyone at the student's college. Its results name people by
 * an opaque `id`, never a roll number; send that id back as `personId`. The
 * friends and requests lists still use `rollNumber`.
 */
const configuredApiBaseUrl = String(import.meta.env.VITE_API_BASE_URL || '').trim()

function resolveApiBaseUrl() {
  if (import.meta.env.DEV) return 'http://127.0.0.1:8000'
  if (configuredApiBaseUrl) return configuredApiBaseUrl
  if (typeof window !== 'undefined' && window.location.hostname !== 'localhost') return 'https://api.attend75.xyz'
  return 'http://127.0.0.1:8000'
}

const API_BASE_URL = resolveApiBaseUrl()

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, options)
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.status === 'error') {
    const err = new Error(data.message || 'Request failed')
    err.status = response.status
    throw err
  }
  return data.data
}

const post = (path, body) =>
  request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

const get = (path, params) => request(`${path}?${new URLSearchParams(params)}`)

export const getCircleStatus = ({ token }) => get('/circle/status', { token })
// The student saw the "Friend Circle unlocked" notice (or the page unlock itself).
export const markCircleAccessSeen = ({ token }) => post('/circle/access-seen', { token })
export const requestCircleAccess = ({ token, payerName, utrReference }) =>
  post('/circle/request-access', { token, payer_name: payerName, utr_reference: utrReference || null })
// [{ id, name, relation: 'none' | 'requested' | 'incoming' | 'friends',
//    group: 'section' (your exact section) | 'batch' (same program and year, other section) | null }]
export const discoverPeople = ({ token, q = '' }) => get('/circle/discover', { token, q }).then((d) => d.people)
export const getCircle = ({ token }) => get('/circle/friends', { token })
export const getCircleRequests = ({ token }) => get('/circle/requests', { token }).then((d) => d.requests)
// Pass `personId` for someone found in search, or `rollNumber` from the friends and requests lists.
export const sendFriendRequest = ({ token, personId, rollNumber }) =>
  post('/circle/friend-request', { token, person_id: personId, roll_number: rollNumber })
export const respondToRequest = ({ token, rollNumber, personId, accept }) =>
  post('/circle/respond', { token, roll_number: rollNumber, person_id: personId, accept })
export const removeFriend = ({ token, rollNumber }) => post('/circle/remove', { token, roll_number: rollNumber })
