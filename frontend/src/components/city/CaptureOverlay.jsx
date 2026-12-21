import { useEffect, useMemo, useState } from 'react'
import { motion as Motion } from 'framer-motion'
import { CATEGORY_META, TEAM_COLORS, seeded } from './cityTheme'
import { CollegeChip } from './CitySheets'

const CONFETTI_COLORS = ['#FFD84D', '#FF916C', '#4EF0A0', '#38D9FF', '#C79BFF', '#FF7D93', '#FFFFFF']

function CountUp({ value, duration = 900 }) {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    let frame = 0
    const start = performance.now()
    const tick = (now) => {
      const progress = Math.min(1, (now - start) / duration)
      setShown(Math.round(value * (1 - (1 - progress) ** 3)))
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [duration, value])
  return shown
}

function Confetti({ count = 46 }) {
  const pieces = useMemo(
    () => Array.from({ length: count }, (_, index) => ({
      left: `${seeded(index, 1) * 100}%`,
      background: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
      '--cc-drift': `${(seeded(index, 2) - 0.5) * 220}px`,
      '--cc-spin': `${360 + seeded(index, 3) * 900}deg`,
      '--cc-fall': `${2.2 + seeded(index, 4) * 1.6}s`,
      '--cc-wait': `${seeded(index, 5) * 0.5}s`,
      width: `${6 + seeded(index, 6) * 6}px`,
      height: `${9 + seeded(index, 7) * 8}px`,
    })),
    [count],
  )
  return (
    <div className="cc-confetti" aria-hidden="true">
      {pieces.map((style, index) => <i key={index} style={style} />)}
    </div>
  )
}

function Rewards({ result, levelUp }) {
  return (
    <div className="mt-4 flex flex-col items-center gap-2">
      <Motion.div
        className="cc-mono rounded-full border-2 border-[#16131F] bg-[#16131F] px-4 py-1.5 text-[18px] font-bold text-[#FFD84D] shadow-[3px_3px_0_#FFD84D55]"
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ delay: 0.55, type: 'spring', stiffness: 420, damping: 16 }}
      >
        +<CountUp value={result.xpGained} /> XP
      </Motion.div>
      {levelUp ? (
        <Motion.p
          className="rounded-full bg-[#C79BFF] px-3 py-1 text-[12px] font-black text-[#16131F]"
          initial={{ y: 10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.9 }}
        >
          ⬆ Level {levelUp.level} · {levelUp.levelTitle}
        </Motion.p>
      ) : null}
      {result.questsCompleted.map((quest, index) => (
        <Motion.p
          key={quest.id}
          className="rounded-full bg-[#4EF0A0]/15 px-3 py-1 text-[12px] font-bold text-[#BFFFDF] ring-1 ring-[#4EF0A0]/40"
          initial={{ y: 10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 1 + index * 0.15 }}
        >
          🎯 Quest done: {quest.title} +{quest.xp}
        </Motion.p>
      ))}
    </div>
  )
}

function Takeover({ place, result, levelUp, onClose }) {
  const before = result.rulerBefore
  return (
    <>
      <div className="cc-rays" aria-hidden="true" />
      <Confetti />
      <div className="relative flex flex-col items-center px-6 text-center">
        <div className="relative flex h-[170px] w-[170px] items-center justify-center">
          {[0, 1, 2].map((ring) => (
            <Motion.span
              key={ring}
              aria-hidden="true"
              className="absolute inset-0 rounded-full border-4 border-[#FFD84D]"
              initial={{ scale: 0.2, opacity: 0.9 }}
              animate={{ scale: 1.7, opacity: 0 }}
              transition={{ delay: 0.35 + ring * 0.18, duration: 1.3, ease: 'easeOut' }}
            />
          ))}
          <Motion.div
            className="flex h-[124px] w-[124px] items-center justify-center rounded-full border-[3px] border-[#16131F] text-[62px]"
            style={{ background: 'radial-gradient(circle at 32% 28%, #FFF6D0, #FFD84D 55%, #F29A2E)', boxShadow: '4px 4px 0 #16131F, 0 0 60px rgba(255,216,77,.7)' }}
            initial={{ scale: 0.3, rotate: -20, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 14 }}
          >
            <span aria-hidden="true">{place.emoji}</span>
          </Motion.div>
          <Motion.span
            aria-hidden="true"
            className="absolute -top-2 text-[54px] drop-shadow-[0_4px_0_rgba(22,19,31,.8)]"
            initial={{ y: -260, rotate: -30, opacity: 0 }}
            animate={{ y: 0, rotate: [0, 12, -6, 0], opacity: 1 }}
            transition={{ delay: 0.25, type: 'spring', stiffness: 300, damping: 12 }}
          >
            👑
          </Motion.span>
        </div>
        <Motion.h2
          className="cc-title mt-3 text-[38px] leading-none"
          initial={{ scale: 1.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.4, type: 'spring', stiffness: 300, damping: 15 }}
        >
          THRONE TAKEN!
        </Motion.h2>
        <p className="cc-heading mt-2 text-[17px] text-white">You now rule {place.name}</p>
        <Motion.div
          className="mt-3 rounded-2xl bg-white/[0.08] px-4 py-2.5 ring-1 ring-white/15"
          initial={{ y: 12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.7 }}
        >
          {before ? (
            <p className="flex flex-wrap items-center justify-center gap-1.5 text-[13px] text-[#E2DCFA]">
              Dethroned <b className="text-white">{before.alias}</b> <CollegeChip collegeId={before.collegeId} />
              <span className="text-[#B9B2DC]">· {before.visits} {before.visits === 1 ? 'visit' : 'visits'}</span>
            </p>
          ) : (
            <p className="text-[13px] font-bold text-[#FFE9A3]">You&apos;re the first ruler ever! 🎉</p>
          )}
          <p className="mt-0.5 text-[11.5px] text-[#B9B2DC]">You hold it with {result.myVisits} {result.myVisits === 1 ? 'visit' : 'visits'}. It&apos;s yours until someone out-visits you.</p>
        </Motion.div>
        <Rewards result={result} levelUp={levelUp} />
        <Motion.button
          type="button"
          onClick={onClose}
          className="cc-sticker mt-6 w-full max-w-xs rounded-2xl bg-gradient-to-b from-[#FFE38A] to-[#FFC93C] py-4 text-[17px] font-black text-[#16131F]"
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 1.1 }}
        >
          Long live the ruler 👑
        </Motion.button>
      </div>
    </>
  )
}

function Discovery({ place, result, levelUp, onClose }) {
  const meta = CATEGORY_META[place.category] || CATEGORY_META.fun
  const day = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }).toUpperCase()
  return (
    <>
      <Confetti count={24} />
      <div className="relative flex flex-col items-center px-6 text-center">
        <div
          className="cc-stamp-slam relative flex h-[168px] w-[168px] flex-col items-center justify-center rounded-full border-[5px] border-dashed text-[#16131F]"
          style={{ borderColor: meta.to, background: `radial-gradient(circle, #FFF8EC 58%, ${meta.from} 100%)`, boxShadow: '0 18px 40px rgba(0,0,0,.45)' }}
        >
          <span className="text-[10px] font-black tracking-[0.3em]" style={{ color: meta.to }}>VISITED</span>
          <span className="text-[60px] leading-none" aria-hidden="true">{place.emoji}</span>
          <span className="cc-mono mt-1 text-[11px] font-bold">{day}</span>
        </div>
        <Motion.h2
          className="cc-title mt-5 text-[36px] leading-none"
          initial={{ y: 16, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.45 }}
        >
          NEW STAMP!
        </Motion.h2>
        <p className="cc-heading mt-2 text-[17px] text-white">{place.name} is in your passport</p>
        {result.visitsToTakeOver ? (
          <p className="mt-2 text-[13px] text-[#E2DCFA]">
            ⚔️ {result.rulerAfter?.alias} rules here. {result.visitsToTakeOver} more {result.visitsToTakeOver === 1 ? 'visit' : 'visits'} to take over.
          </p>
        ) : null}
        <Rewards result={result} levelUp={levelUp} />
        <Motion.button
          type="button"
          onClick={onClose}
          className="cc-sticker mt-6 w-full max-w-xs rounded-2xl bg-[#FFF8EC] py-4 text-[17px] font-black text-[#16131F]"
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.9 }}
        >
          Nice!
        </Motion.button>
      </div>
    </>
  )
}

function RepeatVisit({ place, result, levelUp, onClose }) {
  useEffect(() => {
    if (levelUp || result.questsCompleted.length) return undefined
    const timer = setTimeout(onClose, 3200)
    return () => clearTimeout(timer)
  }, [levelUp, onClose, result.questsCompleted.length])
  const iRule = result.rulerAfter?.isMe
  return (
    <Motion.div
      className="cc-glass relative mx-5 w-full max-w-sm rounded-3xl p-5 text-center"
      initial={{ y: 60, scale: 0.9, opacity: 0 }}
      animate={{ y: 0, scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 380, damping: 24 }}
    >
      <p className="text-[42px] leading-none" aria-hidden="true">{place.emoji}</p>
      <p className="cc-title mt-2 text-[30px] leading-none">+1 VISIT</p>
      <p className="cc-heading mt-2 text-[15px] text-white">{place.name} · day {result.myVisits}</p>
      <p className="mt-1.5 text-[13px] font-semibold" style={{ color: iRule ? TEAM_COLORS.me : '#FF9D74' }}>
        {iRule
          ? '👑 You still rule here'
          : result.visitsToTakeOver === 1
            ? '🔥 One more visit takes the throne!'
            : `⚔️ ${result.visitsToTakeOver} more visits to take the throne`}
      </p>
      <Rewards result={result} levelUp={levelUp} />
      <button type="button" onClick={onClose} className="cc-press mt-4 text-[12px] font-bold text-[#B9B2DC] underline-offset-2 hover:underline">
        Continue
      </button>
    </Motion.div>
  )
}

export default function CaptureOverlay({ celebration, onClose }) {
  const { place, result, levelUp } = celebration
  const kind = result.tookOver ? 'takeover' : result.firstVisit ? 'discovery' : 'visit'
  useEffect(() => {
    try {
      navigator.vibrate?.(kind === 'takeover' ? [40, 60, 40, 60, 160] : kind === 'discovery' ? [30, 50, 90] : 35)
    } catch { /* vibration unsupported */ }
  }, [kind])
  return (
    <Motion.div
      className={`absolute inset-0 z-50 flex items-center justify-center overflow-hidden ${kind === 'visit' ? 'items-end pb-[calc(110px+var(--cc-safe-bottom))]' : ''}`}
      style={{ background: kind === 'visit' ? 'rgba(6,3,26,.35)' : 'radial-gradient(120% 90% at 50% 40%, rgba(58,40,120,.92), rgba(8,5,26,.97))' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      onClick={kind === 'visit' ? onClose : undefined}
      role="alertdialog"
      aria-live="assertive"
      aria-label={kind === 'takeover' ? `Throne taken at ${place.name}` : kind === 'discovery' ? `New stamp: ${place.name}` : `Visit counted at ${place.name}`}
    >
      {kind === 'takeover' ? <Takeover place={place} result={result} levelUp={levelUp} onClose={onClose} /> : null}
      {kind === 'discovery' ? <Discovery place={place} result={result} levelUp={levelUp} onClose={onClose} /> : null}
      {kind === 'visit' ? <RepeatVisit place={place} result={result} levelUp={levelUp} onClose={onClose} /> : null}
    </Motion.div>
  )
}
