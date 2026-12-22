import { useEffect, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { ChevronRight } from 'lucide-react'
import { ExplorerAvatar } from './CitySheets'
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  COLLEGE_SHORT,
  FIRST_VISIT_XP,
  RARITY_META,
  distanceMeters,
  formatDistance,
  seeded,
} from './cityTheme'

// The closed booklet lands, rests a beat, then the cover swings open on its spine.
// Keep these in step with ccCoverIn (420 ms) and ccCoverOpen (950 ms) in city.css.
const COVER_HOLD_MS = 560
const COVER_SWING_MS = 950
const STAMP_START_MS = 520
const RARITY_INK = { common: '#6E6890', rare: '#2F6FC0', epic: '#8A49D6', legendary: '#A87A06' }
const SHAPES = ['rect', 'round', 'soft']

const shortDate = (day, withYear = false) => (day
  ? new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) })
  : null)

function passportNumber(alias = '') {
  let hash = 7
  for (const char of alias) hash = (hash * 31 + char.charCodeAt(0)) % 1000000
  return String(hash).padStart(6, '0')
}

function mrzLine(text) {
  return `${text.toUpperCase().replace(/[^A-Z0-9<]+/g, '<')}${'<'.repeat(40)}`.slice(0, 40)
}

function CharminarEmblem() {
  return (
    <svg viewBox="0 0 64 64" className="cc-cover__emblem" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="32" cy="34" r="29" strokeWidth="1.2" strokeDasharray="1.5 3" />
      <path d="M8 57h48" />
      {[[13, 1], [51, -1]].map(([x]) => (
        <g key={x}>
          <path d={`M${x - 3} 57V19M${x + 3} 57V19`} />
          <path d={`M${x - 4.5} 30h9M${x - 4.5} 43h9`} />
          <path d={`M${x - 3} 19c0-4 1.5-6.5 3-7.5 1.5 1 3 3.5 3 7.5`} />
          <path d={`M${x} 11.5V7`} />
        </g>
      ))}
      <path d="M16 57V27h32v30" />
      <path d="M16 27h32M16 23h32" />
      {[20, 26, 32, 38, 44].map((x) => <path key={x} d={`M${x - 2} 27v-2a2 2 0 0 1 4 0v2`} />)}
      <path d="M23 57V42c0-6 4-10.5 9-12 5 1.5 9 6 9 12v15" />
      <path d="M27 57V44c0-3 2-5.5 5-6.5 3 1 5 3.5 5 6.5v13" strokeWidth="1.2" />
    </svg>
  )
}

function ChipMark() {
  return (
    <svg viewBox="0 0 30 18" className="cc-cover__chip" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="1" y="1" width="28" height="16" rx="3.5" />
      <circle cx="15" cy="9" r="4" />
      <path d="M1 9h10M19 9h10" />
    </svg>
  )
}

function Cover({ phase, onOpen }) {
  return (
    <button type="button" className="cc-cover" data-phase={phase} onClick={onOpen} aria-label="Open your passport">
      <span className="cc-cover__front" aria-hidden="true">
        <span className="cc-cover__frame" />
        <span className="cc-cover__top">Republic of Biryani</span>
        <CharminarEmblem />
        <span className="cc-cover__title">PASSPORT</span>
        <span className="cc-cover__sub">Hyderabad · City Clash</span>
        <ChipMark />
        <span className="cc-cover__hint">Tap to open</span>
      </span>
      <span className="cc-cover__back" aria-hidden="true">
        <span>Valid at all spots on the City Clash map. Stamped one visit at a time.</span>
      </span>
    </button>
  )
}

function Seal({ value, total }) {
  const radius = 30
  const circumference = 2 * Math.PI * radius
  const progress = total ? value / total : 0
  return (
    <div className="cc-seal" role="img" aria-label={`${value} of ${total} stamps collected`}>
      <svg viewBox="0 0 76 76" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="38" cy="38" r={radius} fill="none" stroke="rgba(92,29,62,.14)" strokeWidth="7" />
        <circle
          cx="38"
          cy="38"
          r={radius}
          fill="none"
          stroke="url(#ccSealGold)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - progress)}
          className="cc-seal__arc"
        />
        <defs>
          <linearGradient id="ccSealGold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F2C14E" />
            <stop offset="100%" stopColor="#B5562A" />
          </linearGradient>
        </defs>
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
        <span className="cc-heading text-[19px] leading-none text-[#5C1D3E]">{value}</span>
        <span className="cc-mono text-[8.5px] font-bold text-[#8A5A6F]">of {total}</span>
      </span>
    </div>
  )
}

function Field({ label, children, wide = false }) {
  return (
    <div className={`cc-field min-w-0 ${wide ? 'col-span-2' : ''}`}>
      <p className="text-[7.5px] font-black uppercase tracking-[0.18em] text-[#9B6B5A]">{label}</p>
      <p className="truncate text-[13px] font-black leading-tight text-[#2A1630]">{children}</p>
    </div>
  )
}

function DataPage({ player, stamped, total, issued }) {
  const alias = player?.alias || 'Explorer'
  const college = COLLEGE_SHORT[player?.collegeId] || 'IBS'
  const number = passportNumber(alias)
  const level = String(player?.level || 1).padStart(2, '0')
  return (
    <section className="cc-datapage" aria-label="Passport holder page">
      <span className="cc-datapage__shade" aria-hidden="true" />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[8.5px] font-black uppercase tracking-[0.3em] text-[#9B6B5A]">Republic of Biryani</p>
          <h2 className="cc-heading mt-0.5 text-[21px] leading-none tracking-[0.04em] text-[#5C1D3E]">HYDERABAD PASSPORT</h2>
          <p className="cc-mono mt-1 text-[9px] font-bold text-[#9B6B5A]">Type P · Code HYD · No. A75{number}</p>
        </div>
        <Seal value={stamped} total={total} />
      </div>
      <div className="mt-3 flex gap-3">
        <div className="cc-photo" aria-hidden="true">
          <ExplorerAvatar alias={alias} collegeId={player?.collegeId} size={58} me />
          <span className="cc-photo__holo" />
        </div>
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-3 gap-y-1.5">
          <Field label="Holder" wide>{alias}</Field>
          <Field label="College">{college}</Field>
          <Field label="Level">Lv {player?.level || 1}</Field>
          <Field label="Title" wide>{player?.levelTitle || 'Rookie Explorer'}</Field>
          <Field label="Ruled">👑 {player?.ruled || 0}</Field>
          <Field label="Visits">{player?.totalVisits || 0}</Field>
        </div>
      </div>
      <p className="mt-2 text-[9px] font-bold text-[#9B6B5A]">
        {issued ? `Issued ${issued} · Hyderabad` : 'Not issued yet · your first check-in issues it'}
      </p>
      <div className="cc-mrz" aria-hidden="true">
        <span>{mrzLine(`P<HYD${alias.replace(/\s+/g, '<<')}`)}</span>
        <span>{mrzLine(`A75${number}<${college}<<LV${level}<<${String(stamped).padStart(2, '0')}X${total}<<${player?.ruled || 0}`)}</span>
      </div>
    </section>
  )
}

function StampSlot({ place, order, onOpen }) {
  const meta = CATEGORY_META[place.category] || CATEGORY_META.fun
  const locked = place.myVisits === 0
  const label = locked
    ? `${place.name}, not visited yet`
    : `${place.name}, visited ${place.myVisits} ${place.myVisits === 1 ? 'day' : 'days'}`
  const style = locked
    ? { '--d': `${Math.min(order.locked * 14, 420) + 380}ms` }
    : {
        '--ink': meta.ink,
        '--tilt': `${Math.round((seeded(order.index, 11) - 0.5) * 16)}deg`,
        '--d': `${STAMP_START_MS + Math.min(order.visited, 18) * 70}ms`,
      }
  return (
    <button type="button" className="cc-visa-slot" onClick={() => onOpen(place.id)} aria-label={label}>
      {locked ? (
        <span className="cc-slot" style={style} aria-hidden="true">
          <span className="cc-slot__emoji">{place.emoji}</span>
          <span className="cc-slot__name">{place.name}</span>
          <span className="cc-slot__xp" style={{ color: RARITY_INK[place.rarity] }}>
            {RARITY_META[place.rarity]?.label} · +{place.xp}
          </span>
        </span>
      ) : (
        <span className="cc-ink" data-shape={SHAPES[Math.floor(seeded(order.index, 5) * SHAPES.length)]} style={style} aria-hidden="true">
          <span className="cc-ink__top">{shortDate(place.firstVisitDay)?.toUpperCase() || 'VISITED'}</span>
          <span className="cc-ink__emoji">{place.emoji}</span>
          <span className="cc-ink__name">{place.name}</span>
          <span className="cc-ink__count">×{place.myVisits} {place.myVisits === 1 ? 'DAY' : 'DAYS'}</span>
          {place.ruler?.isMe ? <span className="cc-ink__crown">👑</span> : null}
        </span>
      )}
    </button>
  )
}

function NextStamp({ place, userLocation, onOpen }) {
  const meta = CATEGORY_META[place.category] || CATEGORY_META.fun
  const away = userLocation ? distanceMeters(userLocation, place) : null
  return (
    <button type="button" onClick={() => onOpen(place.id)} className="cc-next cc-press mt-4 flex w-full items-center gap-3 rounded-[22px] p-3 text-left">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border-2 border-dashed text-[26px]" style={{ borderColor: meta.color }} aria-hidden="true">
        {place.emoji}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[9.5px] font-black uppercase tracking-[0.2em] text-[#FFD84D]">{away !== null ? 'Closest new stamp' : 'Next stamp to collect'}</span>
        <span className="cc-heading block truncate text-[15px] text-white">{place.name}</span>
        <span className="block truncate text-[11.5px] text-[#B9B2DC]">
          {place.area} · {away !== null ? `${formatDistance(away)} from you` : `${place.distanceFromCampusKm} km from campus`}
        </span>
      </span>
      <span className="cc-mono shrink-0 rounded-full bg-[#FFD84D] px-2 py-1 text-[11px] font-bold text-[#16131F]">+{place.xp + FIRST_VISIT_XP}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-[#B9B2DC]" aria-hidden="true" />
    </button>
  )
}

export default function PassportView({ places, player, userLocation = null, onOpenPlace }) {
  const reduceMotion = useReducedMotion()
  const [phase, setPhase] = useState(reduceMotion ? 'open' : 'closed')

  useEffect(() => {
    if (phase === 'open') return undefined
    const timer = setTimeout(
      () => setPhase(phase === 'closed' ? 'opening' : 'open'),
      phase === 'closed' ? COVER_HOLD_MS : COVER_SWING_MS,
    )
    return () => clearTimeout(timer)
  }, [phase])

  const stamped = places.filter((place) => place.myVisits > 0).length
  const issuedDay = places.map((place) => place.firstVisitDay).filter(Boolean).sort()[0]
  const groups = CATEGORY_ORDER.map((category) => ({
    category,
    meta: CATEGORY_META[category],
    places: places.filter((place) => place.category === category),
  })).filter((group) => group.places.length)

  const unvisited = places.filter((place) => place.myVisits === 0)
  const next = unvisited.length
    ? unvisited.reduce((best, place) => {
        const score = (item) => (userLocation ? distanceMeters(userLocation, item) : item.distanceFromCampusKm)
        return score(place) < score(best) ? place : best
      })
    : null

  // Number stamps in page order so the ink lands top to bottom.
  const orderById = {}
  let visitedSoFar = 0
  let lockedSoFar = 0
  for (const group of groups) {
    for (const place of group.places) {
      orderById[place.id] = { index: visitedSoFar + lockedSoFar, visited: visitedSoFar, locked: lockedSoFar }
      if (place.myVisits > 0) visitedSoFar += 1
      else lockedSoFar += 1
    }
  }

  return (
    <div className="cc-scroll absolute inset-0 overflow-y-auto overflow-x-hidden px-4 pb-[calc(110px+var(--cc-safe-bottom))] pt-[calc(118px+var(--cc-safe-top))]">
      <div className="cc-booklet mx-auto max-w-lg" data-phase={phase}>
        <DataPage player={player} stamped={stamped} total={places.length} issued={shortDate(issuedDay, true)} />
        {phase === 'open' ? null : <Cover phase={phase} onOpen={() => setPhase('open')} />}
      </div>

      <div className="cc-passport-pages mx-auto max-w-lg" data-open={phase === 'closed' ? 'false' : 'true'}>
        <div className="cc-scroll -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {groups.map(({ category, meta, places: items }) => {
            const done = items.filter((place) => place.myVisits > 0).length
            return (
              <div key={category} className="w-[112px] shrink-0 rounded-2xl bg-white/[0.06] p-2.5 ring-1 ring-white/10">
                <div className="flex items-center justify-between">
                  <span className="text-[18px] leading-none" aria-hidden="true">{meta.icon}</span>
                  <span className="cc-mono text-[10px] font-bold" style={{ color: meta.color }}>{done}/{items.length}</span>
                </div>
                <p className="mt-1 truncate text-[11.5px] font-bold text-white">{meta.label}</p>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div className="cc-fill h-full rounded-full" style={{ width: `${(done / items.length) * 100}%`, background: meta.color }} />
                </div>
              </div>
            )
          })}
        </div>

        {next ? <NextStamp place={next} userLocation={userLocation} onOpen={onOpenPlace} /> : null}

        {groups.map(({ category, meta, places: items }, pageIndex) => (
          <section key={category} className="cc-visa mt-4" style={{ '--page-ink': meta.ink }}>
            <span className="cc-visa__mark" aria-hidden="true">{meta.icon}</span>
            <div className="relative flex items-center justify-between">
              <h3 className="cc-heading text-[15px] text-[#2A1630]">{meta.icon} {meta.label}</h3>
              <span className="cc-mono text-[10px] font-bold text-[#9B6B5A]">
                {items.filter((place) => place.myVisits > 0).length}/{items.length} · P.{String(pageIndex + 2).padStart(2, '0')}
              </span>
            </div>
            <div className="relative mt-2.5 grid grid-cols-3 gap-2">
              {items.map((place) => <StampSlot key={place.id} place={place} order={orderById[place.id]} onOpen={onOpenPlace} />)}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
