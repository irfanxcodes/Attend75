import { useState } from 'react'
import { AnimatePresence, motion as Motion } from 'framer-motion'
import { TEAM_COLORS, collegeColor } from './cityTheme'
import { CollegeChip, ExplorerAvatar } from './CitySheets'

const COLLEGES = [
  { id: 'icfai', label: 'IBS / ICFAI', icon: '🎓' },
  { id: 'cmr', label: 'CMR', icon: '⚙️' },
]

function lean(first, second) {
  if (!second) return 'open'
  if (first.ruled !== second.ruled) return 'spots'
  if (first.xp !== second.xp) return 'xp'
  return 'tie'
}

/** A tug-of-war between a college's top two explorers, pulled by spots ruled. */
function Rivalry({ board, accent }) {
  const [first, second] = board.players
  if (!first) {
    return (
      <div className="rounded-[26px] border border-dashed border-white/20 bg-white/[0.04] px-5 py-7 text-center">
        <p className="text-[34px]" aria-hidden="true">🪢</p>
        <p className="cc-heading mt-2 text-[16px] text-white">No {board.label} explorers yet</p>
        <p className="mt-1 text-[12.5px] text-[#B9B2DC]">The first two to rule a spot start the rivalry.</p>
      </div>
    )
  }
  const kind = lean(first, second)
  const firstScore = kind === 'xp' ? first.xp : first.ruled
  const secondScore = second ? (kind === 'xp' ? second.xp : second.ruled) : 0
  const total = firstScore + secondScore
  // The knot moves toward the leader; it never fully leaves the rope.
  const knot = !second ? 22 : total === 0 ? 50 : Math.max(16, Math.min(84, 100 - (firstScore / total) * 100))
  const gap = kind === 'xp' ? first.xp - second.xp : first.ruled - (second?.ruled || 0)
  const caption = kind === 'open'
    ? `${first.isMe ? 'You hold' : `${first.alias} holds`} #1. The #2 seat is open.`
    : kind === 'tie'
      ? 'Dead even. The next visit decides it!'
      : kind === 'xp'
        ? `Tied on spots. ${first.isMe ? 'You lead' : `${first.alias} leads`} by ${gap} XP.`
        : `${first.isMe ? 'You lead' : `${first.alias} leads`} by ${gap} ${gap === 1 ? 'spot' : 'spots'}.`

  return (
    <div className="relative overflow-hidden rounded-[26px] border-2 border-[#16131F] p-4 shadow-[4px_4px_0_#16131F]" style={{ background: 'linear-gradient(150deg, #2B1F60 0%, #19123E 70%)' }}>
      <div aria-hidden="true" className="pointer-events-none absolute -left-10 -top-12 h-40 w-40 rounded-full blur-3xl" style={{ background: `${accent}33` }} />
      <p className="text-center text-[10px] font-black uppercase tracking-[0.3em] text-[#A9A2CF]">Top rivalry · {board.label}</p>
      <div className="mt-4 flex items-start justify-between gap-3">
        {[first, second].map((person, index) => (
          <Motion.div
            key={index}
            className={`flex w-[42%] flex-col ${index ? 'items-end text-right' : 'items-start text-left'}`}
            animate={{ rotate: index ? [3, -1, 3] : [-3, 1, -3] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
          >
            {person ? (
              <>
                <ExplorerAvatar alias={person.alias} collegeId={person.collegeId} me={person.isMe} size={index ? 46 : 54} crown={!index} />
                <p className="mt-2 max-w-full truncate text-[13px] font-black text-white">{person.isMe ? 'You' : person.alias}</p>
                <p className="cc-heading text-[22px] leading-none" style={{ color: index ? '#E2DCFA' : TEAM_COLORS.me }}>👑 {person.ruled}</p>
                <p className="cc-mono mt-0.5 text-[10px] text-[#A9A2CF]">{person.xp} XP · Lv {person.level}</p>
              </>
            ) : (
              <>
                <span className="flex h-[46px] w-[46px] items-center justify-center rounded-full border-2 border-dashed border-white/30 text-white/50" aria-hidden="true">?</span>
                <p className="mt-2 text-[13px] font-black text-white/60">Open seat</p>
                <p className="text-[11px] text-[#A9A2CF]">Rule a spot to claim #2</p>
              </>
            )}
          </Motion.div>
        ))}
      </div>

      <div className="relative mt-5 h-8" role="img" aria-label={caption}>
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-1/2 h-[7px] -translate-y-1/2 rounded-full border border-[#16131F]"
          style={{ background: 'repeating-linear-gradient(115deg, #E8C98A 0 7px, #B98A4A 7px 12px)' }}
        />
        <Motion.div
          aria-hidden="true"
          className="absolute inset-y-0 left-0 rounded-l-full"
          style={{ background: `linear-gradient(90deg, ${accent}00, ${accent}40)` }}
          initial={{ width: '50%' }}
          animate={{ width: `${knot}%` }}
          transition={{ type: 'spring', stiffness: 70, damping: 12 }}
        />
        <Motion.div
          className="absolute top-1/2 -ml-[17px] -mt-[17px]"
          initial={{ left: '50%' }}
          animate={{ left: `${knot}%` }}
          transition={{ type: 'spring', stiffness: 70, damping: 12 }}
        >
          <Motion.div
            className="flex h-[34px] w-[34px] items-center justify-center rounded-full border-[2.5px] border-[#16131F] text-[16px]"
            style={{ background: `radial-gradient(circle at 35% 30%, #fff, ${accent})`, boxShadow: `2px 2px 0 #16131F, 0 0 18px ${accent}aa` }}
            animate={{ x: [-3, 3, -3] }}
            transition={{ duration: 0.9, repeat: Infinity, ease: 'easeInOut' }}
          >
            🪢
          </Motion.div>
        </Motion.div>
      </div>
      <p className="mt-3 text-center text-[12.5px] font-bold text-[#E2DCFA]">{caption}</p>
    </div>
  )
}

function Podium({ rows }) {
  const order = [rows[1], rows[0], rows[2]]
  const heights = [74, 98, 58]
  return (
    <div className="mt-5 flex items-end justify-center gap-2.5">
      {order.map((row, index) => {
        if (!row) return <div key={index} className="w-[30%]" />
        const first = index === 1
        return (
          <Motion.div
            key={`${row.alias}-${row.rank}`}
            className="flex w-[30%] flex-col items-center"
            initial={{ y: 30, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.15 + index * 0.08, type: 'spring', stiffness: 260, damping: 20 }}
          >
            <ExplorerAvatar alias={row.alias} collegeId={row.collegeId} me={row.isMe} size={first ? 58 : 46} crown={first} />
            <p className="mt-2 max-w-full truncate text-[12px] font-bold text-white">{row.isMe ? 'You' : row.alias}</p>
            <CollegeChip collegeId={row.collegeId} />
            <Motion.div
              className="mt-2 flex w-full flex-col items-center justify-start rounded-t-2xl border-2 border-b-0 border-[#16131F] pt-2"
              style={{
                background: first ? 'linear-gradient(180deg, #FFE38A, #E9A93A)' : index === 0 ? 'linear-gradient(180deg, #E6E2F5, #A9A2CF)' : 'linear-gradient(180deg, #F2B98C, #C47A45)',
              }}
              initial={{ height: 0 }}
              animate={{ height: heights[index] }}
              transition={{ delay: 0.25 + index * 0.08, type: 'spring', stiffness: 160, damping: 18 }}
            >
              <span className="cc-heading text-[22px] leading-none text-[#16131F]">{row.rank}</span>
              <span className="mt-1 text-[11px] font-black text-[#16131F]">👑 {row.ruled}</span>
            </Motion.div>
          </Motion.div>
        )
      })}
    </div>
  )
}

function Row({ row, index }) {
  return (
    <Motion.li
      className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ${row.isMe ? 'bg-[#FFD84D]/12 ring-1 ring-[#FFD84D]/40' : 'bg-white/[0.05]'}`}
      initial={{ x: 24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      transition={{ delay: 0.3 + index * 0.04 }}
    >
      <span className="cc-mono w-6 text-center text-[13px] font-bold text-[#A9A2CF]">{row.rank}</span>
      <ExplorerAvatar alias={row.alias} collegeId={row.collegeId} me={row.isMe} size={34} />
      <div className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-bold text-white">{row.isMe ? `${row.alias} (you)` : row.alias}</span>
        <p className="cc-mono text-[10.5px] text-[#A9A2CF]">Lv {row.level} · {row.xp} XP</p>
      </div>
      <span className="cc-heading text-[16px] text-white">👑 {row.ruled}</span>
    </Motion.li>
  )
}

export default function LeadersView({ leaderboard, myCollegeId, places, onOpenPlace }) {
  const [collegeId, setCollegeId] = useState(myCollegeId === 'cmr' ? 'cmr' : 'icfai')
  const board = leaderboard.byCollege?.[collegeId] || { collegeId, label: COLLEGES.find((c) => c.id === collegeId)?.label, players: [], me: null, totalExplorers: 0, ruled: 0 }
  const accent = collegeColor(collegeId)
  const rows = board.players
  const meInList = rows.some((row) => row.isMe)
  const contested = [...places]
    .filter((place) => place.contenders > 1)
    .sort((a, b) => b.contenders - a.contenders || (b.ruler?.visits || 0) - (a.ruler?.visits || 0))
    .slice(0, 4)

  return (
    <div className="cc-scroll absolute inset-0 overflow-y-auto px-4 pb-[calc(110px+var(--cc-safe-bottom))] pt-[calc(118px+var(--cc-safe-top))]">
      <div className="cc-glass relative mx-auto flex max-w-sm rounded-full p-1" role="tablist" aria-label="Choose a college">
        <span
          aria-hidden="true"
          className="absolute bottom-1 left-1 top-1 rounded-full transition-transform duration-300 ease-[cubic-bezier(.34,1.4,.64,1)]"
          style={{
            width: 'calc((100% - 8px) / 2)',
            transform: `translateX(${collegeId === 'cmr' ? 100 : 0}%)`,
            background: `linear-gradient(180deg, ${accent}, ${accent}bb)`,
            boxShadow: `0 0 16px ${accent}88`,
          }}
        />
        {COLLEGES.map((college) => (
          <button
            key={college.id}
            type="button"
            role="tab"
            aria-selected={collegeId === college.id}
            onClick={() => setCollegeId(college.id)}
            className={`relative flex flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-[13px] font-black transition-colors ${collegeId === college.id ? 'text-[#16131F]' : 'text-[#D8D2F2]'}`}
          >
            <span aria-hidden="true">{college.icon}</span>
            {college.label}
            {college.id === myCollegeId ? <span className="text-[9px] opacity-70">(you)</span> : null}
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        <Motion.div
          key={collegeId}
          initial={{ opacity: 0, x: collegeId === 'cmr' ? 30 : -30 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: collegeId === 'cmr' ? -30 : 30, transition: { duration: 0.15 } }}
          transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        >
          <div className="mt-4"><Rivalry board={board} accent={accent} /></div>

          <div className="mt-6 flex items-end justify-between">
            <h3 className="cc-heading text-[18px] text-white">{board.label} explorers</h3>
            <span className="text-[11px] text-[#A9A2CF]">{board.totalExplorers} {board.totalExplorers === 1 ? 'explorer' : 'explorers'} · 👑 {board.ruled}</span>
          </div>

          {rows.length ? (
            <>
              <Podium rows={rows} />
              <ol className="mt-3 space-y-1.5">
                {rows.slice(3).map((row, index) => <Row key={`${row.alias}-${row.rank}`} row={row} index={index} />)}
              </ol>
              {board.me && !meInList ? (
                <div className="mt-3">
                  <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.2em] text-[#A9A2CF]">Your rank</p>
                  <ol><Row row={board.me} index={0} /></ol>
                </div>
              ) : null}
            </>
          ) : (
            <div className="mt-4 rounded-3xl border border-dashed border-white/20 bg-white/[0.04] px-5 py-8 text-center">
              <p className="text-[38px]" aria-hidden="true">🏙️</p>
              <p className="cc-heading mt-2 text-[17px] text-white">No rulers here yet</p>
              <p className="mt-1 text-[12.5px] text-[#B9B2DC]">Check in anywhere to claim the first throne.</p>
            </div>
          )}
        </Motion.div>
      </AnimatePresence>

      {contested.length ? (
        <section className="mt-6">
          <h3 className="cc-heading text-[18px] text-white">🔥 Hot spots</h3>
          <p className="text-[11.5px] text-[#A9A2CF]">The most fought-over places right now.</p>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            {contested.map((place) => (
              <button
                key={place.id}
                type="button"
                onClick={() => onOpenPlace(place.id)}
                className="cc-press rounded-2xl bg-white/[0.06] p-3 text-left ring-1 ring-white/10"
              >
                <p className="text-[26px] leading-none" aria-hidden="true">{place.emoji}</p>
                <p className="cc-heading mt-1.5 truncate text-[13px] text-white">{place.name}</p>
                <p className="mt-0.5 truncate text-[11px] text-[#B9B2DC]">👑 {place.ruler?.isMe ? 'You' : place.ruler?.alias} · {place.contenders} fighting</p>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <p className="mt-6 text-center text-[11px] leading-relaxed text-[#8F88B8]">
        Names are explorer aliases, never real names. Check-ins show up for others about an hour later.
      </p>
    </div>
  )
}
