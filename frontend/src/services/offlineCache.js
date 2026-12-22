/**
 * Offline copies of page data (timetable, notices, attendance history).
 *
 * Each page saves the last data it loaded while online, so the app can show
 * it when there is no internet. A copy is tied to the student, college,
 * semester and program it was loaded for, and is only returned for that
 * same session. All copies are removed on logout (clearAllCachedData).
 */

const KEY_PREFIX = 'attend75.offline.'

function ownerOf({ rollNumber, collegeId, selectedSemester, selectedProgram } = {}) {
  return {
    rollNumber: String(rollNumber || '').trim().toUpperCase(),
    collegeId: String(collegeId || '').trim().toLowerCase(),
    selectedSemester: selectedSemester ? String(selectedSemester) : null,
    selectedProgram: selectedProgram ? String(selectedProgram) : null,
  }
}

function sameOwner(a, b) {
  return Boolean(a.rollNumber)
    && a.rollNumber === b.rollNumber
    && a.collegeId === b.collegeId
    && a.selectedSemester === b.selectedSemester
    && a.selectedProgram === b.selectedProgram
}

/** Save `data` as the offline copy of `kind` for the session `owner`. */
export function saveOfflineCopy(kind, owner, data) {
  const stored = ownerOf(owner)
  if (!stored.rollNumber) return
  try {
    window.localStorage.setItem(
      `${KEY_PREFIX}${kind}`,
      JSON.stringify({ owner: stored, data, savedAt: Date.now() }),
    )
  } catch {
    // Storage full or blocked: the page just won't have an offline copy.
  }
}

/** The offline copy of `kind` saved for this same session: { data, savedAt } or null. */
export function loadOfflineCopy(kind, owner) {
  try {
    const raw = window.localStorage.getItem(`${KEY_PREFIX}${kind}`)
    if (!raw) return null
    const payload = JSON.parse(raw)
    if (!payload?.owner || !sameOwner(payload.owner, ownerOf(owner))) return null
    return { data: payload.data, savedAt: payload.savedAt || null }
  } catch {
    return null
  }
}

export function removeOfflineCopy(kind) {
  try {
    window.localStorage.removeItem(`${KEY_PREFIX}${kind}`)
  } catch {
    // Ignore
  }
}

/** Remove every offline copy (logout). */
export function clearOfflineCopies() {
  try {
    const keys = []
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index)
      if (key && key.startsWith(KEY_PREFIX)) keys.push(key)
    }
    keys.forEach((key) => window.localStorage.removeItem(key))
  } catch {
    // Ignore
  }
}

/** True when a request failed for lack of a connection, not because the server answered with an error. */
export function isOfflineError(error) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (!error) return false
  // fetch() rejects with a TypeError when the network is unreachable.
  return error.name === 'TypeError' || error.name === 'TimeoutError'
}
