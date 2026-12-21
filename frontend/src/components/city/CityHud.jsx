import { AnimatePresence, motion as Motion } from 'framer-motion'
import { ArrowLeft, Crosshair, Info, Map as MapIcon, RotateCcw, Stamp, Trophy, X } from 'lucide-react'
import { CATEGORY_META, CATEGORY_ORDER } from './cityTheme'
import { ExplorerAvatar } from './CitySheets'

export function TopBar({ player, total, solid = false, onBack, onRules, onProfile }) {
  const progress = player ? Math.min(1, (player.xp - player.levelFloorXp) / Math.max(1, player.nextLevelXp - player.levelFloorXp)) : 0
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-0 z-20 px-3 pb-3 pt-[calc(10px+var(--cc-safe-top))] transition-[background] duration-300"
      // Over the passport and leaderboards, fade content out under the header.
      style={solid ? { background: 'linear-gradient(180deg, #19113D 0%, #19113D 72%, rgba(25,17,61,0) 100%)' } : undefined}
    >
      <div className="pointer-events-auto mx-auto flex max-w-lg items-center gap-2">
        <button type="button" onClick={onBack} className="cc-glass cc-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full" aria-label="Back to Arcade">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1 px-1">
          <p className="cc-title text-[22px] leading-none">CITY CLASH</p>
          <p className="mt-0.5 text-[9.5px] font-black uppercase tracking-[0.34em] text-[#FF916C]">Hyderabad</p>
        </div>
        <button type="button" onClick={onRules} className="cc-glass cc-press flex h-11 w-11 shrink-0 items-center justify-center rounded-full" aria-label="How City Clash works">
          <Info className="h-5 w-5" />
        </button>
        {player ? (
          <button type="button" onClick={onProfile} className="cc-press relative shrink-0 rounded-full" aria-label={`Your profile, level ${player.level}`}>
            <svg viewBox="0 0 48 48" className="absolute -inset-[3px] h-[50px] w-[50px] -rotate-90" aria-hidden="true">
              <circle cx="24" cy="24" r="22" fill="none" stroke="rgba(255,255,255,.15)" strokeWidth="3" />
              <circle cx="24" cy="24" r="22" fill="none" stroke="#FFD84D" strokeWidth="3" strokeLinecap="round" strokeDasharray={138.2} strokeDashoffset={138.2 * (1 - progress)} />
            </svg>
            <ExplorerAvatar alias={player.alias} collegeId={player.collegeId} size={44} me />
            <span className="cc-mono absolute -bottom-1 -right-1 rounded-full border-2 border-[#16131F] bg-[#FFD84D] px-1 text-[9px] font-black text-[#16131F]">{player.level}</span>
          </button>
        ) : null}
      </div>
      {player ? (
        <div className="pointer-events-auto mx-auto mt-2 flex max-w-lg gap-1.5">
          {[
            ['👑', player.ruled, 'ruled'],
            ['🛂', `${player.discovered}/${total}`, 'stamps'],
            ['⚡', `${player.xp}`, 'XP'],
          ].map(([icon, value, label]) => (
            <div key={label} className="cc-glass flex flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-1.5">
              <span className="text-[13px]" aria-hidden="true">{icon}</span>
              <span className="cc-heading text-[14px] text-white">{value}</span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#B9B2DC]">{label}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function FilterChips({ value, counts, onChange }) {
  const options = [['all', '🗺️', 'All'], ...CATEGORY_ORDER.map((id) => [id, CATEGORY_META[id].icon, CATEGORY_META[id].label])]
  return (
    <div className="cc-scroll pointer-events-auto absolute inset-x-0 top-[calc(104px+var(--cc-safe-top))] z-20 flex gap-1.5 overflow-x-auto px-3 pb-1">
      {options.map(([id, icon, label]) => {
        const active = value === id
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(active && id !== 'all' ? 'all' : id)}
            aria-pressed={active}
            className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] font-bold transition ${
              active ? 'cc-sticker bg-[#FFF8EC] text-[#16131F]' : 'cc-glass text-[#E2DCFA]'
            }`}
          >
            <span aria-hidden="true">{icon}</span>
            {label}
            {id !== 'all' ? <span className={`cc-mono text-[9.5px] ${active ? 'opacity-60' : 'text-[#A9A2CF]'}`}>{counts[id] || 0}</span> : null}
          </button>
        )
      })}
    </div>
  )
}

export function MapControls({ onLocate, onReset, locating }) {
  return (
    <div className="absolute right-3 z-20 flex flex-col gap-2" style={{ bottom: 'calc(150px + var(--cc-safe-bottom))' }}>
      <button type="button" onClick={onLocate} className="cc-glass cc-press flex h-12 w-12 items-center justify-center rounded-2xl" aria-label="Show where I am">
        {locating ? <span className="cc-radar text-[#4EA3FF]" aria-hidden="true" /> : <Crosshair className="h-5 w-5 text-[#9CCBFF]" />}
      </button>
      <button type="button" onClick={onReset} className="cc-glass cc-press flex h-12 w-12 items-center justify-center rounded-2xl" aria-label="Show the whole city">
        <RotateCcw className="h-5 w-5" />
      </button>
    </div>
  )
}

export function QuestPill({ quests, onOpen }) {
  if (!quests.length) return null
  const done = quests.filter((quest) => quest.done).length
  const next = quests.find((quest) => !quest.done)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="cc-glass cc-press absolute left-3 z-20 flex max-w-[calc(100%-88px)] items-center gap-2 rounded-2xl px-3 py-2 text-left"
      style={{ bottom: 'calc(150px + var(--cc-safe-bottom))' }}
      aria-label={`Today's quests, ${done} of ${quests.length} done`}
    >
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFD84D] text-[18px] text-[#16131F]" aria-hidden="true">
        🎯
        {done < quests.length ? <span className="absolute -right-1 -top-1 h-3 w-3 animate-pulse rounded-full border-2 border-[#16131F] bg-[#FF7D93]" /> : null}
      </span>
      <span className="min-w-0">
        <span className="block text-[10px] font-black uppercase tracking-wider text-[#FFD84D]">Today {done}/{quests.length}</span>
        <span className="block truncate text-[12.5px] font-bold text-white">{next ? `${next.title} · +${next.xp} XP` : 'All quests done! 🎉'}</span>
      </span>
    </button>
  )
}

const TABS = [
  ['map', 'Map', MapIcon],
  ['passport', 'Passport', Stamp],
  ['leaders', 'Leaders', Trophy],
]

export function TabBar({ tab, onChange }) {
  const index = TABS.findIndex(([id]) => id === tab)
  return (
    <nav className="absolute inset-x-0 bottom-0 z-30 px-4 pb-[calc(12px+var(--cc-safe-bottom))]" aria-label="City Clash">
      <div className="cc-glass relative mx-auto flex max-w-sm rounded-full p-1.5">
        <span
          aria-hidden="true"
          className="absolute bottom-1.5 left-1.5 top-1.5 rounded-full bg-gradient-to-b from-[#FFB59A] to-[#FF8A5B] shadow-[0_0_18px_rgba(255,138,91,.55)] transition-transform duration-300 ease-[cubic-bezier(.34,1.4,.64,1)]"
          style={{ width: 'calc((100% - 12px) / 3)', transform: `translateX(${index * 100}%)` }}
        />
        {TABS.map(([id, label, icon]) => {
          const TabIcon = icon
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              aria-current={tab === id ? 'page' : undefined}
              className={`relative flex flex-1 items-center justify-center gap-1.5 rounded-full py-2.5 text-[13px] font-black transition-colors ${tab === id ? 'text-[#16131F]' : 'text-[#D8D2F2]'}`}
            >
              <TabIcon className="h-[18px] w-[18px]" strokeWidth={2.4} />
              {label}
            </button>
          )
        })}
      </div>
    </nav>
  )
}

export function LostAlert({ item, onTakeBack, onDismiss }) {
  return (
    <AnimatePresence>
      {item ? (
        <Motion.div
          key={item.placeId}
          className="absolute inset-x-3 z-40 mx-auto max-w-lg"
          style={{ top: 'calc(150px + var(--cc-safe-top))' }}
          initial={{ y: -30, opacity: 0, scale: 0.95 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: -20, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 380, damping: 26 }}
          role="alert"
        >
          <div className="flex items-center gap-3 rounded-2xl border-2 border-[#16131F] bg-[#FF7D93] p-3 text-[#16131F] shadow-[4px_4px_0_#16131F]">
            <span className="text-[28px] leading-none" aria-hidden="true">{item.emoji}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-black uppercase tracking-wider opacity-70">⚔️ Throne lost</p>
              <p className="text-[13px] font-black leading-tight">{item.newRuler?.alias} took {item.name}</p>
            </div>
            <button type="button" onClick={onTakeBack} className="rounded-xl border-2 border-[#16131F] bg-[#FFF8EC] px-2.5 py-1.5 text-[12px] font-black">Take it back</button>
            <button type="button" onClick={onDismiss} className="p-1" aria-label="Dismiss"><X className="h-4 w-4" /></button>
          </div>
        </Motion.div>
      ) : null}
    </AnimatePresence>
  )
}

export function PlaceList({ places, onOpen }) {
  return (
    <div className="cc-scroll absolute inset-0 overflow-y-auto px-4 pb-[calc(110px+var(--cc-safe-bottom))] pt-[calc(150px+var(--cc-safe-top))]">
      <p className="mb-3 rounded-2xl bg-white/[0.06] px-3 py-2 text-[12px] text-[#C9C2EA]">This device can&apos;t show the 3D map, so here are all the spots as a list.</p>
      <ul className="space-y-1.5">
        {places.map((place) => (
          <li key={place.id}>
            <button type="button" onClick={() => onOpen(place.id)} className="cc-press flex w-full items-center gap-3 rounded-2xl bg-white/[0.05] px-3 py-2.5 text-left">
              <span className="text-[26px]" aria-hidden="true">{place.emoji}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold text-white">{place.name}</span>
                <span className="block truncate text-[11.5px] text-[#B9B2DC]">{place.area} · {place.ruler ? `👑 ${place.ruler.isMe ? 'You' : place.ruler.alias}` : 'Unclaimed'}</span>
              </span>
              {place.myVisits ? <span className="cc-mono text-[12px] text-[#FFD84D]">×{place.myVisits}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
