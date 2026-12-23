import { COLLEGE_SHORT } from '../city/cityTheme'

const HOW_TO = [
  { id: 'how-checkin', icon: '📍', tone: 'open', title: 'Check in at a spot', sub: 'Cafés, food trails and sights across Hyderabad', status: 'HOW TO PLAY' },
  { id: 'how-visit', icon: '🔁', tone: 'rival', title: 'Visit the most', sub: 'Most visits rules the spot. One visit a day counts', status: 'HOW TO PLAY' },
  { id: 'how-rule', icon: '👑', tone: 'mine', title: 'Take the crown', sub: 'Rule spots and win points for your college', status: 'HOW TO PLAY' },
]

function km(value) {
  return value < 1 ? `${Math.round(value * 1000)} m` : `${value.toFixed(1)} km`
}

/** Up to three live cards from the saved city state: one you rule, one to take, one open. */
export function buildIntroCards(state) {
  const places = Array.isArray(state?.places) ? state.places : []
  const byDistance = (a, b) => (a.distanceFromCampusKm || 0) - (b.distanceFromCampusKm || 0)
  const cards = []

  const mine = places.filter((p) => p.ruler?.isMe).sort((a, b) => (b.myVisits || 0) - (a.myVisits || 0))[0]
  if (mine) {
    cards.push({ id: mine.id, icon: mine.emoji, tone: 'mine', title: mine.name, sub: `${mine.myVisits} visits · you rule it`, status: '👑 YOURS' })
  }

  const rival = places.filter((p) => p.ruler && !p.ruler.isMe).sort(byDistance)[0]
  if (rival) {
    // Same rule as the server: one more visit than the ruler takes it.
    const need = Math.max(1, (rival.ruler.visits || 0) - (rival.myVisits || 0) + 1)
    cards.push({
      id: rival.id, icon: rival.emoji, tone: 'rival', title: rival.name,
      sub: `${km(rival.distanceFromCampusKm || 0)} from campus · held by ${rival.ruler.alias}`,
      status: `${need} ${need === 1 ? 'VISIT' : 'VISITS'} TO TAKE`,
    })
  }

  const open = places.filter((p) => !p.ruler).sort(byDistance)[0]
  if (open) {
    cards.push({
      id: open.id, icon: open.emoji, tone: 'open', title: open.name,
      sub: `${km(open.distanceFromCampusKm || 0)} from campus · no ruler yet`,
      status: 'UP FOR GRABS',
    })
  }

  for (const how of HOW_TO) {
    if (cards.length >= 3) break
    cards.push(how)
  }
  return cards
}

/** Headline chip: who holds Charminar, from the saved city state. */
export function charminarHeadline(state, fallback) {
  const charminar = state?.places?.find?.((p) => p.id === 'charminar')
  if (!charminar) return { text: fallback, ruled: false }
  if (!charminar.ruler) return { text: 'Charminar is up for grabs', ruled: false }
  if (charminar.ruler.isMe) return { text: 'You rule Charminar', ruled: true }
  const college = COLLEGE_SHORT[charminar.ruler.collegeId]
  return { text: college ? `${college} holds Charminar` : `${charminar.ruler.alias} holds Charminar`, ruled: true }
}
