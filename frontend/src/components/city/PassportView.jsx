import { CATEGORY_META, CATEGORY_ORDER, RARITY_META } from './cityTheme'

function ProgressRing({ value, total, size = 92 }) {
  const radius = (size - 12) / 2
  const circumference = 2 * Math.PI * radius
  const progress = total ? value / total : 0
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(255,226,160,.18)" strokeWidth="8" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="url(#ccPassportGold)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - progress)}
          style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(.22,1,.36,1)' }}
        />
        <defs>
          <linearGradient id="ccPassportGold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFF0B8" />
            <stop offset="100%" stopColor="#E9A93A" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="cc-heading text-[24px] leading-none text-[#FFE7A8]">{value}</span>
        <span className="cc-mono text-[10px] text-[#E8C98A]">of {total}</span>
      </div>
    </div>
  )
}

function Stamp({ place, onOpen, index }) {
  const meta = CATEGORY_META[place.category] || CATEGORY_META.fun
  const locked = place.myVisits === 0
  const since = place.firstVisitDay
    ? new Date(`${place.firstVisitDay}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
    : null
  return (
    <button
      type="button"
      onClick={() => onOpen(place.id)}
      className="cc-stamp text-left"
      data-locked={locked ? 'true' : 'false'}
      style={{ '--stamp': meta.color, transform: `rotate(${index % 3 === 0 ? -1.5 : index % 3 === 1 ? 1 : -0.5}deg)` }}
      aria-label={locked ? `${place.name}, not visited yet` : `${place.name}, visited ${place.myVisits} ${place.myVisits === 1 ? 'day' : 'days'}`}
    >
      <div className="cc-stamp__inner relative flex flex-col items-center text-center">
        {place.ruler?.isMe ? <span className="absolute -right-1 -top-2 text-[15px]" aria-hidden="true">👑</span> : null}
        <span className={`text-[30px] leading-none ${locked ? 'opacity-35 grayscale' : ''}`} aria-hidden="true">{place.emoji}</span>
        <span className="cc-heading mt-1.5 line-clamp-2 min-h-[2.3em] text-[11px] leading-tight">{place.name}</span>
        {locked ? (
          <span className="mt-1 text-[9px] font-black uppercase tracking-wider" style={{ color: RARITY_META[place.rarity]?.color }}>
            {RARITY_META[place.rarity]?.label} · +{place.xp}
          </span>
        ) : (
          <span className="cc-mono mt-1 text-[9.5px] font-bold opacity-80">×{place.myVisits}{since ? ` · ${since}` : ''}</span>
        )}
      </div>
    </button>
  )
}

export default function PassportView({ places, player, onOpenPlace }) {
  const stamped = places.filter((place) => place.myVisits > 0).length
  const groups = CATEGORY_ORDER.map((category) => ({
    category,
    meta: CATEGORY_META[category],
    places: places.filter((place) => place.category === category),
  })).filter((group) => group.places.length)

  return (
    <div className="cc-scroll absolute inset-0 overflow-y-auto px-4 pb-[calc(110px+var(--cc-safe-bottom))] pt-[calc(118px+var(--cc-safe-top))]">
      <div
        className="relative overflow-hidden rounded-[26px] border-2 border-[#16131F] p-4 shadow-[4px_4px_0_#16131F]"
        style={{ background: 'linear-gradient(145deg, #5C1D3E 0%, #3A1238 55%, #22103A 100%)' }}
      >
        <div aria-hidden="true" className="cc-shimmer pointer-events-none absolute inset-0 opacity-40" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-8 -top-8 text-[120px] opacity-[0.08]">🏛️</div>
        <p className="text-[10px] font-black uppercase tracking-[0.32em] text-[#E8C98A]">Republic of Biryani</p>
        <h2 className="mt-1 font-['Doto'] text-[25px] font-black leading-none tracking-wide text-[#FFE7A8]">HYDERABAD PASSPORT</h2>
        <div className="mt-4 flex items-center gap-4">
          <ProgressRing value={stamped} total={places.length} />
          <div className="min-w-0 text-[#F4E4C1]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#C9A96A]">Holder</p>
            <p className="cc-heading truncate text-[18px] text-white">{player?.alias || 'Explorer'}</p>
            <p className="mt-1 text-[12px]">Lv {player?.level || 1} · {player?.levelTitle || 'Rookie Explorer'}</p>
            <p className="text-[12px]">👑 {player?.ruled || 0} ruled · {player?.totalVisits || 0} visits</p>
          </div>
        </div>
      </div>

      <div className="cc-scroll -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {groups.map(({ category, meta, places: items }) => {
          const done = items.filter((place) => place.myVisits > 0).length
          return (
            <div key={category} className="w-[118px] shrink-0 rounded-2xl bg-white/[0.06] p-2.5 ring-1 ring-white/10">
              <p className="text-[18px] leading-none" aria-hidden="true">{meta.icon}</p>
              <p className="mt-1 truncate text-[11.5px] font-bold text-white">{meta.label}</p>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full" style={{ width: `${(done / items.length) * 100}%`, background: meta.color }} />
              </div>
              <p className="cc-mono mt-1 text-[10px] text-[#B9B2DC]">{done}/{items.length}</p>
            </div>
          )
        })}
      </div>

      {groups.map(({ category, meta, places: items }) => (
        <section key={category} className="mt-5">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="cc-heading text-[16px] text-white">{meta.icon} {meta.label}</h3>
            <span className="cc-mono text-[11px] text-[#A9A2CF]">{items.filter((place) => place.myVisits > 0).length}/{items.length}</span>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {items.map((place, index) => <Stamp key={place.id} place={place} index={index} onOpen={onOpenPlace} />)}
          </div>
        </section>
      ))}
    </div>
  )
}
