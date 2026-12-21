import { useState } from 'react'
import { motion as Motion, useDragControls } from 'framer-motion'
import { Check, Dices, Lock, MapPin, ShieldCheck, X } from 'lucide-react'
import { COLLEGE_SHORT, RARITY_META, collegeColor, initials, suggestAlias } from './cityTheme'

/** Bottom sheet that drags down to close. Only the handle area starts a drag. */
export function BottomSheet({ label, onClose, children, footer, maxHeight = '82dvh', backdrop = true }) {
  const dragControls = useDragControls()
  return (
    <Motion.div
      className="absolute inset-0 z-40 flex items-end justify-center"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.18 } }}
      style={{ pointerEvents: backdrop ? 'auto' : 'none' }}
    >
      {backdrop ? <button type="button" aria-label="Close" className="absolute inset-0 bg-[#06031a]/60" onClick={onClose} /> : null}
      <Motion.section
        role="dialog"
        aria-modal={backdrop ? 'true' : 'false'}
        aria-label={label}
        className="cc-glass relative flex w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] border-b-0"
        style={{ maxHeight, pointerEvents: 'auto' }}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%', transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }}
        transition={{ type: 'spring', stiffness: 380, damping: 36 }}
        drag="y"
        dragControls={dragControls}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.55 }}
        onDragEnd={(_event, info) => {
          if (info.offset.y > 110 || info.velocity.y > 650) onClose()
        }}
      >
        <div className="shrink-0 touch-none pb-1 pt-2.5" onPointerDown={(event) => dragControls.start(event)}>
          <span aria-hidden="true" className="mx-auto block h-1.5 w-11 rounded-full bg-white/25" />
        </div>
        <div className="cc-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        {footer ? <div className="shrink-0 border-t border-white/10 px-4 pb-[calc(14px+var(--cc-safe-bottom))] pt-3">{footer}</div> : null}
      </Motion.section>
    </Motion.div>
  )
}

export function ExplorerAvatar({ alias, collegeId, size = 36, me = false, crown = false }) {
  const ring = me ? '#FFD84D' : collegeColor(collegeId)
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-full font-black text-[#16131F]"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.36),
        background: `radial-gradient(circle at 32% 28%, #fff 0%, ${ring} 62%)`,
        boxShadow: `0 0 0 2px #16131F, 0 0 14px ${ring}66`,
        fontFamily: "'Space Grotesk', system-ui, sans-serif",
      }}
      aria-hidden="true"
    >
      {initials(alias)}
      {crown ? <span className="absolute -top-3 left-1/2 -translate-x-1/2 text-[15px]">👑</span> : null}
    </span>
  )
}

export function CollegeChip({ collegeId }) {
  const color = collegeColor(collegeId)
  return (
    <span
      className="inline-flex items-center rounded-full px-1.5 py-[1px] text-[8.5px] font-black uppercase tracking-wider"
      style={{ color, background: `${color}1f`, boxShadow: `inset 0 0 0 1px ${color}55` }}
    >
      {COLLEGE_SHORT[collegeId] || collegeId}
    </span>
  )
}

function Rule({ icon, title, children }) {
  return (
    <div className="flex gap-3 rounded-2xl bg-white/[0.045] p-3">
      <span className="cc-sticker flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF4E2] text-lg" aria-hidden="true">{icon}</span>
      <div className="min-w-0">
        <p className="cc-heading text-[14px] text-white">{title}</p>
        <p className="mt-0.5 text-[12px] leading-snug text-[#C9C2EA]">{children}</p>
      </div>
    </div>
  )
}

export function RulesSheet({ rules, onClose }) {
  return (
    <BottomSheet label="How City Clash works" onClose={onClose}>
      <div className="space-y-2.5 px-4 pb-6 pt-1">
        <h2 className="cc-heading text-[22px] text-white">How City Clash works</h2>
        <Rule icon="👑" title="Most visits rules">Whoever has checked in at a spot on the most days owns it.</Rule>
        <Rule icon="⚔️" title="Out-visit to take over">A tie keeps the current ruler, so you need one visit more than them.</Rule>
        <Rule icon="📅" title="One visit per spot per day">Each spot counts once a day. The day resets at 5 AM.</Rule>
        <Rule icon="♾️" title="It's yours for good">Spots never expire and nothing resets. Keep visiting to keep your lead.</Rule>
        <Rule icon="🌙" title={`Night pause ${rules?.pause?.start || '01:00'}–${rules?.pause?.end || '05:00'}`}>Check-ins pause late at night to keep everyone safe.</Rule>
        <div className="rounded-2xl bg-white/[0.045] p-3">
          <p className="cc-heading text-[14px] text-white">⭐ XP for every counted visit</p>
          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {Object.entries({ common: 10, rare: 15, epic: 25, legendary: 50 }).map(([rarity, xp]) => (
              <div key={rarity} className="rounded-xl bg-black/20 px-1 py-2 text-center">
                <p className="text-[9px] font-black uppercase tracking-wider" style={{ color: RARITY_META[rarity].color }}>{RARITY_META[rarity].label}</p>
                <p className="cc-mono mt-0.5 text-[13px] font-bold text-white">+{xp}</p>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-[#C9C2EA]">First visit to a spot: +40 XP. Further from campus means rarer spots.</p>
        </div>
        <Rule icon="🔒" title="Private by design">
          Others only see your explorer name and college. Your location is checked once when you tap Check in, then thrown away.
          Other explorers see your check-ins about {rules?.publicDelayMinutes || 60} minutes later, so nobody can tell where you are right now.
        </Rule>
      </div>
    </BottomSheet>
  )
}

export function QuestsSheet({ quests, onClose }) {
  const done = quests.filter((quest) => quest.done).length
  return (
    <BottomSheet label="Today's quests" onClose={onClose}>
      <div className="px-4 pb-6 pt-1">
        <div className="flex items-end justify-between">
          <h2 className="cc-heading text-[22px] text-white">Today&apos;s quests</h2>
          <span className="cc-mono text-[12px] text-[#C9C2EA]">{done}/{quests.length} done</span>
        </div>
        <p className="mt-0.5 text-[12px] text-[#A9A2CF]">New quests every morning at 5 AM.</p>
        <div className="mt-3 space-y-2">
          {quests.map((quest) => (
            <div key={quest.id} className={`flex items-center gap-3 rounded-2xl p-3 ${quest.done ? 'bg-[#4EF0A0]/12' : 'bg-white/[0.05]'}`}>
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 ${quest.done ? 'border-[#16131F] bg-[#4EF0A0] text-[#16131F]' : 'border-white/25 text-white/60'}`}
                aria-hidden="true"
              >
                {quest.done ? <Check className="h-4 w-4" strokeWidth={3} /> : <span className="cc-mono text-[11px]">{quest.progress}/{quest.goal}</span>}
              </span>
              <div className="min-w-0 flex-1">
                <p className={`cc-heading text-[14px] ${quest.done ? 'text-[#C9FFE5]' : 'text-white'}`}>{quest.title}</p>
                <p className="text-[11.5px] text-[#B9B2DC]">{quest.detail}</p>
                {!quest.done && quest.goal > 1 ? (
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full bg-[#FFD84D]" style={{ width: `${(quest.progress / quest.goal) * 100}%` }} />
                  </div>
                ) : null}
              </div>
              <span className="cc-mono shrink-0 rounded-full bg-[#FFD84D]/15 px-2 py-1 text-[11px] font-bold text-[#FFD84D]">+{quest.xp}</span>
            </div>
          ))}
        </div>
      </div>
    </BottomSheet>
  )
}

export function LocationPrimer({ onAllow, onCancel }) {
  return (
    <BottomSheet
      label="Location check"
      onClose={onCancel}
      footer={(
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="cc-press flex-1 rounded-2xl border border-white/15 py-3.5 text-[14px] font-bold text-[#D8D2F2]">Not now</button>
          <button type="button" onClick={onAllow} className="cc-sticker flex-[2] rounded-2xl bg-[#FFD84D] py-3.5 text-[15px] font-black text-[#16131F]">Use my location</button>
        </div>
      )}
    >
      <div className="px-5 pb-4 pt-2 text-center">
        <div className="relative mx-auto flex h-24 w-24 items-center justify-center">
          <span className="cc-me absolute" style={{ width: 22, height: 22 }} />
          <span className="cc-radar absolute h-24 w-24 text-[#4EA3FF]" style={{ width: 96, height: 96 }} aria-hidden="true" />
        </div>
        <h2 className="cc-heading mt-3 text-[22px] text-white">Prove you&apos;re there</h2>
        <p className="mt-1 text-[13px] text-[#C9C2EA]">Check-ins use your location once, at the moment you tap.</p>
        <div className="mt-4 space-y-2 text-left">
          {[
            [<MapPin key="pin" className="h-4 w-4" />, 'Only when you tap Check in or Locate me'],
            [<Lock key="lock" className="h-4 w-4" />, 'Never stored, never shown to anyone'],
            [<ShieldCheck key="shield" className="h-4 w-4" />, 'Precise location gives the best result'],
          ].map(([icon, text]) => (
            <div key={text} className="flex items-center gap-2.5 rounded-xl bg-white/[0.05] px-3 py-2.5 text-[12.5px] text-[#E2DCFA]">
              <span className="text-[#4EF0A0]">{icon}</span>
              {text}
            </div>
          ))}
        </div>
      </div>
    </BottomSheet>
  )
}

export function ProfileSheet({ player, onClose, onRename }) {
  const [alias, setAlias] = useState(player?.alias || '')
  const [status, setStatus] = useState({ saving: false, error: '', saved: false })
  const locked = Boolean(player?.aliasChangeableAt)
  const progress = player ? Math.min(1, (player.xp - player.levelFloorXp) / Math.max(1, player.nextLevelXp - player.levelFloorXp)) : 0

  const save = async () => {
    setStatus({ saving: true, error: '', saved: false })
    try {
      await onRename(alias.trim())
      setStatus({ saving: false, error: '', saved: true })
    } catch (error) {
      setStatus({ saving: false, error: error?.message || 'Could not save that name.', saved: false })
    }
  }

  return (
    <BottomSheet label="Your explorer profile" onClose={onClose}>
      <div className="px-4 pb-6 pt-1">
        <div className="flex items-center gap-3">
          <ExplorerAvatar alias={player?.alias} collegeId={player?.collegeId} size={58} me />
          <div className="min-w-0 flex-1">
            <p className="cc-heading truncate text-[22px] text-white">{player?.alias}</p>
            <p className="text-[12px] font-semibold text-[#FFD84D]">Lv {player?.level} · {player?.levelTitle}</p>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-[#FFD84D] to-[#FF916C]" style={{ width: `${progress * 100}%` }} />
            </div>
            <p className="cc-mono mt-1 text-[10px] text-[#A9A2CF]">{player?.xp} / {player?.nextLevelXp} XP</p>
          </div>
          <button type="button" onClick={onClose} className="cc-press flex h-9 w-9 items-center justify-center rounded-full bg-white/10" aria-label="Close profile"><X className="h-4 w-4" /></button>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          {[['👑', player?.ruled, 'Ruled'], ['🛂', player?.discovered, 'Stamps'], ['📍', player?.totalVisits, 'Visits']].map(([icon, value, label]) => (
            <div key={label} className="rounded-2xl bg-white/[0.05] py-3 text-center">
              <p className="text-lg" aria-hidden="true">{icon}</p>
              <p className="cc-heading text-[20px] text-white">{value ?? 0}</p>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#A9A2CF]">{label}</p>
            </div>
          ))}
        </div>
        <label htmlFor="cc-rename" className="mt-5 block text-[11px] font-bold uppercase tracking-wider text-[#A9A2CF]">Explorer name</label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="cc-rename"
            value={alias}
            maxLength={18}
            disabled={locked || status.saving}
            onChange={(event) => setAlias(event.target.value)}
            className="min-w-0 flex-1 rounded-2xl border-2 border-[#16131F] bg-[#FFF8EC] px-3 py-3 text-[15px] font-bold text-[#16131F] outline-none disabled:opacity-60"
          />
          <button
            type="button"
            onClick={save}
            disabled={locked || status.saving || !alias.trim() || alias.trim() === player?.alias}
            className="cc-sticker rounded-2xl bg-[#FFD84D] px-4 text-[14px] font-black text-[#16131F]"
          >
            {status.saving ? '…' : 'Save'}
          </button>
        </div>
        <p className={`mt-1.5 text-[11.5px] ${status.error ? 'text-[#FF9B9B]' : 'text-[#A9A2CF]'}`}>
          {status.error || (status.saved ? 'Saved. You can rename once a day.' : locked ? 'You can rename once a day.' : 'Others see only this name and your college.')}
        </p>
      </div>
    </BottomSheet>
  )
}

export function AliasPicker({ initial, saving, error, onSubmit, submitLabel = 'Start exploring' }) {
  const [alias, setAlias] = useState(initial || suggestAlias())
  return (
    <form
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault()
        if (alias.trim()) onSubmit(alias.trim())
      }}
    >
      <label htmlFor="cc-alias" className="block text-[11px] font-bold uppercase tracking-[0.16em] text-[#C9C2EA]">Your explorer name</label>
      <div className="mt-2 flex gap-2">
        <input
          id="cc-alias"
          value={alias}
          maxLength={18}
          autoComplete="off"
          onChange={(event) => setAlias(event.target.value)}
          className="min-w-0 flex-1 rounded-2xl border-2 border-[#16131F] bg-[#FFF8EC] px-4 py-3.5 text-[17px] font-black text-[#16131F] shadow-[3px_3px_0_#16131F] outline-none"
        />
        <button
          type="button"
          onClick={() => setAlias(suggestAlias())}
          className="cc-sticker flex w-14 items-center justify-center rounded-2xl bg-[#C79BFF] text-[#16131F]"
          aria-label="Suggest another name"
        >
          <Dices className="h-6 w-6" />
        </button>
      </div>
      <p className={`mt-2 min-h-[18px] text-[12px] ${error ? 'font-semibold text-[#FF9B9B]' : 'text-[#B9B2DC]'}`}>
        {error || '🔒 Others see only this name and your college. Never your real name or location.'}
      </p>
      <button
        type="submit"
        disabled={saving || !alias.trim()}
        className="cc-sticker mt-3 w-full rounded-2xl bg-gradient-to-b from-[#FFE38A] to-[#FFC93C] py-4 text-[17px] font-black text-[#16131F]"
      >
        {saving ? 'Saving…' : submitLabel}
      </button>
    </form>
  )
}
