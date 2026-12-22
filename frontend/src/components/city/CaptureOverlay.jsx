import { useEffect, useMemo } from 'react'
import { motion as Motion, useReducedMotion } from 'framer-motion'
import { CATEGORY_META, TEAM_COLORS, seeded } from './cityTheme'
import { CollegeChip } from './CitySheets'
import CountUp from './CountUp'

const CONFETTI_COLORS = ['#FFD84D', '#FF916C', '#4EF0A0', '#38D9FF', '#C79BFF', '#FF7D93', '#FFFFFF']
const GOLD_SPARKS = ['#FFF6D0', '#FFD84D', '#FFB347', '#FFFFFF']
// Seconds until the crown lands on the takeover medallion and the stamp hits the page.
const CROWN_IMPACT = 0.5
const STAMP_IMPACT = 0.42

function Confetti({ count = 46, delay = 0 }) {
  const pieces = useMemo(
    () => Array.from({ length: count }, (_, index) => ({
      left: `${seeded(index, 1) * 100}%`,
      background: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
      '--cc-drift': `${(seeded(index, 2) - 0.5) * 220}px`,
      '--cc-spin': `${360 + seeded(index, 3) * 900}deg`,
      '--cc-fall': `${2.2 + seeded(index, 4) * 1.6}s`,
      '--cc-wait': `${delay + seeded(index, 5) * 0.5}s`,
      width: `${6 + seeded(index, 6) * 6}px`,
      height: `${9 + seeded(index, 7) * 8}px`,
    })),
    [count, delay],
  )
  return (
    <div className="cc-confetti" aria-hidden="true">
      {pieces.map((style, index) => <i key={index} style={style} />)}
    </div>
  )
}

/** A short burst of light on impact. Skipped for people who ask for reduced motion. */
function Flash({ delay = 0, color = '255,246,208', strength = 0.9 }) {
  return (
    <Motion.div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10"
      style={{ background: `radial-gradient(circle at 50% 42%, rgba(${color},${strength}) 0%, rgba(${color},${strength * 0.35}) 38%, transparent 72%)` }}
      initial={{ opacity: 0 }}
      animate={{ opacity: [0, 1, 0] }}
      transition={{ delay, duration: 0.6, times: [0, 0.12, 1], ease: 'easeOut' }}
    />
  )
}

/** Sparks that shoot out of the centre of the parent and fade. */
function Burst({ count = 18, colors = GOLD_SPARKS, delay = 0, distance = 150 }) {
  const sparks = useMemo(
    () => Array.from({ length: count }, (_, index) => {
      const angle = (index / count) * Math.PI * 2 + (seeded(index, 21) - 0.5) * 0.5
      const reach = distance * (0.65 + seeded(index, 22) * 0.55)
      return {
        '--x': `${Math.round(Math.cos(angle) * reach)}px`,
        '--y': `${Math.round(Math.sin(angle) * reach)}px`,
        '--s': `${Math.round(6 + seeded(index, 23) * 9)}px`,
        '--delay': `${Math.round(delay * 1000 + seeded(index, 24) * 90)}ms`,
        background: colors[index % colors.length],
      }
    }),
    [colors, count, delay, distance],
  )
  return (
    <span className="cc-burst" aria-hidden="true">
      {sparks.map((style, index) => <i key={index} style={style} data-shape={index % 3 === 0 ? 'star' : 'dot'} />)}
    </span>
  )
}

/** Big headline whose letters drop in one by one. Screen readers get the whole word. */
function PopTitle({ text, delay = 0, className = '' }) {
  return (
    <h2 className={`relative leading-none ${className}`}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="cc-title-letters">
        {[...text].map((char, index) => (
          <Motion.span
            key={index}
            initial={{ y: -46, scale: 2.1, opacity: 0, rotate: (seeded(index, 31) - 0.5) * 50 }}
            animate={{ y: 0, scale: 1, opacity: 1, rotate: 0 }}
            transition={{
              delay: delay + index * 0.035,
              type: 'spring',
              stiffness: 520,
              damping: 15,
              opacity: { delay: delay + index * 0.035, duration: 0.12 },
            }}
          >
            {char === ' ' ? '\u00A0' : char}
          </Motion.span>
        ))}
      </span>
    </h2>
  )
}

function Rewards({ result, levelUp, delay = 0.55 }) {
  return (
    <div className="mt-4 flex flex-col items-center gap-2">
      <Motion.div
        className="cc-mono rounded-full border-2 border-[#16131F] bg-[#16131F] px-4 py-1.5 text-[18px] font-bold text-[#FFD84D] shadow-[3px_3px_0_#FFD84D55]"
        initial={{ scale: 0.4, opacity: 0, y: 10 }}
        animate={{ scale: [0.4, 1.18, 1], opacity: 1, y: 0 }}
        transition={{ delay, duration: 0.5, times: [0, 0.6, 1], ease: 'easeOut' }}
      >
        +<CountUp value={result.xpGained} delay={(delay + 0.1) * 1000} /> XP
      </Motion.div>
      {levelUp ? (
        <Motion.p
          className="cc-levelup rounded-full border-2 border-[#16131F] bg-[#C79BFF] px-3 py-1 text-[12px] font-black text-[#16131F]"
          initial={{ y: 14, opacity: 0, scale: 0.6, rotate: -6 }}
          animate={{ y: 0, opacity: 1, scale: 1, rotate: 0 }}
          transition={{ delay: delay + 0.35, type: 'spring', stiffness: 420, damping: 13 }}
        >
          ⬆ Level {levelUp.level} · {levelUp.levelTitle}
        </Motion.p>
      ) : null}
      {result.questsCompleted.map((quest, index) => (
        <Motion.p
          key={quest.id}
          className="rounded-full bg-[#4EF0A0]/15 px-3 py-1 text-[12px] font-bold text-[#BFFFDF] ring-1 ring-[#4EF0A0]/40"
          initial={{ x: -24, opacity: 0, scale: 0.9 }}
          animate={{ x: 0, opacity: 1, scale: 1 }}
          transition={{ delay: delay + 0.45 + index * 0.12, type: 'spring', stiffness: 420, damping: 22 }}
        >
          🎯 Quest done: {quest.title} +{quest.xp}
        </Motion.p>
      ))}
    </div>
  )
}

const SHAKE = (strength) => ({
  x: [0, -strength, strength * 0.9, -strength * 0.6, strength * 0.3, 0],
  y: [0, strength * 0.6, -strength * 0.5, strength * 0.3, -strength * 0.1, 0],
})

function Takeover({ place, result, levelUp, reduce, onClose }) {
  const before = result.rulerBefore
  return (
    <>
      <Motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        initial={{ opacity: 0, scale: 0.5 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: CROWN_IMPACT - 0.05, type: 'spring', stiffness: 160, damping: 16 }}
      >
        <div className="cc-rays" />
      </Motion.div>
      <Confetti delay={CROWN_IMPACT} />
      {reduce ? null : <Flash strength={0.45} />}
      {reduce ? null : <Flash delay={CROWN_IMPACT} />}
      <Motion.div
        className="relative flex flex-col items-center px-6 text-center"
        animate={SHAKE(10)}
        transition={{ delay: CROWN_IMPACT, duration: 0.42, ease: 'easeOut' }}
      >
        <div className="relative flex h-[170px] w-[170px] items-center justify-center">
          <Burst delay={CROWN_IMPACT} />
          {[0, 1, 2].map((ring) => (
            <Motion.span
              key={ring}
              aria-hidden="true"
              className="absolute inset-0 rounded-full border-4 border-[#FFD84D]"
              initial={{ scale: 0.2, opacity: 0 }}
              animate={{ scale: [0.2, 1.9], opacity: [0.95, 0] }}
              transition={{ delay: CROWN_IMPACT + ring * 0.16, duration: 1.2, ease: 'easeOut' }}
            />
          ))}
          <Motion.div
            className="flex h-[124px] w-[124px] items-center justify-center rounded-full border-[3px] border-[#16131F] text-[62px]"
            style={{ background: 'radial-gradient(circle at 32% 28%, #FFF6D0, #FFD84D 55%, #F29A2E)', boxShadow: '4px 4px 0 #16131F, 0 0 60px rgba(255,216,77,.7)' }}
            initial={{ scale: 0.3, rotate: -20, opacity: 0 }}
            // Pops in, then squashes when the crown lands on it.
            animate={{ scale: [0.3, 1.1, 1, 1, 0.86, 1.07, 1], rotate: [-20, 6, 0, 0, 0, 0, 0], opacity: [0, 1, 1, 1, 1, 1, 1] }}
            transition={{ duration: 0.95, times: [0, 0.22, 0.36, 0.52, 0.6, 0.76, 1], ease: 'easeOut' }}
          >
            <span aria-hidden="true">{place.emoji}</span>
          </Motion.div>
          <Motion.span
            aria-hidden="true"
            className="absolute -top-2 text-[54px] drop-shadow-[0_4px_0_rgba(22,19,31,.8)]"
            initial={{ y: -260, rotate: -30, opacity: 0 }}
            animate={{ y: [-260, 0, -18, 0], rotate: [-30, 0, 8, 0], opacity: [0, 1, 1, 1] }}
            transition={{ delay: 0.2, duration: 0.55, times: [0, 0.55, 0.78, 1], ease: ['easeIn', 'easeOut', 'easeIn'] }}
          >
            👑
          </Motion.span>
        </div>
        <PopTitle text="THRONE TAKEN!" delay={CROWN_IMPACT - 0.05} className="mt-3 text-[38px]" />
        <Motion.p
          className="cc-heading mt-2 text-[17px] text-white"
          initial={{ y: 10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: CROWN_IMPACT + 0.35 }}
        >
          You now rule {place.name}
        </Motion.p>
        <Motion.div
          className="mt-3 rounded-2xl bg-white/[0.08] px-4 py-2.5 ring-1 ring-white/15"
          initial={{ y: 14, opacity: 0, scale: 0.94 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          transition={{ delay: CROWN_IMPACT + 0.45, type: 'spring', stiffness: 380, damping: 24 }}
        >
          {before ? (
            <p className="flex flex-wrap items-center justify-center gap-1.5 text-[13px] text-[#E2DCFA]">
              Dethroned <b className="cc-strike text-white">{before.alias}</b> <CollegeChip collegeId={before.collegeId} />
              <span className="text-[#B9B2DC]">· {before.visits} {before.visits === 1 ? 'visit' : 'visits'}</span>
            </p>
          ) : (
            <p className="text-[13px] font-bold text-[#FFE9A3]">You&apos;re the first ruler ever! 🎉</p>
          )}
          <p className="mt-0.5 text-[11.5px] text-[#B9B2DC]">You hold it with {result.myVisits} {result.myVisits === 1 ? 'visit' : 'visits'}. It&apos;s yours until someone out-visits you.</p>
        </Motion.div>
        <Rewards result={result} levelUp={levelUp} delay={CROWN_IMPACT + 0.25} />
        <Motion.button
          type="button"
          onClick={onClose}
          className="cc-sticker mt-6 w-full max-w-xs rounded-2xl bg-gradient-to-b from-[#FFE38A] to-[#FFC93C] py-4 text-[17px] font-black text-[#16131F]"
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 1.15, type: 'spring', stiffness: 380, damping: 22 }}
        >
          Long live the ruler 👑
        </Motion.button>
      </Motion.div>
    </>
  )
}

function Discovery({ place, result, levelUp, reduce, onClose }) {
  const meta = CATEGORY_META[place.category] || CATEGORY_META.fun
  const day = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }).toUpperCase()
  const sparks = useMemo(() => [meta.from, meta.to, '#FFF8EC', '#FFD84D'], [meta])
  return (
    <>
      <Confetti count={26} delay={STAMP_IMPACT} />
      {reduce ? null : <Flash delay={STAMP_IMPACT} color="255,248,236" strength={0.6} />}
      <Motion.div
        className="relative flex flex-col items-center px-6 text-center"
        animate={SHAKE(7)}
        transition={{ delay: STAMP_IMPACT, duration: 0.36, ease: 'easeOut' }}
      >
        <div className="relative">
          <span className="cc-splash" style={{ '--ink': meta.to }} aria-hidden="true" />
          <Burst colors={sparks} delay={STAMP_IMPACT} distance={135} count={14} />
          <div
            className="cc-stamp-slam relative flex h-[168px] w-[168px] flex-col items-center justify-center rounded-full border-[5px] border-dashed text-[#16131F]"
            style={{ borderColor: meta.to, background: `radial-gradient(circle, #FFF8EC 58%, ${meta.from} 100%)`, boxShadow: '0 18px 40px rgba(0,0,0,.45)' }}
          >
            <span className="text-[10px] font-black tracking-[0.3em]" style={{ color: meta.to }}>VISITED</span>
            <span className="text-[60px] leading-none" aria-hidden="true">{place.emoji}</span>
            <span className="cc-mono mt-1 text-[11px] font-bold">{day}</span>
          </div>
        </div>
        <PopTitle text="NEW STAMP!" delay={STAMP_IMPACT + 0.05} className="mt-5 text-[36px]" />
        <Motion.p
          className="cc-heading mt-2 text-[17px] text-white"
          initial={{ y: 10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: STAMP_IMPACT + 0.3 }}
        >
          {place.name} is in your passport
        </Motion.p>
        {result.visitsToTakeOver ? (
          <Motion.p
            className="mt-2 text-[13px] text-[#E2DCFA]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: STAMP_IMPACT + 0.45 }}
          >
            ⚔️ {result.rulerAfter?.alias} rules here. {result.visitsToTakeOver} more {result.visitsToTakeOver === 1 ? 'visit' : 'visits'} to take over.
          </Motion.p>
        ) : null}
        <Rewards result={result} levelUp={levelUp} delay={STAMP_IMPACT + 0.2} />
        <Motion.button
          type="button"
          onClick={onClose}
          className="cc-sticker mt-6 w-full max-w-xs rounded-2xl bg-[#FFF8EC] py-4 text-[17px] font-black text-[#16131F]"
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.95, type: 'spring', stiffness: 380, damping: 22 }}
        >
          Nice!
        </Motion.button>
      </Motion.div>
    </>
  )
}

function RepeatVisit({ place, result, levelUp, onClose }) {
  useEffect(() => {
    if (levelUp || result.questsCompleted.length) return undefined
    const timer = setTimeout(onClose, 3400)
    return () => clearTimeout(timer)
  }, [levelUp, onClose, result.questsCompleted.length])
  const iRule = result.rulerAfter?.isMe
  // Visits needed in total to take the throne: one more than the ruler has.
  const goal = iRule ? 0 : result.myVisits + Math.max(1, result.visitsToTakeOver || 1)
  return (
    <Motion.div
      className="cc-glass relative mx-5 w-full max-w-sm rounded-3xl p-5 text-center"
      initial={{ y: 80, scale: 0.85, opacity: 0, rotate: -3 }}
      animate={{ y: 0, scale: 1, opacity: 1, rotate: 0 }}
      transition={{ type: 'spring', stiffness: 420, damping: 22 }}
    >
      <div className="relative mx-auto w-fit">
        <Burst count={10} delay={0.22} distance={80} />
        <Motion.p
          className="text-[44px] leading-none"
          aria-hidden="true"
          initial={{ scale: 0.3, y: 24 }}
          animate={{ scale: [0.3, 1.3, 1], y: 0 }}
          transition={{ duration: 0.5, times: [0, 0.6, 1], delay: 0.08, ease: 'easeOut' }}
        >
          {place.emoji}
        </Motion.p>
      </div>
      <Motion.p
        className="cc-title mt-2 text-[30px] leading-none"
        initial={{ scale: 1.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ delay: 0.18, type: 'spring', stiffness: 520, damping: 15 }}
      >
        +1 VISIT
      </Motion.p>
      <p className="cc-heading mt-2 text-[15px] text-white">{place.name} · day {result.myVisits}</p>
      {goal ? (
        <div className="mx-auto mt-3 max-w-[240px]">
          <div className="h-2.5 overflow-hidden rounded-full bg-black/35 ring-1 ring-white/10">
            <Motion.div
              className="h-full rounded-full"
              style={{ background: 'linear-gradient(90deg, #FFB347, #FF7D93)', boxShadow: '0 0 12px rgba(255,125,147,.6)' }}
              initial={{ width: `${(Math.max(0, result.myVisits - 1) / goal) * 100}%` }}
              animate={{ width: `${(result.myVisits / goal) * 100}%` }}
              transition={{ delay: 0.45, duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
          <p className="cc-mono mt-1 text-[10.5px] text-[#B9B2DC]">{result.myVisits}/{goal} visits to take the throne</p>
        </div>
      ) : null}
      <Motion.p
        className="mt-1.5 text-[13px] font-semibold"
        style={{ color: iRule ? TEAM_COLORS.me : '#FF9D74' }}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.35 }}
      >
        {iRule
          ? '👑 You still rule here'
          : result.visitsToTakeOver === 1
            ? '🔥 One more visit takes the throne!'
            : `⚔️ ${result.visitsToTakeOver} more visits to take the throne`}
      </Motion.p>
      <Rewards result={result} levelUp={levelUp} delay={0.3} />
      <button type="button" onClick={onClose} className="cc-press mt-4 text-[12px] font-bold text-[#B9B2DC] underline-offset-2 hover:underline">
        Continue
      </button>
    </Motion.div>
  )
}

export default function CaptureOverlay({ celebration, onClose }) {
  const { place, result, levelUp } = celebration
  const reduce = Boolean(useReducedMotion())
  const kind = result.tookOver ? 'takeover' : result.firstVisit ? 'discovery' : 'visit'
  useEffect(() => {
    try {
      navigator.vibrate?.(kind === 'takeover' ? [40, 60, 40, 60, 160] : kind === 'discovery' ? [30, 50, 90] : 35)
    } catch { /* vibration unsupported */ }
  }, [kind])
  return (
    <Motion.div
      className={`absolute inset-0 z-50 flex items-center justify-center overflow-hidden ${kind === 'visit' ? 'pb-[calc(110px+var(--cc-safe-bottom))]' : ''}`}
      style={{ background: kind === 'visit' ? 'rgba(6,3,26,.35)' : 'radial-gradient(120% 90% at 50% 40%, rgba(58,40,120,.96), rgba(8,5,26,.985))' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      onClick={kind === 'visit' ? onClose : undefined}
      role="alertdialog"
      aria-live="assertive"
      aria-label={kind === 'takeover' ? `Throne taken at ${place.name}` : kind === 'discovery' ? `New stamp: ${place.name}` : `Visit counted at ${place.name}`}
    >
      {kind === 'takeover' ? <Takeover place={place} result={result} levelUp={levelUp} reduce={reduce} onClose={onClose} /> : null}
      {kind === 'discovery' ? <Discovery place={place} result={result} levelUp={levelUp} reduce={reduce} onClose={onClose} /> : null}
      {kind === 'visit' ? <RepeatVisit place={place} result={result} levelUp={levelUp} onClose={onClose} /> : null}
    </Motion.div>
  )
}
