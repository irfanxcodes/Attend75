import { useId, useState } from 'react'
import { AnimatePresence, motion as Motion } from 'framer-motion'
import { ChevronDown, Lock, Target } from 'lucide-react'
import useAnimatedNumber from '../../hooks/useAnimatedNumber'

const PRESETS = [65, 70, 75, 80, 85]
const SLIDER_MIN = 50
const SLIDER_MAX = 100
const SPRING = { type: 'spring', stiffness: 420, damping: 34 }

const toSliderPercent = (value) => ((value - SLIDER_MIN) / (SLIDER_MAX - SLIDER_MIN)) * 100

function vibrate() {
  try {
    navigator.vibrate?.(10)
  } catch {
    // Not supported (iOS) or blocked.
  }
}

/**
 * Target card: one row closed ("Target 75%" · "Can miss 25"). Open, a glass
 * segmented control with a sliding coral thumb, and a custom slider with tick
 * marks, a value bubble and a hatched zone for targets that aren't possible.
 */
function TargetCard({ target, onChange, isAboveTarget, canMiss, toAttend, maxPossible, attached = false }) {
  const [isOpen, setIsOpen] = useState(false)
  const uid = useId().replace(/:/g, '')
  const panelId = `target-panel-${uid}`
  const outcomeValue = isAboveTarget ? Math.max(0, canMiss) : Math.max(0, toAttend)
  const shownOutcome = Math.round(useAnimatedNumber(outcomeValue, { duration: 400, from: outcomeValue }))
  const max = Math.max(0, Math.min(100, maxPossible))
  const isTargetImpossible = target > max

  const pickPreset = (value) => {
    if (value > max || value === target) return
    vibrate()
    onChange(value)
  }

  return (
    <div
      data-walkthrough="target-card"
      className={attached
        // Joined to the bottom of the attendance card: no card of its own, a
        // divider and a slightly darker strip, edge to edge.
        ? 'relative -mx-4 -mb-4 mt-4 overflow-hidden border-t border-white/10 bg-black/[0.12] md:-mx-5 md:-mb-5 md:mt-5'
        : 'a75-card relative overflow-hidden rounded-[18px]'}
    >
      <div aria-hidden="true" className="pointer-events-none absolute -top-16 right-[-20px] h-40 w-40 rounded-full bg-[#FF916C] opacity-25 blur-[50px]" />

      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        aria-controls={panelId}
        className={`a75-press relative flex w-full items-center gap-3 py-3 text-left ${attached ? 'px-4 md:px-5' : 'px-3.5'}`}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FF916C]/[0.18] text-[#FF916C]">
          <Target className="h-[18px] w-[18px]" strokeWidth={2.2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[9px] font-bold uppercase tracking-[0.12em] text-[#CFC5E8]">Target</span>
          <span className="block text-lg font-extrabold leading-tight text-[#F7F4FF] tabular-nums">{target}%</span>
        </span>
        <span className="text-right">
          <span className="block text-[9px] font-bold uppercase tracking-[0.12em] text-[#CFC5E8]">{isAboveTarget ? 'Can miss' : 'To attend'}</span>
          <span className={`block text-lg font-extrabold leading-tight tabular-nums ${isAboveTarget ? 'text-[#4EF0A0]' : 'text-[#FFB23E]'}`}>
            {shownOutcome}
          </span>
        </span>
        <span
          className={`a75-btn flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${
            isOpen ? 'border-transparent bg-[#FF916C] text-[#1D183E]' : 'border-white/15 bg-white/10 text-[#F7F4FF]'
          }`}
        >
          <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`} strokeWidth={2.6} />
        </span>
      </button>

      <AnimatePresence initial={false}>
        {isOpen ? (
          <Motion.div
            id={panelId}
            key="panel"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ height: SPRING, opacity: { duration: 0.18 } }}
            className="relative overflow-hidden"
          >
            <div className={attached ? 'px-4 pb-4 md:px-5 md:pb-5' : 'px-3.5 pb-3.5'}>
              {isTargetImpossible ? (
                <p className="mb-2.5 rounded-lg border border-[#FF5B5B]/30 bg-[#FF5B5B]/10 px-2.5 py-1.5 text-[10px] font-medium text-[#FFD4D4]">
                  Max attainable is {max.toFixed(1)}% even if you attend all remaining classes.
                </p>
              ) : null}

              {/* Segmented presets with a sliding thumb */}
              <div className="relative flex rounded-full bg-black/25 p-1" role="radiogroup" aria-label="Target presets">
                {PRESETS.map((value) => {
                  const isLocked = value > max
                  const isActive = value === target
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      disabled={isLocked}
                      title={isLocked ? `Not possible: max is ${max.toFixed(1)}%` : undefined}
                      onClick={() => pickPreset(value)}
                      className={`a75-btn relative flex flex-1 items-center justify-center gap-1 rounded-full py-1.5 text-[11px] font-bold ${
                        isActive ? 'text-[#1D183E]' : isLocked ? 'cursor-not-allowed text-[#6E6A88]' : 'text-[#D8D4E7]'
                      }`}
                    >
                      {isActive ? (
                        <Motion.span
                          layoutId={`target-thumb-${uid}`}
                          transition={SPRING}
                          className="absolute inset-0 rounded-full bg-[#FF916C] shadow-[0_4px_12px_rgba(255,145,108,0.45)]"
                        />
                      ) : null}
                      {isLocked ? <Lock className="relative h-2.5 w-2.5" strokeWidth={2.6} /> : null}
                      <span className="relative tabular-nums">{value}</span>
                    </button>
                  )
                })}
              </div>

              {/* Custom slider */}
              <div className="relative mt-7 h-5">
                <div className="absolute inset-x-0 top-1.5 h-1.5 overflow-hidden rounded-full bg-black/25">
                  <div className="h-full rounded-full bg-[#FF916C]" style={{ width: `${toSliderPercent(target)}%` }} />
                  {max < SLIDER_MAX ? (
                    <div
                      className="absolute inset-y-0 right-0 bg-[repeating-linear-gradient(135deg,rgba(255,91,91,0.55)_0_3px,transparent_3px_6px)]"
                      style={{ left: `${toSliderPercent(Math.max(SLIDER_MIN, max))}%` }}
                    />
                  ) : null}
                </div>
                {Array.from({ length: 11 }, (_, i) => (
                  <span
                    key={i}
                    aria-hidden="true"
                    className={`absolute top-[14px] w-px bg-white/30 ${i % 2 === 0 ? 'h-1.5' : 'h-1'}`}
                    style={{ left: `${i * 10}%` }}
                  />
                ))}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-[22px] -translate-x-1/2 rounded-md bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-[#1D183E] tabular-nums"
                  style={{ left: `${toSliderPercent(target)}%` }}
                >
                  {target}%
                </span>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 h-[18px] w-[18px] -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_3px_#FF916C,0_3px_8px_rgba(0,0,0,0.3)]"
                  style={{ left: `${toSliderPercent(target)}%`, top: '-3px' }}
                />
                <input
                  type="range"
                  min={SLIDER_MIN}
                  max={SLIDER_MAX}
                  step={1}
                  value={target}
                  onChange={(event) => onChange(Number(event.target.value))}
                  aria-label="Custom target"
                  className="absolute -top-2 left-0 h-8 w-full cursor-pointer opacity-0"
                />
              </div>
              <div className="mt-1 flex justify-between text-[9px] text-[#CFC5E8]">
                <span>{SLIDER_MIN}%</span>
                {max < SLIDER_MAX ? <span className="text-[#FF8A8A]">Max possible {max.toFixed(1)}%</span> : null}
                <span>{SLIDER_MAX}%</span>
              </div>
            </div>
          </Motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

export default TargetCard
