// Shared data for the dashboard contribution slot (ContributionSlot.jsx).

/** Each card waits this long once it is fully in view. */
export const HOLD_MS = 5000
/** Time the slide from one card to the next takes. */
export const SLIDE_MS = 600

// The look of cards 2 and 3 for the day. Same UTC day as SupportCard. Its 9
// styles repeat every 9 days and these 3 looks every 3, so the ticket look
// always shares a day with the gold donation ticket and the sticker board
// with the sticker card.
export const SLOT_LOOKS = ['space', 'sticker', 'ticket']

export function getSlotLookForDay(day) {
  const count = SLOT_LOOKS.length
  return SLOT_LOOKS[((day % count) + count) % count]
}

export function getSlotLookForToday() {
  return getSlotLookForDay(Math.floor(Date.now() / 86400000))
}

// Same limits as the server (services/dashboard_post_service.py).
export const POST_LIMITS = { club: 60, title: 80, where: 60, details: 300, message: 280 }
/** An event can be at most this many days away, and show until the end of that day. */
export const DAYS_AHEAD = 60

export function cleanLine(value, limit) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, limit)
}

/** The name the Profile page shows (never the roll number), and the roll number. */
export function senderOf(user) {
  const roll = String(user?.rollNumber || user?.id || '').trim().toUpperCase()
  const real = (value) => {
    const text = String(value || '').trim()
    return text && text.toUpperCase() !== roll ? text : ''
  }
  const name = (user?.authProvider === 'firebase'
    ? real(user?.name) || real(user?.portalName)
    : real(user?.portalName) || real(user?.name)) || 'Student'
  return { name, roll }
}

// ── Dates and times ─────────────────────────────────────────────────────────
// Event dates and times are the event's own wall-clock values ("2026-12-27",
// "17:30"); show-until is a moment, shown in the phone's time.

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** { day: 27, month: 'Dec', weekday: 'Sat' } for "2026-12-27", or null. */
export function eventDateParts(iso) {
  const [year, month, day] = String(iso || '').split('-').map(Number)
  if (!year || !month || !day) return null
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
  return { day, month: MONTHS[month - 1], weekday }
}

export function formatEventDate(iso) {
  const parts = eventDateParts(iso)
  return parts ? `${parts.weekday} ${parts.day} ${parts.month}` : ''
}

/** "17:00" -> "5 PM", "17:30" -> "5:30 PM". */
export function formatClock(hhmm) {
  const [hours, minutes] = String(hhmm || '').split(':').map(Number)
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return ''
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const hour = hours % 12 || 12
  return minutes ? `${hour}:${String(minutes).padStart(2, '0')} ${suffix}` : `${hour} ${suffix}`
}

/** "5–7:30 PM", "11 AM – 1 PM", or "5 PM" without an end time. */
export function formatTimeSlot(start, end) {
  if (!start) return ''
  if (!end) return formatClock(start)
  const from = formatClock(start)
  const to = formatClock(end)
  const sameHalf = (Number(start.slice(0, 2)) >= 12) === (Number(end.slice(0, 2)) >= 12)
  return sameHalf ? `${from.replace(/ (AM|PM)$/, '')}–${to}` : `${from} – ${to}`
}

/** "Sat 27 Dec · 5–7:30 PM". */
export function eventWhen(event) {
  return [formatEventDate(event?.date), formatTimeSlot(event?.startTime, event?.endTime)].filter(Boolean).join(' · ')
}

/** "Sat 27 Dec, 7:30 PM" in the phone's time. */
export function formatMoment(iso) {
  const moment = new Date(iso)
  if (Number.isNaN(moment.getTime())) return ''
  const clock = formatClock(`${moment.getHours()}:${String(moment.getMinutes()).padStart(2, '0')}`)
  return `${WEEKDAYS[moment.getDay()]} ${moment.getDate()} ${MONTHS[moment.getMonth()]}, ${clock}`
}

/** True while an approved event should still show. */
export function isStillShowing(event, now = Date.now()) {
  if (!event) return false
  if (!event.showUntil) return true
  const until = Date.parse(event.showUntil)
  return Number.isNaN(until) || until > now
}

const pad = (value) => String(value).padStart(2, '0')

/** "YYYY-MM-DD" for a date input, in the phone's time. */
export function localDateValue(moment = new Date()) {
  return `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`
}

/** "YYYY-MM-DDTHH:MM" for a datetime-local input, in the phone's time. */
export function localMomentValue(moment = new Date()) {
  return `${localDateValue(moment)}T${pad(moment.getHours())}:${pad(moment.getMinutes())}`
}

/** When the event ends: its end time, or the end of its day without one. */
export function eventEndValue(date, endTime) {
  if (!date) return ''
  return `${date}T${endTime || '23:59'}`
}

/** When an event stops showing, as "YYYY-MM-DDTHH:MM" in the phone's time. */
export function eventShowUntil(event) {
  return event.untilMode === 'end' ? eventEndValue(event.date, event.endTime) : event.until
}

/** The last day an event can be on, as "YYYY-MM-DD" in the phone's time. */
export function lastEventDay(now = Date.now()) {
  const day = new Date(now)
  day.setDate(day.getDate() + DAYS_AHEAD)
  return localDateValue(day)
}

/** What is wrong with a club event form, or null when it can be sent. */
export function eventProblem(event, now = Date.now()) {
  if (!cleanLine(event.club, POST_LIMITS.club)) return 'Add the club name.'
  if (!cleanLine(event.title, POST_LIMITS.title)) return 'Add the event name.'
  if (!event.date) return 'Pick the date of the event.'
  if (event.date < localDateValue(new Date(now))) return 'The event date has already passed.'
  if (event.date > lastEventDay(now)) return `Events can be at most ${DAYS_AHEAD} days away.`
  if (!event.startTime) return 'Add the start time.'
  if (event.endTime && event.endTime <= event.startTime) return 'The end time should be after the start time.'
  const until = eventShowUntil(event)
  if (!until) return 'Pick until when it should show.'
  const untilMs = new Date(until).getTime()
  if (Number.isNaN(untilMs) || untilMs <= now + 5 * 60000) {
    return event.untilMode === 'end' ? 'This event has already ended.' : 'The show-until time should be later than now.'
  }
  if (until > `${lastEventDay(now)}T23:59`) return `It can show for at most ${DAYS_AHEAD} days.`
  return null
}
