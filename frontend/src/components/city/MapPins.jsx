import { CATEGORY_META, TEAM_COLORS, pinState, teamColor, visitsToTakeOver } from './cityTheme'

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
      <span className="cc-pin__shadow" aria-hidden="true" />
      <span className="cc-pin__halo" aria-hidden="true" />
      <span className="cc-pin__body" aria-hidden="true">
        <span className="cc-pin__emoji">{place.emoji}</span>
      </span>
      {ruled ? (
        <span className="cc-pin__territory" aria-hidden="true">
          <span className="cc-pin__flag">{state === 'rival' ? '⚔' : '⚑'}</span>
          <span className="cc-pin__owner">
            <b>{state === 'mine' ? 'Your turf' : ruler.alias}</b>
            <small>
              {state === 'mine'
                ? `${ruler.visits} ${ruler.visits === 1 ? 'visit' : 'visits'} · Defend`
                : state === 'ally'
                  ? `${ruler.visits} ${ruler.visits === 1 ? 'visit' : 'visits'} · Ally`
                  : `${away} ${away === 1 ? 'visit' : 'visits'} to take`}
            </small>
          </span>
        </span>
      ) : null}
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
