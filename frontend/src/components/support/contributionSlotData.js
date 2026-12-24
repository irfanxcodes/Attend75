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

export const POST_LIMITS = { club: 60, title: 80, when: 60, where: 60, details: 300, message: 280 }

export function cleanLine(value, limit) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, limit)
}

/** One line for the feedback inbox, e.g. "[Club event] E-Cell · Pitch Night · When: Fri 5 PM". */
export function buildEventPost(event, roll) {
  const parts = [
    cleanLine(event.club, POST_LIMITS.club),
    cleanLine(event.title, POST_LIMITS.title),
    `When: ${cleanLine(event.when, POST_LIMITS.when)}`,
  ]
  const where = cleanLine(event.where, POST_LIMITS.where)
  const details = cleanLine(event.details, POST_LIMITS.details)
  if (where) parts.push(`Where: ${where}`)
  if (details) parts.push(details)
  if (roll) parts.push(`Roll: ${roll}`)
  return `[Club event] ${parts.join(' · ')}`
}

export function buildMessagePost(message) {
  const text = String(message.text || '').trim().slice(0, POST_LIMITS.message)
  return `${message.anonymous ? '[Anonymous message]' : '[Message]'} ${text}`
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
