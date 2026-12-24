import { CATEGORY_META, TEAM_COLORS, pinState, teamColor, visitsToTakeOver } from './cityTheme'

// Moonlit Quest pieces, drawn in a 64 × 92 box and coloured from CSS
// (--team for towers, --cat for gems), so one drawing serves every pin.
const PEDESTAL = (
  <>
    <ellipse className="cc-art__shadow" cx="32" cy="85" rx="24" ry="5.5" />
    <path className="cc-art__stone-side" d="M10 72 V78 A22 6 0 0 0 54 78 V72 Z" />
    <ellipse className="cc-art__stone" cx="32" cy="72" rx="22" ry="6" />
  </>
)

/** A castle tower in the ruler's team colour, with lit windows and a waving flag. */
function TowerArt() {
  return (
    <svg viewBox="0 0 64 92" className="cc-tower">
      {PEDESTAL}
      <path className="cc-tower__body" d="M17 36 V70 A15 4.2 0 0 0 47 70 V36 Z" />
      <path className="cc-tower__shade" d="M38 37 H46 V70 A15 4.2 0 0 1 38 73.6 Z" />
      <rect className="cc-tower__shine" x="20.5" y="39" width="3.5" height="27" rx="1.75" />
      <rect className="cc-tower__window" x="21" y="41" width="4" height="6" rx="2" />
      <rect className="cc-tower__window" x="39" y="41" width="4" height="6" rx="2" />
      <path className="cc-tower__top" d="M14 38 V24 H20 V29 H24 V24 H30 V29 H34 V24 H40 V29 H44 V24 H50 V38 Z" />
      <path className="cc-tower__top-shade" d="M43 37 V29 H44 V24 H49 V37 Z" />
      <path className="cc-tower__door" d="M27.5 72.6 V64 A4.5 4.5 0 0 1 36.5 64 V73.2 Z" />
      <circle className="cc-tower__emblem" cx="32" cy="50" r="8.6" />
      <line className="cc-flag__pole" x1="32" y1="24" x2="32" y2="2.5" />
      <path className="cc-flag__pennant" d="M33 3.5 Q42 1.5 52 7 Q43 10.5 33 14.5 Z" />
    </svg>
  )
}

/** An unclaimed spot: a gem in the category colour hovering over a stone base. */
function GemArt() {
  return (
    <svg viewBox="0 0 64 92" className="cc-gem">
      {PEDESTAL}
      <ellipse className="cc-gem__pool" cx="32" cy="71.5" rx="13" ry="3.4" />
      <g className="cc-gem__stone">
        <path className="cc-gem__face" d="M32 18 L47 36 L32 62 L17 36 Z" />
        <path className="cc-gem__light" d="M32 18 L17 36 H25 Z" />
        <path className="cc-gem__dark" d="M32 18 L47 36 H39 Z" />
        <path className="cc-gem__lower" d="M17 36 H47 L32 62 Z" />
        <path className="cc-gem__cuts" d="M17 36 H47 M25 36 L32 18 L39 36 L32 62 Z" />
      </g>
      <circle className="cc-gem__badge" cx="47" cy="22" r="8" />
    </svg>
  )
}

export function PlacePin({ place, myCollegeId, selected, dimmed, delay = 0, onSelect }) {
  const state = pinState(place, myCollegeId)
  const ruler = place.ruler
  const ruled = Boolean(ruler)
  const hot = state !== 'mine' && ruled && visitsToTakeOver(place) === 1
  const away = visitsToTakeOver(place)
  const label = ruled
    ? `${place.name}, ${ruler.isMe ? 'your territory' : `ruled by ${ruler.alias}`}, ${ruler.visits} ${ruler.visits === 1 ? 'visit' : 'visits'}${
      ruler.isMe ? '' : `, ${away} ${away === 1 ? 'visit' : 'visits'} to take over`
    }`
    : `${place.name}, unclaimed`
  return (
    <button
      type="button"
      className="cc-pin"
      data-state={state}
      data-ruled={ruled ? 'true' : 'false'}
      data-selected={selected ? 'true' : 'false'}
      data-visited={place.myVisits > 0 ? 'true' : 'false'}
      data-hot={hot ? 'true' : 'false'}
      data-dimmed={dimmed ? 'true' : 'false'}
      style={{ '--team': teamColor(place), '--cat': CATEGORY_META[place.category]?.color, '--cc-delay': `${delay}ms` }}
      onClick={(event) => {
        event.stopPropagation()
        onSelect(place.id)
      }}
      aria-label={label}
      aria-pressed={selected}
    >
      <span className="cc-pin__glow" aria-hidden="true" />
      <span className="cc-pin__halo" aria-hidden="true" />
      {ruled ? (
        <>
          <span className="cc-pin__art" aria-hidden="true">
            <TowerArt />
            <span className="cc-pin__emoji">{place.emoji}</span>
          </span>
          <span className="cc-flag" aria-hidden="true">
            <span className="cc-flag__tag">
              <b>{ruler.alias}</b>
              <small>
                {state === 'mine'
                  ? `Your turf · ${ruler.visits} ${ruler.visits === 1 ? 'visit' : 'visits'}`
                  : state === 'ally'
                    ? `Ally · ${ruler.visits} ${ruler.visits === 1 ? 'visit' : 'visits'}`
                    : `${away} ${away === 1 ? 'visit' : 'visits'} to take`}
              </small>
            </span>
          </span>
        </>
      ) : (
        <span className="cc-pin__art cc-pin__body" aria-hidden="true">
          <GemArt />
          <span className="cc-pin__emoji">{place.emoji}</span>
        </span>
      )}
      {place.visitedToday ? <span className="cc-pin__badge" aria-hidden="true">✓</span> : null}
      <span className="cc-pin__label" aria-hidden="true">{place.name}</span>
    </button>
  )
}

/** Floating name tag for the IBS campus. It rides on top of the clock tower in 3D. */
export function CampusBadge({ home, onOpen }) {
  return (
    <button
      type="button"
      className="cc-campus"
      onClick={(event) => {
        event.stopPropagation()
        onOpen()
      }}
      aria-label={home ? 'IBS Hyderabad, your home campus' : 'IBS Hyderabad campus'}
    >
      <span className="cc-campus__tag" aria-hidden="true">
        <span className="cc-campus__icon">🎓</span>
        <span className="cc-campus__text">
          <b>IBS Hyderabad</b>
          <small>{home ? 'Home campus' : 'IBS campus'}</small>
        </span>
      </span>
      <span className="cc-campus__tail" aria-hidden="true" />
    </button>
  )
}

export function ClusterBubble({ count, mine = 0, ally = 0, rival = 0, myCollegeId, onOpen }) {
  const open = Math.max(0, count - mine - ally - rival)
  const allyColor = TEAM_COLORS[myCollegeId] || TEAM_COLORS.icfai
  const rivalColor = myCollegeId === 'cmr' ? TEAM_COLORS.icfai : TEAM_COLORS.cmr
  const parts = [
    [mine, TEAM_COLORS.me],
    [ally, allyColor],
    [rival, rivalColor],
    [open, 'rgba(183,176,217,.55)'],
  ].filter(([n]) => n > 0)
  let start = 0
  const ring = parts.map(([n, color]) => {
    const end = start + (n / count) * 360
    const segment = `${color} ${start}deg ${end}deg`
    start = end
    return segment
  }).join(', ')
  return (
    <button
      type="button"
      className="cc-cluster"
      data-mine={mine > 0 ? 'true' : 'false'}
      style={{ '--cc-ring': ring || 'rgba(183,176,217,.55) 0deg 360deg' }}
      onClick={(event) => {
        event.stopPropagation()
        onOpen()
      }}
      aria-label={`${count} spots here. Zoom in`}
    >
      <span className="cc-cluster__core" aria-hidden="true">
        <span className="cc-cluster__count">{count}</span>
        <span className="cc-cluster__label">SPOTS</span>
      </span>
    </button>
  )
}
