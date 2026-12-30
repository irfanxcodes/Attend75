/**
 * Colleges the admin console can show, and how each admin section relates
 * to them.
 */

export const ADMIN_COLLEGES = [
  { id: 'icfai', short: 'IBS', name: 'ICFAI / IBS' },
]

const STORAGE_KEY = 'attend75.admin.college'

export function collegeName(id) {
  return (ADMIN_COLLEGES.find((college) => college.id === id) || ADMIN_COLLEGES[0]).name
}

export function loadAdminCollege() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    return ADMIN_COLLEGES.some((college) => college.id === saved) ? saved : 'icfai'
  } catch {
    return 'icfai'
  }
}

export function saveAdminCollege(id) {
  try { window.localStorage.setItem(STORAGE_KEY, id) } catch { /* private mode */ }
}

/**
 * Sections whose numbers are not split by college:
 * - server: measures the backend itself
 * - shared: the data has no student or college attached
 * - ibs: the feature exists only for IBS students
 * Every other section shows the selected college only.
 */
export const SECTION_SCOPE = {
  'system-health': 'server',
  'proxy-monitor': 'server',
  'push-health': 'ibs',
  'premium-analytics': 'ibs',
  'studyme-analytics': 'ibs',
  'subject-requests': 'ibs',
  'storage-safety': 'ibs',
  'college-interest': 'shared',
  'support-contributions': 'shared',
  advertisements: 'shared',
  'jewel-box': 'shared',
}

export function sectionNote(sectionId, collegeId) {
  const scope = SECTION_SCOPE[sectionId]
  if (scope === 'server') return 'These numbers are for the whole server.'
  if (scope === 'shared') return 'This page\'s data is not linked to a college.'
  if (scope === 'ibs' && collegeId !== 'icfai') return 'This is an IBS-only feature.'
  return ''
}
