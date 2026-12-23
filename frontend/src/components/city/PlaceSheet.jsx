import { motion as Motion, useDragControls } from 'framer-motion'
import { Check, Navigation, X } from 'lucide-react'
import BattleMeter from './BattleMeter'
import { CollegeChip, ExplorerAvatar } from './CitySheets'
import {
  CATEGORY_META,
  FIRST_VISIT_XP,
  RARITY_META,
  directionsUrl,
  distanceMeters,
  formatDistance,
  outcomeMessage,
} from './cityTheme'

const TONES = {
  warn: 'border-[#FF9D74]/40 bg-[#FF9D74]/10 text-[#FFD6C6]',
  ok: 'border-[#4EF0A0]/35 bg-[#4EF0A0]/10 text-[#CFFFE7]',
  night: 'border-[#8FB4FF]/35 bg-[#8FB4FF]/10 text-[#DCE6FF]',
  error: 'border-[#FF7D93]/40 bg-[#FF7D93]/10 text-[#FFD2DA]',
}

// Sections rise into place one after another once the sheet lands.
const STAGGER = { hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.12 } } }
const RISE = {
  hidden: { opacity: 0, y: 18 },
  show: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 420, damping: 30 } },
}
const CHIP = {
  hidden: { opacity: 0, scale: 0.5, y: -6 },
  show: { opacity: 1, scale: 1, y: 0, transition: { type: 'spring', stiffness: 520, damping: 18 } },
}

function CheckInButton({ place, checkin, paused, onCheckIn }) {
  const busy = checkin.phase === 'locating' || checkin.phase === 'verifying'
  const reward = place.xp + (place.myVisits === 0 ? FIRST_VISIT_XP : 0)

  if (place.visitedToday && !busy) {
    return (
      <Motion.div
        className="flex flex-1 items-center justify-center gap-2 rounded-2xl border-2 border-[#4EF0A0]/50 bg-[#4EF0A0]/12 py-3.5 text-[14px] font-black text-[#BFFFDF]"
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 420, damping: 20 }}
      >
        <Check className="h-5 w-5" strokeWidth={3} /> Visited today
      </Motion.div>
    )
  }

  const ready = !busy && !paused
  return (
    <div className="relative flex flex-1">
      {ready ? <span className="cc-cta-ring" aria-hidden="true" /> : null}
      <button
        type="button"
        onClick={() => onCheckIn(place)}
        disabled={busy || paused}
        className={`cc-sticker relative flex w-full items-center justify-center gap-2.5 overflow-hidden rounded-2xl bg-gradient-to-b from-[#FFE38A] to-[#FFC93C] py-3.5 text-[16px] font-black text-[#16131F] ${ready ? 'cc-cta' : ''}`}
      >
        {busy ? (
          <>
            <span className="cc-radar text-[#16131F]" aria-hidden="true" />
            {checkin.phase === 'locating' ? 'Finding you…' : "Checking you're here…"}
          </>
        ) : paused ? (
          <>🌙 Paused until 5 AM</>
        ) : (
          <>
            {place.ruler && !place.ruler.isMe ? (
              <>
                <span aria-hidden="true">⚔</span> Battle · Check in here
              </>
            ) : place.ruler?.isMe ? (
              <>
                <span aria-hidden="true">🛡</span> Defend · Check in here
              </>
            ) : (
              <>
                <span aria-hidden="true" className="cc-cta__pin">📍</span> Check in here
              </>
            )}
            <span className="cc-mono rounded-full bg-[#16131F] px-2 py-0.5 text-[11px] text-[#FFD84D]">+{reward} XP</span>
          </>
        )}
      </button>
    </div>
  )
}

export default function PlaceSheet({ place, player, checkin, userLocation, paused, onCheckIn, onClose }) {
  const dragControls = useDragControls()
  const meta = CATEGORY_META[place.category] || CATEGORY_META.fun
  const rarity = RARITY_META[place.rarity] || RARITY_META.common
  const distance = userLocation ? distanceMeters(userLocation, place) : null
  const nearby = distance !== null && distance <= place.radiusM + Math.min(userLocation.accuracy || 0, 75)
  const result = checkin.placeId === place.id ? checkin : { phase: 'idle' }
  const message = result.phase === 'error'
    ? { tone: 'error', title: result.title || 'Check-in failed', detail: result.message }
    : result.phase === 'result' ? outcomeMessage(result.result) : null

  return (
    <Motion.section
      role="dialog"
      aria-label={place.name}
      className="cc-glass absolute inset-x-0 bottom-0 z-30 mx-auto flex max-h-[64dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[30px] border-b-0"
      initial={{ y: '105%' }}
      animate={{ y: 0 }}
      exit={{ y: '105%', transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }}
      transition={{ type: 'spring', stiffness: 360, damping: 32 }}
      drag="y"
      dragControls={dragControls}
      dragListener={false}
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={{ top: 0, bottom: 0.55 }}
      onDragEnd={(_event, info) => {
        if (info.offset.y > 100 || info.velocity.y > 600) onClose()
      }}
    >
      <Motion.div className="shrink-0 touch-none" onPointerDown={(event) => dragControls.start(event)} variants={STAGGER} initial="hidden" animate="show">
        <div
          className="relative h-[112px] overflow-hidden"
          style={{ background: `linear-gradient(135deg, ${meta.from} 0%, ${meta.to} 100%)` }}
        >
          <div
            aria-hidden="true"
            className="cc-dots absolute inset-0 opacity-25"
            style={{ backgroundImage: 'radial-gradient(rgba(22,19,31,.55) 1.2px, transparent 1.3px)', backgroundSize: '14px 14px' }}
          />
          <div aria-hidden="true" className="absolute -right-6 -top-10 h-40 w-40 rounded-full bg-white/25 blur-2xl" />
          <span aria-hidden="true" className="cc-sheet-shine" />
          <span aria-hidden="true" className="absolute left-1/2 top-2 h-1.5 w-11 -translate-x-1/2 rounded-full bg-[#16131F]/30" />
          <Motion.span
            aria-hidden="true"
            className="absolute bottom-[-14px] right-5 block text-[84px] leading-none"
            initial={{ scale: 0.2, rotate: -35, y: 50 }}
            animate={{ scale: 1, rotate: 0, y: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 12, delay: 0.08 }}
          >
            <span className="block drop-shadow-[0_6px_0_rgba(22,19,31,.35)]" style={{ animation: 'ccFloat 3.2s ease-in-out 0.9s infinite' }}>
              {place.emoji}
            </span>
          </Motion.span>
          <div className="absolute left-4 top-5 flex flex-wrap items-center gap-1.5">
            <Motion.span
              variants={CHIP}
              className="rounded-full border-2 border-[#16131F] px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#16131F]"
              style={{ background: rarity.color, boxShadow: `0 0 16px ${rarity.glow}` }}
            >
              {rarity.label}
            </Motion.span>
            <Motion.span
              variants={CHIP}
              className="rounded-full border-2 border-[#16131F] bg-[#FFF8EC] px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#16131F]"
            >
              {meta.icon} {meta.label}
            </Motion.span>
          </div>
          <button
            type="button"
            onClick={onClose}
            onPointerDown={(event) => event.stopPropagation()}
            className="cc-sticker absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-[#FFF8EC] text-[#16131F]"
            aria-label="Close"
          >
            <X className="h-4 w-4" strokeWidth={3} />
          </button>
        </div>
        <Motion.div className="px-4 pt-3" variants={RISE}>
          <h2 className="cc-heading text-[24px] leading-tight text-white">{place.name}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#B9B2DC]">
            <span>{place.area}</span>
            <span aria-hidden="true">·</span>
            <span>{place.distanceFromCampusKm} km from campus</span>
            {distance !== null ? (
              <Motion.span
                variants={CHIP}
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${nearby ? 'bg-[#4EF0A0]/15 text-[#7DFFC0]' : 'bg-white/10 text-white'}`}
              >
                {nearby ? "📍 You're here" : `📍 ${formatDistance(distance)} away`}
              </Motion.span>
            ) : null}
          </div>
        </Motion.div>
      </Motion.div>

      <Motion.div
        className="cc-scroll min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-4 pt-3"
        variants={STAGGER}
        initial="hidden"
        animate="show"
      >
        <Motion.p variants={RISE} className="text-[13.5px] leading-relaxed text-[#E2DCFA]">{place.blurb}</Motion.p>
        {place.includes.length ? (
          <Motion.div variants={RISE} className="flex flex-wrap gap-1.5">
            {place.includes.map((name) => (
              <span key={name} className="rounded-full bg-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-[#D8D2F2]">{name}</span>
            ))}
          </Motion.div>
        ) : null}

        <Motion.div variants={RISE}>
          <BattleMeter place={place} player={player} />
        </Motion.div>

        {place.challengers.length ? (
          <Motion.div variants={RISE}>
            <p className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-[#A9A2CF]">Top visitors</p>
            <ol className="space-y-1.5">
              {place.challengers.map((person, index) => {
                const top = place.challengers[0]?.visits || 1
                return (
                  <Motion.li
                    key={`${person.alias}-${index}`}
                    className={`flex items-center gap-2.5 rounded-2xl px-2.5 py-2 ${person.isMe ? 'bg-[#FFD84D]/12 ring-1 ring-[#FFD84D]/35' : 'bg-white/[0.045]'}`}
                    initial={{ opacity: 0, x: 26 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ type: 'spring', stiffness: 380, damping: 28, delay: 0.42 + index * 0.06 }}
                  >
                    <span className="cc-mono w-5 text-center text-[12px] font-bold text-[#A9A2CF]">{index === 0 ? '👑' : person.rank}</span>
                    <ExplorerAvatar alias={person.alias} collegeId={person.collegeId} me={person.isMe} size={30} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-bold text-white">{person.isMe ? `${person.alias} (you)` : person.alias}</span>
                        <CollegeChip collegeId={person.collegeId} />
                      </div>
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                        <Motion.div
                          className="h-full rounded-full bg-white/60"
                          initial={{ width: 0 }}
                          animate={{ width: `${(person.visits / top) * 100}%` }}
                          transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1], delay: 0.55 + index * 0.06 }}
                        />
                      </div>
                    </div>
                    <span className="cc-mono text-[13px] font-bold text-white">{person.visits}</span>
                  </Motion.li>
                )
              })}
            </ol>
            {place.myRank && place.myRank > place.challengers.length ? (
              <p className="mt-2 text-center text-[12px] text-[#B9B2DC]">You&apos;re #{place.myRank} here with {place.myVisits} {place.myVisits === 1 ? 'visit' : 'visits'}.</p>
            ) : null}
          </Motion.div>
        ) : null}
      </Motion.div>

      <Motion.div
        className="shrink-0 border-t border-white/10 bg-[#120D2C]/60 px-4 pb-[calc(14px+var(--cc-safe-bottom))] pt-3"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 30, delay: 0.2 }}
      >
        {message ? (
          <Motion.div
            key={`${message.title}-${result.phase}`}
            className={`mb-2.5 rounded-2xl border px-3 py-2.5 ${TONES[message.tone] || TONES.warn}`}
            role="status"
            initial={{ opacity: 0, y: 8, x: 0 }}
            animate={message.tone === 'ok' || message.tone === 'night' ? { opacity: 1, y: 0 } : { opacity: 1, y: 0, x: [0, -7, 6, -4, 3, 0] }}
            transition={{ duration: 0.45 }}
          >
            <p className="text-[13px] font-black">{message.title}</p>
            <p className="mt-0.5 text-[12px] leading-snug opacity-90">{message.detail}</p>
          </Motion.div>
        ) : null}
        <div className="flex gap-2">
          <CheckInButton place={place} checkin={result} paused={paused} onCheckIn={onCheckIn} />
          <a
            href={directionsUrl(place)}
            target="_blank"
            rel="noopener noreferrer"
            className="cc-sticker flex w-14 items-center justify-center rounded-2xl bg-[#FFF8EC] text-[#16131F]"
            aria-label={`Directions to ${place.name}`}
          >
            <Navigation className="h-5 w-5" strokeWidth={2.5} />
          </a>
        </div>
        <p className="mt-2 text-center text-[11px] text-[#9F98C6]">
          {place.myVisits > 0 ? `You've visited ${place.myVisits} ${place.myVisits === 1 ? 'day' : 'days'}. ` : ''}
          One visit counts per day · resets at 5 AM
        </p>
      </Motion.div>
    </Motion.section>
  )
}
