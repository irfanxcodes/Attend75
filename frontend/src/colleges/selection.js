import { DEFAULT_COLLEGE_ID, getLoginEnabledColleges, normalizeCollegeId } from './registry'

export const SELECTED_COLLEGE_KEY = 'attend75.selectedCollege'
const LEGACY_LOGIN_ID_KEY = 'attend75.rememberedLoginId'
const LEGACY_PROFILE_KEY = 'attend75.rememberedProfile'

const LEGACY_ICFAI_STATE_KEYS = Object.freeze([
  'attend75.persistedSession',
  LEGACY_LOGIN_ID_KEY,
  LEGACY_PROFILE_KEY,
  'attend75.cachedAttendance',
  'attend75.selectedSemester',
  'attend75.walkthrough.completed',
])

function browserStorage() {
  return typeof window !== 'undefined' ? window.localStorage : null
}

function enabledIds(enabledColleges) {
  return new Set((enabledColleges || getLoginEnabledColleges()).map((college) => college.id))
}

export function hasLegacyIcfaiState(storage = browserStorage()) {
  if (!storage) return false
  try {
    return LEGACY_ICFAI_STATE_KEYS.some((key) => Boolean(storage.getItem(key)))
  } catch {
    return false
  }
}

export function resolveInitialCollegeSelection({
  storage = browserStorage(),
  enabledColleges = getLoginEnabledColleges(),
} = {}) {
  const availableIds = enabledIds(enabledColleges)
  if (availableIds.size < 2) {
    return { collegeId: DEFAULT_COLLEGE_ID, needsSelection: false, canChangeCollege: false }
  }

  try {
    const stored = storage?.getItem(SELECTED_COLLEGE_KEY)
    if (stored) {
      const collegeId = normalizeCollegeId(stored)
      if (availableIds.has(collegeId)) {
        return { collegeId, needsSelection: false, canChangeCollege: true }
      }
    }
  } catch {
    // Fall through to legacy detection.
  }

  if (hasLegacyIcfaiState(storage)) {
    // Existing users stay on ICFAI automatically, but can opt into the new
    // college chooser without being forced through it.
    return { collegeId: DEFAULT_COLLEGE_ID, needsSelection: false, canChangeCollege: true }
  }

  return { collegeId: null, needsSelection: true, canChangeCollege: true }
}

export function persistCollegeSelection(
  value,
  { storage = browserStorage(), enabledColleges = getLoginEnabledColleges() } = {},
) {
  const collegeId = normalizeCollegeId(value)
  if (!enabledIds(enabledColleges).has(collegeId)) {
    throw new Error(`College is not enabled: ${collegeId}`)
  }
  try {
    storage?.setItem(SELECTED_COLLEGE_KEY, collegeId)
  } catch {
    // The in-memory selection still works when storage is unavailable.
  }
  return collegeId
}

export function clearPersistedCollegeSelection(storage = browserStorage()) {
  try {
    storage?.removeItem(SELECTED_COLLEGE_KEY)
  } catch {
    // Ignore unavailable storage.
  }
}

export function rememberedLoginIdKey(collegeId) {
  return normalizeCollegeId(collegeId) === DEFAULT_COLLEGE_ID
    ? LEGACY_LOGIN_ID_KEY
    : `${LEGACY_LOGIN_ID_KEY}:${normalizeCollegeId(collegeId)}`
}

export function rememberedProfileKey(collegeId) {
  return normalizeCollegeId(collegeId) === DEFAULT_COLLEGE_ID
    ? LEGACY_PROFILE_KEY
    : `${LEGACY_PROFILE_KEY}:${normalizeCollegeId(collegeId)}`
}
