// The Jewel Box API: the public shop read and the admin editor calls.
import { AdminApiError, parseAdminSession } from './adminApi'

const configuredApiBaseUrl = String(import.meta.env.VITE_API_BASE_URL || '').trim()

function resolveApiBaseUrl() {
  if (import.meta.env.DEV) return 'http://127.0.0.1:8000'
  if (configuredApiBaseUrl) return configuredApiBaseUrl
  return 'https://api.attend75.xyz'
}

export const API_BASE_URL = resolveApiBaseUrl()

/** Photos uploaded from the admin page live on the API; shipped ones on the site. */
export function photoUrl(path) {
  if (!path) return path
  return String(path).startsWith('/uploads/') ? `${API_BASE_URL}${path}` : path
}

export async function fetchJewelBox({ signal } = {}) {
  const response = await fetch(`${API_BASE_URL}/jewel-box`, { signal })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.status !== 'success') throw new Error('Could not load The Jewel Box.')
  return payload.data
}

// ---------- admin ----------

async function adminRequest(path, { method = 'GET', json, body } = {}) {
  const token = parseAdminSession()?.sessionToken
  const headers = { Authorization: `Bearer ${token}` }
  if (json !== undefined) headers['Content-Type'] = 'application/json'
  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { method, headers, body: json !== undefined ? JSON.stringify(json) : body })
  } catch {
    throw new AdminApiError('Could not reach the server. Check your connection and try again.')
  }
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload?.status === 'error') {
    const message = payload?.detail || payload?.message
      || (response.status === 401 || response.status === 403 ? 'Your admin session has ended. Log in again.' : 'Something went wrong. Please try again.')
    throw new AdminApiError(typeof message === 'string' ? message : 'Something went wrong. Please try again.', response.status)
  }
  return payload?.data || {}
}

export const getAdminJewelBox = () => adminRequest('/admin/jewel-box')
export const saveJewelBoxContact = (contact) => adminRequest('/admin/jewel-box/contact', { method: 'PUT', json: contact })
export const createJewelBoxPiece = (piece) => adminRequest('/admin/jewel-box/pieces', { method: 'POST', json: piece })
export const updateJewelBoxPiece = (id, piece) => adminRequest(`/admin/jewel-box/pieces/${encodeURIComponent(id)}`, { method: 'PUT', json: piece })
export const setJewelBoxStock = (id, stock) => adminRequest(`/admin/jewel-box/pieces/${encodeURIComponent(id)}/stock`, { method: 'PATCH', json: { stock } })
export const deleteJewelBoxPiece = (id) => adminRequest(`/admin/jewel-box/pieces/${encodeURIComponent(id)}`, { method: 'DELETE' })

export function uploadJewelBoxPhoto(blob, filename = 'photo.jpg') {
  const form = new FormData()
  form.append('file', blob, filename)
  return adminRequest('/admin/jewel-box/photos', { method: 'POST', body: form })
}
