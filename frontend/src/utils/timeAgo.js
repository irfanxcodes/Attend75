/**
 * "just now", "12 min ago", "3 h ago", "2 d ago" for a UTC timestamp from the
 * server. The server sends ISO strings without a "Z", so one is added.
 */
export function timeAgo(iso, now = Date.now()) {
  if (!iso) return ''
  const then = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`).getTime()
  if (!Number.isFinite(then)) return ''
  const minutes = Math.max(0, Math.round((now - then) / 60000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`
  return `${Math.floor(minutes / 1440)} d ago`
}

/** True when a saved number is old enough that a friend should treat it with care. */
export function isStale(iso, days = 3, now = Date.now()) {
  if (!iso) return true
  const then = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`).getTime()
  return !Number.isFinite(then) || now - then > days * 86400000
}
