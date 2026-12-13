import { CMR_COLLEGE } from './cmr'
import { ICFAI_COLLEGE } from './icfai'

export const DEFAULT_COLLEGE_ID = ICFAI_COLLEGE.id

const COLLEGES = Object.freeze({
  [ICFAI_COLLEGE.id]: ICFAI_COLLEGE,
  [CMR_COLLEGE.id]: CMR_COLLEGE,
})

export function normalizeCollegeId(value) {
  const collegeId = String(value || DEFAULT_COLLEGE_ID).trim().toLowerCase() || DEFAULT_COLLEGE_ID
  if (!COLLEGES[collegeId]) throw new Error(`Unknown college: ${collegeId}`)
  return collegeId
}

export function getCollegeConfig(value) {
  return COLLEGES[normalizeCollegeId(value)]
}

const CAPABILITY_FIELDS = Object.freeze({
  attendance: 'attendance',
  semesters: 'semesters',
  marks: 'marks',
  attendanceHistory: 'attendance_history',
  streak: 'streak',
  facultyContacts: 'faculty_contacts',
  grades: 'grades',
  calendar: 'calendar',
  notices: 'notices',
  studyTools: 'study_tools',
  friendCircle: 'friend_circle',
  arcade: 'arcade',
  pushNotifications: 'push_notifications',
  googleLinking: 'google_linking',
})

export function resolveCollegeCapabilities(collegeId, backendCapabilities) {
  const defaults = getCollegeConfig(collegeId).capabilities
  const supplied = backendCapabilities && typeof backendCapabilities === 'object' ? backendCapabilities : {}
  return Object.freeze(
    Object.fromEntries(
      Object.entries(CAPABILITY_FIELDS).map(([frontendKey, backendKey]) => {
        const candidate = typeof supplied[frontendKey] === 'boolean'
          ? supplied[frontendKey]
          : supplied[backendKey]
        return [frontendKey, typeof candidate === 'boolean' ? candidate : defaults[frontendKey]]
      }),
    ),
  )
}

export function collegeSupports(capabilities, feature) {
  return capabilities?.[feature] !== false
}

export function getLoginEnabledColleges() {
  return Object.values(COLLEGES).filter((college) => college.loginEnabled)
}

export function getAllColleges() {
  return Object.values(COLLEGES)
}
