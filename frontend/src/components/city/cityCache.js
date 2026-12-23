// City Clash state saved on the device, so screens paint before the network
// answers. Shared by the game and the arcade intro (which only reads it:
// fetching /city/state marks "you lost a spot" alerts as seen).
const CACHE_PREFIX = 'attend75.city.v1'

export function cacheKey(collegeId, rollNumber) {
  return `${CACHE_PREFIX}:${collegeId}:${String(rollNumber || '').toUpperCase()}`
}

export function readCache(key) {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function writeCache(key, data) {
  try {
    window.localStorage.setItem(key, JSON.stringify({ ...data, lost: [] }))
  } catch { /* storage full or disabled */ }
}
