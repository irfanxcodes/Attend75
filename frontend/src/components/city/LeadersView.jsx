import { motion as Motion } from 'framer-motion'
import { TEAM_COLORS, collegeColor } from './cityTheme'
import { CollegeChip, ExplorerAvatar } from './CitySheets'

function CollegeClash({ colleges, myCollegeId }) {
  const left = colleges.find((c) => c.collegeId === 'icfai') || { collegeId: 'icfai', label: 'IBS / ICFAI', ruled: 0 }
  const right = colleges.find((c) => c.collegeId === 'cmr') || { collegeId: 'cmr', label: 'CMR', ruled: 0 }
  const total = left.ruled + right.ruled
  const split = total ? Math.min(90, Math.max(10, (left.ruled / total) * 100)) : 50
  const gap = Math.abs(left.ruled - right.ruled)
  const leader = left.ruled > right.ruled ? left : right
  return (
    <div className="relative overflow-hidden rounded-[26px] border-2 border-[#16131F] bg-gradient-to-br from-[#2A1F5C] to-[#18123A] p-4 shadow-[4px_4px_0_#16131F]">
      <p className="text-center text-[10px] font-black uppercase tracking-[0.3em] text-[#A9A2CF]">College clash</p>
      <div className="mt-3 flex items-end justify-between">
        {[left, right].map((college, index) => (
          <div key={college.collegeId} className={index ? 'text-right' : ''}>
            <p className="cc-heading text-[34px] leading-none" style={{ color: collegeColor(college.collegeId) }}>{college.ruled}</p>
            <p className="mt-1 text-[12px] font-bold text-white">
              {college.label}
              {college.collegeId === myCollegeId ? <span className="ml-1 text-[10px] text-[#FFD84D]">(you)</span> : null}
            </p>
          </div>
        ))}
      </div>
      <div className="relative mt-3 h-4">
        <div className="absolute inset-0 overflow-hidden rounded-full ring-2 ring-[#16131F]">
          <Motion.div
            className="absolute inset-y-0 left-0"
            style={{ background: `linear-gradient(90deg, ${TEAM_COLORS.icfai}, #FFB08F)` }}
            initial={{ width: '50%' }}
            animate={{ width: `${split}%` }}
            transition={{ type: 'spring', stiffness: 90, damping: 16 }}
          />
          <Motion.div
            className="absolute inset-y-0 right-0"
            style={{ background: `linear-gradient(270deg, ${TEAM_COLORS.cmr}, #9AEEFF)` }}
            initial={{ width: '50%' }}
            animate={{ width: `${100 - split}%` }}
            transition={{ type: 'spring', stiffness: 90, damping: 16 }}
          />
        </div>
        <Motion.div
          className="absolute top-1/2 -ml-[19px] -mt-[19px]"
          initial={{ left: '50%' }}
          animate={{ left: `${split}%` }}
          transition={{ type: 'spring', stiffness: 90, damping: 16 }}
        >
          <div className="cc-vs">VS</div>
        </Motion.div>
      </div>
      <p className="mt-4 text-center text-[12.5px] font-semibold text-[#E2DCFA]">
        {total === 0 ? 'Every spot is up for grabs. Be the first ruler!' : gap === 0 ? 'Dead even. Every visit counts!' : `${leader.label} leads by ${gap} ${gap === 1 ? 'spot' : 'spots'}`}
      </p>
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
            transition={{ delay: 0.1 + index * 0.08, type: 'spring', stiffness: 260, damping: 20 }}
          >
            <ExplorerAvatar alias={row.alias} collegeId={row.collegeId} me={row.isMe} size={first ? 58 : 46} crown={first} />
            <p className="mt-2 max-w-full truncate text-[12px] font-bold text-white">{row.isMe ? 'You' : row.alias}</p>
            <CollegeChip collegeId={row.collegeId} />
            <div
              className="mt-2 flex w-full flex-col items-center justify-start rounded-t-2xl border-2 border-b-0 border-[#16131F] pt-2"
              style={{
                height: heights[index],
                background: first ? 'linear-gradient(180deg, #FFE38A, #E9A93A)' : index === 0 ? 'linear-gradient(180deg, #E6E2F5, #A9A2CF)' : 'linear-gradient(180deg, #F2B98C, #C47A45)',
              }}
            >
              <span className="cc-heading text-[22px] leading-none text-[#16131F]">{row.rank}</span>
              <span className="mt-1 text-[11px] font-black text-[#16131F]">👑 {row.ruled}</span>
            </div>
          </Motion.div>
        )
      })}
    </div>
  )
}

function Row({ row }) {
  return (
    <li className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ${row.isMe ? 'bg-[#FFD84D]/12 ring-1 ring-[#FFD84D]/40' : 'bg-white/[0.05]'}`}>
      <span className="cc-mono w-6 text-center text-[13px] font-bold text-[#A9A2CF]">{row.rank}</span>
      <ExplorerAvatar alias={row.alias} collegeId={row.collegeId} me={row.isMe} size={34} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[13.5px] font-bold text-white">{row.isMe ? `${row.alias} (you)` : row.alias}</span>
          <CollegeChip collegeId={row.collegeId} />
        </div>
        <p className="cc-mono text-[10.5px] text-[#A9A2CF]">Lv {row.level} · {row.xp} XP</p>
      </div>
      <span className="cc-heading text-[16px] text-white">👑 {row.ruled}</span>
    </li>
  )
}

export default function LeadersView({ leaderboard, player, myCollegeId, places, onOpenPlace }) {
  const rows = leaderboard.players
  const contested = [...places]
    .filter((place) => place.contenders > 1)
    .sort((a, b) => b.contenders - a.contenders || (b.ruler?.visits || 0) - (a.ruler?.visits || 0))
    .slice(0, 4)
  const me = leaderboard.me
  const meInList = rows.some((row) => row.isMe)

  return (
    <div className="cc-scroll absolute inset-0 overflow-y-auto px-4 pb-[calc(110px+var(--cc-safe-bottom))] pt-[calc(118px+var(--cc-safe-top))]">
      <CollegeClash colleges={leaderboard.colleges} myCollegeId={myCollegeId} />

      <div className="mt-6 flex items-end justify-between">
        <h3 className="cc-heading text-[18px] text-white">Top explorers</h3>
        <span className="text-[11px] text-[#A9A2CF]">{leaderboard.totalExplorers} {leaderboard.totalExplorers === 1 ? 'explorer' : 'explorers'}</span>
      </div>

      {rows.length ? (
        <>
          <Podium rows={rows} />
          <ol className="mt-3 space-y-1.5">
            {rows.slice(3).map((row) => <Row key={`${row.alias}-${row.rank}`} row={row} />)}
          </ol>
          {me && !meInList ? (
            <div className="mt-3">
              <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.2em] text-[#A9A2CF]">Your rank</p>
              <ol><Row row={me} /></ol>
            </div>
          ) : null}
        </>
      ) : (
        <div className="mt-4 rounded-3xl border border-dashed border-white/20 bg-white/[0.04] px-5 py-8 text-center">
          <p className="text-[38px]" aria-hidden="true">🏙️</p>
          <p className="cc-heading mt-2 text-[17px] text-white">The city has no rulers yet</p>
          <p className="mt-1 text-[12.5px] text-[#B9B2DC]">Check in anywhere to claim the first throne{player ? '' : ' after you pick an explorer name'}.</p>
        </div>
      )}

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
