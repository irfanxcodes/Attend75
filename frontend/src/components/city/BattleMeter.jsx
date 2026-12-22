import { motion as Motion } from 'framer-motion'
import { TEAM_COLORS, collegeColor } from './cityTheme'
import { CollegeChip, ExplorerAvatar } from './CitySheets'
import CountUp from './CountUp'

const BAR_SPRING = { type: 'spring', stiffness: 110, damping: 17, delay: 0.32 }

function Side({ name, visits, collegeId, me, crown, align = 'left', label }) {
  return (
    <div className={`flex min-w-0 flex-1 flex-col ${align === 'right' ? 'items-end text-right' : 'items-start text-left'}`}>
      <div className={`flex items-center gap-2 ${align === 'right' ? 'flex-row-reverse' : ''}`}>
        <Motion.span
          initial={{ scale: 0.4, rotate: align === 'right' ? 25 : -25 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 420, damping: 15, delay: 0.18 }}
        >
          <ExplorerAvatar alias={name} collegeId={collegeId} me={me} crown={crown} size={38} />
        </Motion.span>
        <span className="cc-heading text-[26px] leading-none text-white"><CountUp value={visits} duration={700} delay={250} /></span>
      </div>
      <p className="mt-1.5 max-w-full truncate text-[12px] font-bold text-white">{label}</p>
      <div className="mt-0.5">{collegeId ? <CollegeChip collegeId={collegeId} /> : null}</div>
    </div>
  )
}

/**
 * The "throne fight": your visits against the ruler's, as two bars meeting at
 * a VS badge. When you rule, the other side is your closest challenger.
 */
export default function BattleMeter({ place, player }) {
  const ruler = place.ruler
  const myAlias = player?.alias || 'You'
  const myCollege = player?.collegeId
  const iRule = Boolean(ruler?.isMe)
  const rival = iRule ? place.challengers.find((c) => !c.isMe) : ruler
  const mine = place.myVisits
  const theirs = rival?.visits || 0

  if (!ruler) {
    return (
      <div className="relative overflow-hidden rounded-3xl border border-dashed border-white/25 bg-white/[0.04] p-4 text-center">
        <Motion.p
          className="text-[34px] leading-none opacity-80"
          aria-hidden="true"
          animate={{ y: [0, -6, 0], rotate: [-6, 6, -6] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
        >
          👑
        </Motion.p>
        <p className="cc-heading mt-2 text-[17px] text-white">No ruler yet</p>
        <p className="mt-0.5 text-[12.5px] text-[#C9C2EA]">Check in here to become its first ruler.</p>
      </div>
    )
  }

  const total = Math.max(1, mine + theirs)
  const split = theirs === 0 ? 100 : Math.min(88, Math.max(12, (mine / total) * 100))
  const rivalColor = rival ? collegeColor(rival.collegeId) : 'rgba(255,255,255,.2)'
  const needed = iRule ? null : Math.max(1, ruler.visits - mine + 1)
  const lead = iRule ? mine - theirs : 0

  let caption
  if (iRule && !rival) caption = { text: 'You rule here. No challengers yet.', tone: 'gold' }
  else if (iRule && lead === 0) caption = { text: `Tied with ${rival.alias}. Ties keep you on the throne, so visit again to stay ahead.`, tone: 'hot' }
  else if (iRule) caption = { text: `You lead by ${lead} ${lead === 1 ? 'visit' : 'visits'}. Keep visiting to stay ahead.`, tone: 'gold' }
  else if (needed === 1) caption = { text: 'One more visit takes the throne!', tone: 'hot' }
  else caption = { text: `${needed} more visits to take the throne.`, tone: 'plain' }

  return (
    <div className="rounded-3xl bg-gradient-to-b from-white/[0.08] to-white/[0.03] p-4 ring-1 ring-white/10">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#A9A2CF]">The throne</p>
        <p className="text-[10px] font-bold text-[#A9A2CF]">{place.contenders} {place.contenders === 1 ? 'explorer' : 'explorers'}</p>
      </div>
      <div className="mt-3 flex items-start gap-3">
        <Side name={myAlias} visits={mine} collegeId={myCollege} me crown={iRule} label="You" />
        {rival ? (
          <Side
            name={rival.alias}
            visits={theirs}
            collegeId={rival.collegeId}
            crown={!iRule}
            align="right"
            label={rival.alias}
          />
        ) : (
          <div className="flex flex-1 flex-col items-end text-right">
            <span className="flex h-[38px] w-[38px] items-center justify-center rounded-full border-2 border-dashed border-white/25 text-white/40" aria-hidden="true">?</span>
            <p className="mt-1.5 text-[12px] font-bold text-white/60">Open seat</p>
          </div>
        )}
      </div>
      <div className="relative mt-4 h-3.5">
        <div className="absolute inset-0 overflow-hidden rounded-full bg-black/35 ring-1 ring-white/10">
          <Motion.div
            className="absolute inset-y-0 left-0 rounded-l-full"
            style={{ background: `linear-gradient(90deg, ${TEAM_COLORS.me}aa, ${TEAM_COLORS.me})`, boxShadow: `0 0 14px ${TEAM_COLORS.me}88` }}
            initial={{ width: '0%' }}
            animate={{ width: `${split}%` }}
            transition={BAR_SPRING}
          />
          <Motion.div
            className="absolute inset-y-0 right-0 rounded-r-full"
            style={{ background: `linear-gradient(270deg, ${rivalColor}aa, ${rivalColor})` }}
            initial={{ width: '0%' }}
            animate={{ width: `${100 - split}%` }}
            transition={BAR_SPRING}
          />
        </div>
        <Motion.div
          className="absolute top-1/2 -ml-[19px] -mt-[19px]"
          initial={{ left: '50%', scale: 0, rotate: -90 }}
          animate={{ left: `${split}%`, scale: 1, rotate: 0 }}
          transition={{ ...BAR_SPRING, scale: { type: 'spring', stiffness: 500, damping: 13, delay: 0.5 }, rotate: { type: 'spring', stiffness: 300, damping: 14, delay: 0.5 } }}
        >
          <div className="cc-vs">VS</div>
        </Motion.div>
      </div>
      <Motion.p
        className={`mt-5 text-center text-[13px] font-bold ${
          caption.tone === 'hot' ? 'text-[#FF9D74]' : caption.tone === 'gold' ? 'text-[#FFD84D]' : 'text-[#E2DCFA]'
        }`}
        initial={{ opacity: 0, y: 6 }}
        animate={caption.tone === 'hot' ? { opacity: 1, y: 0, scale: [1, 1.05, 1] } : { opacity: 1, y: 0 }}
        transition={caption.tone === 'hot'
          ? { delay: 0.7, scale: { delay: 0.9, duration: 1.1, repeat: Infinity, repeatDelay: 0.6 } }
          : { delay: 0.7 }}
      >
        {caption.tone === 'hot' ? '🔥 ' : caption.tone === 'gold' ? '👑 ' : '⚔️ '}
        {caption.text}
      </Motion.p>
    </div>
  )
}
