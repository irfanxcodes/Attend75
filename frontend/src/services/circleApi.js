/**
 * Friend Circle API client.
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
export const discoverClassmates = ({ token, q = '' }) => get('/circle/discover', { token, q }).then((d) => d.people)
export const getCircle = ({ token }) => get('/circle/friends', { token })
export const getCircleRequests = ({ token }) => get('/circle/requests', { token }).then((d) => d.requests)
export const sendFriendRequest = ({ token, rollNumber }) => post('/circle/friend-request', { token, roll_number: rollNumber })
export const respondToRequest = ({ token, rollNumber, accept }) => post('/circle/respond', { token, roll_number: rollNumber, accept })
export const removeFriend = ({ token, rollNumber }) => post('/circle/remove', { token, roll_number: rollNumber })
