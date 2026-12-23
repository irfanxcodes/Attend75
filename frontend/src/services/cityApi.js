/**
 * City Clash API. Session tokens travel in JSON bodies, never in URLs.
 */
const configuredApiBaseUrl = String(import.meta.env.VITE_API_BASE_URL || '').trim()

function resolveApiBaseUrl() {
  if (import.meta.env.DEV) return 'http://127.0.0.1:8000'
  if (configuredApiBaseUrl) return configuredApiBaseUrl
  if (typeof window !== 'undefined' && window.location.hostname !== 'localhost') return 'https://api.attend75.xyz'
  return 'http://127.0.0.1:8000'
}

const API_BASE_URL = resolveApiBaseUrl()

export class CityApiError extends Error {
  constructor(message, { code = 'UNKNOWN_ERROR', status = 0 } = {}) {
    super(message)
    this.name = 'CityApiError'
    this.code = code
    this.status = status
  }
}

async function post(path, body) {
  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new CityApiError("Can't reach Attend75 right now. Check your connection and try again.", { code: 'NETWORK_ERROR' })
  }
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload.status === 'error') {
    throw new CityApiError(payload.message || 'Something went wrong. Please try again.', {
      code: payload.error_code || `HTTP_${response.status}`,
      status: response.status,
    })
  }
  return payload.data ?? {}
}

function normalizePerson(person) {
  if (!person) return null
  return {
    alias: person.alias || 'Explorer',
    collegeId: person.college_id || 'icfai',
    isMe: Boolean(person.is_me),
    visits: Number(person.visits) || 0,
    rank: person.rank ?? null,
  }
}

function normalizePlace(place) {
  return {
    id: place.id,
    name: place.name,
    area: place.area,
    category: place.category,
    emoji: place.emoji,
    rarity: place.rarity,
    xp: Number(place.xp) || 0,
    lat: Number(place.lat),
    lng: Number(place.lng),
    radiusM: Number(place.radius_m) || 150,
    blurb: place.blurb || '',
    includes: Array.isArray(place.includes) ? place.includes : [],
    distanceFromCampusKm: Number(place.distance_from_campus_km) || 0,
    ruler: normalizePerson(place.ruler),
    myVisits: Number(place.my_visits) || 0,
    visitedToday: Boolean(place.visited_today),
    firstVisitDay: place.first_visit_day || null,
    myRank: place.my_rank ?? null,
    contenders: Number(place.contenders) || 0,
    challengers: (place.challengers || []).map(normalizePerson),
  }
}

function normalizeLeaderRow(row) {
  return {
    ...normalizePerson(row),
    rank: Number(row.rank) || 0,
    ruled: Number(row.ruled) || 0,
    xp: Number(row.xp) || 0,
    level: Number(row.level) || 1,
  }
}

function normalizeCollegeBoards(boards) {
  return Object.fromEntries(Object.entries(boards).map(([collegeId, board]) => [collegeId, {
    collegeId,
    label: board.label || collegeId,
    players: (board.players || []).map(normalizeLeaderRow),
    me: board.me ? normalizeLeaderRow(board.me) : null,
    totalExplorers: Number(board.total_explorers) || 0,
    ruled: Number(board.ruled) || 0,
  }]))
}

/** Older servers send one overall list; rank each college within it instead. */
function deriveCollegeBoards(players, colleges) {
  return Object.fromEntries(colleges.map(({ collegeId, label, ruled }) => {
    const members = players.filter((row) => row.collegeId === collegeId).map((row, index) => ({ ...row, rank: index + 1 }))
    return [collegeId, {
      collegeId,
      label: label || collegeId,
      players: members,
      me: members.find((row) => row.isMe) || null,
      totalExplorers: members.length,
      ruled,
    }]
  }))
}

export function normalizeCityState(data = {}) {
  const player = data.player
    ? {
        alias: data.player.alias,
        collegeId: data.player.college_id,
        xp: Number(data.player.xp) || 0,
        level: Number(data.player.level) || 1,
        levelTitle: data.player.level_title || 'Rookie Explorer',
        levelFloorXp: Number(data.player.level_floor_xp) || 0,
        nextLevelXp: Number(data.player.next_level_xp) || 100,
        ruled: Number(data.player.ruled) || 0,
        discovered: Number(data.player.discovered) || 0,
        totalVisits: Number(data.player.total_visits) || 0,
        rank: data.player.rank ?? null,
        aliasChangeableAt: data.player.alias_changeable_at || null,
      }
    : null
  const leaderboard = data.leaderboard || {}
  const rules = data.rules || {}
  const players = (leaderboard.players || []).map(normalizeLeaderRow)
  const colleges = (leaderboard.colleges || []).map((c) => ({ collegeId: c.college_id, label: c.label, ruled: Number(c.ruled) || 0 }))
  const publicDelayMinutes = rules.public_delay_minutes == null ? 0 : Math.max(0, Number(rules.public_delay_minutes) || 0)
  const publicDelaySeconds = rules.public_delay_seconds == null
    ? (rules.public_delay_minutes == null ? 5 : publicDelayMinutes * 60)
    : Math.max(0, Number(rules.public_delay_seconds) || 0)
  return {
    player,
    places: (data.places || []).map(normalizePlace),
    categories: data.categories || [],
    leaderboard: {
      players,
      me: leaderboard.me ? normalizeLeaderRow(leaderboard.me) : null,
      colleges,
      byCollege: leaderboard.by_college ? normalizeCollegeBoards(leaderboard.by_college) : deriveCollegeBoards(players, colleges),
      totalExplorers: Number(leaderboard.total_explorers) || 0,
    },
    quests: (data.quests || []).map((q) => ({
      id: q.id,
      title: q.title,
      detail: q.detail,
      xp: Number(q.xp) || 0,
      goal: Number(q.goal) || 1,
      progress: Number(q.progress) || 0,
      done: Boolean(q.done),
    })),
    lost: (data.lost || []).map((l) => ({ placeId: l.place_id, name: l.name, emoji: l.emoji, newRuler: normalizePerson(l.new_ruler) })),
    rules: {
      publicDelaySeconds,
      publicDelayMinutes,
      visitsPerDay: Number(rules.visits_per_day) || 1,
      dayStartsAt: rules.day_starts_at || null,
      pause: {
        start: rules.pause?.start || '01:00',
        end: rules.pause?.end || '05:00',
        active: Boolean(rules.pause?.active),
        endsAt: rules.pause?.ends_at || null,
      },
    },
    serverTime: data.server_time || null,
  }
}

export function normalizeCheckIn(data = {}) {
  return {
    outcome: data.outcome || 'unknown',
    placeId: data.place_id || null,
    distanceM: data.distance_m ?? null,
    radiusM: data.radius_m ?? null,
    accuracyM: data.accuracy_m ?? null,
    myVisits: Number(data.my_visits) || 0,
    firstVisit: Boolean(data.first_visit),
    tookOver: Boolean(data.took_over),
    rulerBefore: normalizePerson(data.ruler_before),
    rulerAfter: normalizePerson(data.ruler_after),
    visitsToTakeOver: data.visits_to_take_over ?? null,
    visitXp: Number(data.visit_xp) || 0,
    xpGained: Number(data.xp_gained) || 0,
    questsCompleted: (data.quests_completed || []).map((q) => ({ id: q.id, title: q.title, xp: Number(q.xp) || 0 })),
    nextVisitAt: data.next_visit_at || null,
    retryAt: data.retry_at || data.resumes_at || null,
  }
}

export async function fetchCityState({ token }) {
  return normalizeCityState(await post('/city/state', { token }))
}

export async function checkInAtPlace({ token, placeId, latitude, longitude, accuracy }) {
  return normalizeCheckIn(await post('/city/check-in', { token, place_id: placeId, latitude, longitude, accuracy }))
}

export async function saveExplorerAlias({ token, alias }) {
  return post('/city/alias', { token, alias })
}
