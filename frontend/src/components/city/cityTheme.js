export const INK = '#16131F'

export const TEAM_COLORS = {
  me: '#FFD84D',
  icfai: '#FF8A5B',
  cmr: '#38D9FF',
  open: '#B7B0D9',
}

export const COLLEGE_SHORT = { icfai: 'IBS', cmr: 'CMR' }

// `ink` is a darker shade for stamps printed on the cream passport pages.
export const CATEGORY_META = {
  cafe: { label: 'Cafés', icon: '☕', color: '#FFB86B', from: '#FFC88A', to: '#FF7E5F', ink: '#B4532A' },
  food: { label: 'Food trail', icon: '🍛', color: '#FF7D93', from: '#FF9DAE', to: '#E8506D', ink: '#BE2F4C' },
  heritage: { label: 'Heritage', icon: '🏰', color: '#FFD45E', from: '#FFE38F', to: '#E9A93A', ink: '#93650F' },
  nature: { label: 'Lakes & parks', icon: '🌿', color: '#5EE6A8', from: '#8CF2C2', to: '#26B882', ink: '#1D7F55' },
  fun: { label: 'Fun & culture', icon: '🎡', color: '#8FB4FF', from: '#B3CBFF', to: '#5D86F2', ink: '#3557BE' },
  trip: { label: 'Day trips', icon: '⛰️', color: '#C79BFF', from: '#DABDFF', to: '#9A63F0', ink: '#7442C2' },
}

export const CATEGORY_ORDER = ['cafe', 'food', 'heritage', 'nature', 'fun', 'trip']

export const RARITY_META = {
  common: { label: 'Common', color: '#D7D2EE', glow: 'rgba(215,210,238,.35)' },
  rare: { label: 'Rare', color: '#6FB7FF', glow: 'rgba(111,183,255,.45)' },
  epic: { label: 'Epic', color: '#C68CFF', glow: 'rgba(198,140,255,.5)' },
  legendary: { label: 'Legendary', color: '#FFD24D', glow: 'rgba(255,210,77,.6)' },
}

export const FIRST_VISIT_XP = 40

/** mine | ally (my college) | rival (other college) | open (nobody yet) */
export function pinState(place, myCollegeId) {
  const ruler = place?.ruler
  if (!ruler) return 'open'
  if (ruler.isMe) return 'mine'
  return ruler.collegeId === myCollegeId ? 'ally' : 'rival'
}

export function teamColor(place) {
  const ruler = place?.ruler
  if (!ruler) return TEAM_COLORS.open
  if (ruler.isMe) return TEAM_COLORS.me
  return TEAM_COLORS[ruler.collegeId] || TEAM_COLORS.open
}

export function collegeColor(collegeId) {
  return TEAM_COLORS[collegeId] || TEAM_COLORS.open
}

export function initials(alias) {
  const words = String(alias || '').trim().split(/[\s._-]+/).filter(Boolean)
  if (!words.length) return '?'
  return words.slice(0, 2).map((word) => word[0]).join('').toUpperCase()
}

export function visitsToTakeOver(place) {
  if (!place?.ruler || place.ruler.isMe) return 0
  return Math.max(1, place.ruler.visits - place.myVisits + 1)
}

export function formatDistance(meters) {
  if (!Number.isFinite(meters)) return ''
  if (meters < 950) return `${Math.max(10, Math.round(meters / 10) * 10)} m`
  return `${(meters / 1000).toFixed(meters < 9950 ? 1 : 0)} km`
}

export function distanceMeters(a, b) {
  if (!a || !b) return null
  const radius = 6371000
  const toRad = (value) => (value * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * radius * Math.asin(Math.sqrt(h))
}

export function formatTime(iso) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
}

const ALIAS_FIRST = ['Neon', 'Royal', 'Midnight', 'Masala', 'Golden', 'Turbo', 'Lucky', 'Cosmic', 'Swift', 'Spicy', 'Velvet', 'Pixel']
const ALIAS_SECOND = ['Nawab', 'Nizam', 'Falcon', 'Pearl', 'Biryani', 'Chai', 'Haleem', 'Rider', 'Tiger', 'Comet', 'Peacock', 'Voyager']

export function suggestAlias(random = Math.random) {
  const first = ALIAS_FIRST[Math.floor(random() * ALIAS_FIRST.length)]
  const second = ALIAS_SECOND[Math.floor(random() * ALIAS_SECOND.length)]
  const number = 10 + Math.floor(random() * 90)
  return `${first} ${second} ${number}`
}

export function directionsUrl(place) {
  return `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}&travelmode=driving`
}

const LEVEL_TITLES = [
  [16, 'Nawab of the City'],
  [12, 'Hyderabad Insider'],
  [8, 'City Roamer'],
  [5, 'Chai Connoisseur'],
  [3, 'Street Scout'],
  [1, 'Rookie Explorer'],
]

/** Mirrors the backend: level n needs 50·n·(n−1) XP in total. */
export function levelForXp(xp) {
  let level = 1
  while (xp >= 50 * level * (level + 1)) level += 1
  const title = LEVEL_TITLES.find(([minimum]) => level >= minimum)[1]
  return { level, levelTitle: title, levelFloorXp: 50 * (level - 1) * level, nextLevelXp: 50 * level * (level + 1) }
}

/** Deterministic pseudo-random number in [0, 1) so renders stay pure. */
export function seeded(index, salt = 0) {
  const value = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453
  return value - Math.floor(value)
}

export function outcomeMessage(result) {
  const time = formatTime(result?.retryAt)
  switch (result?.outcome) {
    case 'too_far':
      return {
        tone: 'warn',
        title: `You're ${formatDistance(result.distanceM)} away`,
        detail: `Get within about ${formatDistance(result.radiusM)} of the spot, then try again.`,
      }
    case 'weak_signal':
      return {
        tone: 'warn',
        title: 'Your GPS is fuzzy',
        detail: `Your phone is only sure within ${formatDistance(result.accuracyM)}. Step outside or turn on precise location.`,
      }
    case 'already_today':
      return { tone: 'ok', title: 'Already counted today', detail: 'One visit per spot counts each day. Come back after 5 AM.' }
    case 'paused':
      return { tone: 'night', title: 'The city sleeps 1–5 AM', detail: `Check-ins pause at night for safety. Back at ${time || '5:00 am'}.` }
    case 'cooldown':
      return { tone: 'warn', title: 'Catch your breath', detail: `Your next check-in opens at ${time}.` }
    case 'too_fast':
      return { tone: 'warn', title: 'That was quick', detail: 'Check-ins need you to really travel there. Try again once you arrive.' }
    case 'hourly_limit':
      return { tone: 'warn', title: 'That was a lot of spots in an hour', detail: `Try again at ${time}.` }
    case 'slow_down':
      return { tone: 'warn', title: 'Too many tries', detail: 'Take a short break and try again.' }
    default:
      return null
  }
}
