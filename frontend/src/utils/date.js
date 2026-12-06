/**
 * Format a date as YYYY-MM-DD in the device's local time zone.
 * Use this for "today" and other calendar-day keys. toISOString() gives the UTC date,
 * which is the previous day between 00:00 and 05:30 IST.
 */
export function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
