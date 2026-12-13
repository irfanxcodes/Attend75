import { DEFAULT_COLLEGE_ID } from '../colleges/registry'
import { rememberedProfileKey } from '../colleges/selection'

// What the login screen shows a returning student who chose "Remember login ID":
// their name and the overall attendance from their last sign-in.
// Stored only on this device, and only while "Remember login ID" is on.

export function loadRememberedProfile(loginId, collegeId = DEFAULT_COLLEGE_ID) {
  try {
    const raw = window.localStorage.getItem(rememberedProfileKey(collegeId))
    if (!raw) return null
    const profile = JSON.parse(raw)
    const savedId = String(profile?.rollNumber || '').trim().toUpperCase()
    if (!savedId || savedId !== String(loginId || '').trim().toUpperCase()) return null
    return {
      rollNumber: savedId,
      name: typeof profile.name === 'string' ? profile.name : '',
      overallPercentage: Number.isFinite(profile.overallPercentage) ? profile.overallPercentage : null,
      syncedAt: Number.isFinite(profile.syncedAt) ? profile.syncedAt : null,
    }
  } catch {
    return null
  }
}

export function saveRememberedProfile({ rollNumber, name, overallPercentage, collegeId = DEFAULT_COLLEGE_ID }) {
  try {
    window.localStorage.setItem(
      rememberedProfileKey(collegeId),
      JSON.stringify({
        rollNumber: String(rollNumber || '').trim().toUpperCase(),
        name: String(name || '').trim(),
        overallPercentage: Number.isFinite(overallPercentage) ? Math.round(overallPercentage * 10) / 10 : null,
        syncedAt: Date.now(),
      }),
    )
  } catch {
    // Storage unavailable: the login screen falls back to the plain form.
  }
}

export function clearRememberedProfile(collegeId = DEFAULT_COLLEGE_ID) {
  try {
    window.localStorage.removeItem(rememberedProfileKey(collegeId))
  } catch {
    // Ignore unavailable storage
  }
}

/** First name in title case, or '' when the portal name is missing or is just the roll number. */
export function getFirstName(name, rollNumber) {
  const cleaned = String(name || '').trim()
  if (!cleaned || cleaned.toUpperCase() === String(rollNumber || '').trim().toUpperCase()) return ''
  const first = cleaned.split(/\s+/)[0]
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase()
}

export function getInitials(name, rollNumber) {
  const first = getFirstName(name, rollNumber)
  if (first) {
    const parts = String(name).trim().split(/\s+/)
    const second = parts.length > 1 ? parts[parts.length - 1].charAt(0) : ''
    return (first.charAt(0) + second).toUpperCase()
  }
  return String(rollNumber || '').slice(0, 2).toUpperCase()
}

export function formatSyncedAt(timestamp, now = Date.now()) {
  if (!Number.isFinite(timestamp)) return ''
  const minutes = Math.round((now - timestamp) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  if (days < 7) return days === 1 ? 'yesterday' : `${days} days ago`
  return new Date(timestamp).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}
