// Shared helpers for the sticker-board notices list (option S1).
export const STICKER_COLORS = {
  Exam: '#FF8A8A',
  Fee: '#FFE14D',
  Academic: '#8EC5FF',
  Internship: '#C4B0FF',
  Event: '#7CF0B8',
  'Guest Lecture': '#FFB45E',
  General: '#E2DCF2',
}
export const stickerColor = (category) => STICKER_COLORS[category] || STICKER_COLORS.General

const DAY_MS = 24 * 60 * 60 * 1000
// Whole days until the deadline; negative when it has passed.
export function daysUntil(dateStr, now = new Date()) {
  if (!dateStr) return null
  const target = new Date(dateStr)
  if (Number.isNaN(target.getTime())) return null
  return Math.ceil((target - now) / DAY_MS)
}
export const DUE_SOON_DAYS = 14
export function isDueSoon(notice, now = new Date()) {
  const days = daysUntil(notice?.deadline, now)
  return days !== null && days >= 0 && days <= DUE_SOON_DAYS
}
export function dueLabel(notice, now = new Date()) {
  const days = daysUntil(notice?.deadline, now)
  if (days === null) return null
  if (days < 0) return 'OVERDUE'
  if (days === 0) return 'TODAY'
  return `${days} DAY${days === 1 ? '' : 'S'}`
}
// The big sticker: the unread notice with the closest deadline, then any
// notice with the closest deadline, then the newest unread, then the newest.
export function pickHeroNotice(notices, now = new Date()) {
  if (!notices.length) return null
  const byDeadline = (a, b) => daysUntil(a.deadline, now) - daysUntil(b.deadline, now)
  const withDeadline = notices.filter((n) => isDueSoon(n, now)).sort(byDeadline)
  const unreadDated = withDeadline.find((n) => !n.isRead)
  if (unreadDated) return unreadDated
  if (withDeadline.length) return withDeadline[0]
  return notices.find((n) => !n.isRead) || notices[0]
}
export function computeCounts(notices, now = new Date()) {
  const byCategory = {}
  let dueSoon = 0
  let saved = 0
  let unread = 0
  for (const n of notices) {
    byCategory[n.category] = (byCategory[n.category] || 0) + 1
    if (isDueSoon(n, now)) dueSoon += 1
    if (n.bookmarked) saved += 1
    if (!n.isRead) unread += 1
  }
  return { all: notices.length, dueSoon, saved, unread, byCategory }
}
export function filterNotices(notices, filter, query = '', now = new Date()) {
  let out = notices
  if (filter === 'due') out = out.filter((n) => isDueSoon(n, now))
  else if (filter === 'saved') out = out.filter((n) => n.bookmarked)
  else if (filter && filter !== 'all') out = out.filter((n) => n.category === filter)
  const q = query.trim().toLowerCase()
  if (q) out = out.filter((n) => `${n.title} ${n.summary || ''}`.toLowerCase().includes(q))
  return out
}
// Tilts cycle so the board looks pinned, not aligned.
export const TILTS = [-1.5, 1.4, -0.8, 1.8, -1.2, 1]
export const tiltAt = (index) => TILTS[index % TILTS.length]
