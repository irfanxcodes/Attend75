import { useState } from 'react'
import { AnimatePresence, motion as Motion } from 'framer-motion'
import { ChevronDown, Mail } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import GuestLoginPrompt from '../common/GuestLoginPrompt'
import useAppStore from '../../hooks/useAppStore'
import { collegeSupports } from '../../colleges/registry'
import { formatPercentage } from '../../utils/calculations'

const SPRING = { type: 'spring', stiffness: 420, damping: 36 }
const RING_R = 15
const RING_C = 2 * Math.PI * RING_R

const detailVariants = {
  hidden: { opacity: 0, y: 6 },
  show: { opacity: 1, y: 0, transition: { duration: 0.2 } },
}

function MiniRing({ percentage, color }) {
  const p = Math.max(0, Math.min(100, percentage))
  return (
    <div className="relative h-10 w-10 shrink-0">
      <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="18" cy="18" r={RING_R} stroke="rgba(0,0,0,0.25)" strokeWidth="3.5" fill="none" />
        <circle
          cx="18"
          cy="18"
          r={RING_R}
          stroke={color}
          strokeWidth="3.5"
          strokeLinecap="round"
          fill="none"
          strokeDasharray={RING_C}
          strokeDashoffset={RING_C * (1 - p / 100)}
          className="transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[9px] font-extrabold text-[#F7F4FF] tabular-nums">
        {Math.round(p)}%
      </span>
    </div>
  )
}

/**
 * Subject row in the glass style: mini ring, short + full name, the next step
 * on the row, and a round open button. Opening springs the row taller and fades
 * in the stats, a "skip the next one" preview and the Mail faculty button.
 */
function SubjectRow({ subject, selectedTarget, isDemo }) {
  const { state: { session } } = useAppStore()
  const facultyEnabled = collegeSupports(session?.capabilities, 'facultyContacts')
  const [isExpanded, setExpanded] = useState(false)
  const [showGuestPrompt, setShowGuestPrompt] = useState(false)
  const navigate = useNavigate()

  const target = selectedTarget || 75
  const percentage = Number(subject.percentage) || 0
  const color = percentage >= target ? '#4EF0A0' : percentage >= 60 ? '#FFB23E' : '#FF5B5B'
  const statusLabel = percentage >= target ? 'Safe' : percentage >= 65 ? 'Tight' : 'At Risk'
  const shortName = subject.shortName || subject.name || subject.id?.toUpperCase?.() || 'Subject'
  const fullName = subject.name && subject.name !== shortName ? subject.name : ''

  const attended = Number(subject.attendedClasses) || 0
  const conducted = Number(subject.totalClasses) || 0
  // null when the portal has no planned total for this subject yet
  const leftKnown = subject.classesLeft !== null && subject.classesLeft !== undefined
  const left = leftKnown ? Number(subject.classesLeft) || 0 : 0
  const totalSessions = conducted + left
  const ratio = target / 100
  // Consecutive classes needed to reach the target: (a + x) / (c + x) = t
  const toAttend = conducted > 0
    ? Math.max(0, Math.min(leftKnown ? left : Infinity, Math.ceil((ratio * conducted - attended) / (1 - ratio))))
    : 0
  // Classes that can be skipped while still ending the semester at the target
  const canMiss = Math.max(0, Math.floor(attended + left - ratio * totalSessions))
  const maxPossible = subject.maxPossiblePercentage
  const isBelowTarget = percentage < target
  const cannotReach = maxPossible !== null && maxPossible !== undefined && maxPossible < target
  const ifSkipNext = conducted + 1 > 0 ? (attended / (conducted + 1)) * 100 : 0

  const step = cannotReach
    ? { label: `Max ${maxPossible.toFixed(1)}%`, color: '#FF5B5B' }
    : isBelowTarget
      ? { label: `Attend ${toAttend}`, color }
      : { label: `Can miss ${canMiss}`, color: '#4EF0A0' }

  const third = cannotReach
    ? { label: 'Max', value: `${maxPossible.toFixed(1)}%`, color: '#FF5B5B' }
    : canMiss > 0
      ? { label: 'Can miss', value: canMiss, color: '#4EF0A0' }
      : { label: 'To attend', value: toAttend, color: '#FFB23E' }

  return (
    <div
      className={`a75-row rounded-2xl border transition-colors duration-200 ${
        isExpanded ? 'border-[#FF916C]/45' : 'border-white/[0.07]'
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((open) => !open)}
        aria-expanded={isExpanded}
        className="a75-press flex w-full items-center gap-2.5 rounded-2xl px-2.5 py-2 text-left"
      >
        <MiniRing percentage={percentage} color={color} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="text-sm font-extrabold text-[#F7F4FF]">{shortName}</span>
            <span
              className="rounded-full border px-1.5 py-px text-[8px] font-bold uppercase"
              style={{ color, borderColor: `${color}80`, backgroundColor: `${color}1f` }}
            >
              {statusLabel}
            </span>
          </span>
          {fullName ? <span className="block truncate text-[10px] text-[#B7AECF]">{fullName}</span> : null}
        </span>
        <span
          className="shrink-0 rounded-lg px-2 py-1 text-[10px] font-extrabold"
          style={{ color: step.color, backgroundColor: `${step.color}22` }}
        >
          {step.label}
        </span>
        <span
          className={`a75-btn flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${
            isExpanded ? 'border-transparent bg-[#FF916C] text-[#1D183E] shadow-[0_4px_12px_rgba(255,145,108,0.4)]' : 'border-white/15 bg-white/10 text-[#F7F4FF]'
          }`}
        >
          <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-300 ${isExpanded ? 'rotate-180' : ''}`} strokeWidth={2.6} />
        </span>
      </button>

      <AnimatePresence initial={false}>
        {isExpanded ? (
          <Motion.div
            key="details"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ height: SPRING, opacity: { duration: 0.15 } }}
            className="overflow-hidden"
          >
            <Motion.div
              className="px-2.5 pb-2.5"
              initial="hidden"
              animate="show"
              variants={{ show: { transition: { staggerChildren: 0.045, delayChildren: 0.05 } } }}
            >
              <Motion.div variants={detailVariants} className="grid grid-cols-3 gap-1.5">
                {[
                  { label: 'Attended', value: `${attended}/${conducted}`, color: '#F7F4FF' },
                  { label: 'Left', value: leftKnown ? left : '—', color: '#F7F4FF' },
                  third,
                ].map((item) => (
                  <div key={item.label} className="rounded-xl border border-white/10 bg-white/[0.06] px-2 py-1.5">
                    <p className="text-[8px] font-bold uppercase tracking-wider text-[#CFC5E8]">{item.label}</p>
                    <p className="mt-0.5 text-[15px] font-extrabold tabular-nums" style={{ color: item.color }}>{item.value}</p>
                  </div>
                ))}
              </Motion.div>

              {conducted > 0 ? (
                <Motion.p variants={detailVariants} className="mt-2 text-[10px] text-[#CFC5E8]">
                  If you skip the next class →{' '}
                  <span className="font-bold" style={{ color: ifSkipNext >= target ? '#4EF0A0' : '#FF5B5B' }}>
                    {formatPercentage(ifSkipNext)}
                  </span>
                </Motion.p>
              ) : null}

              {isBelowTarget && facultyEnabled ? (
                <Motion.button
                  variants={detailVariants}
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation()
                    if (isDemo) { setShowGuestPrompt(true); return }
                    navigate('/app/history', { state: { autoMailSubjectCode: subject.id, autoMailSubjectName: shortName } })
                  }}
                  className="a75-btn mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF916C] py-2.5 text-xs font-extrabold text-[#1D183E] shadow-[0_6px_16px_rgba(255,145,108,0.35)]"
                >
                  <Mail className="h-3.5 w-3.5" strokeWidth={2.4} />
                  Mail faculty
                </Motion.button>
              ) : null}
            </Motion.div>
          </Motion.div>
        ) : null}
      </AnimatePresence>

      <GuestLoginPrompt isOpen={showGuestPrompt} onClose={() => setShowGuestPrompt(false)} featureName="mail your faculty about attendance" />
    </div>
  )
}

export default SubjectRow
