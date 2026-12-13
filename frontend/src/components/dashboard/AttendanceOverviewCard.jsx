import { useId } from 'react'
import { TriangleAlert } from 'lucide-react'
import useAnimatedNumber from '../../hooks/useAnimatedNumber'
import { formatPercentage } from '../../utils/calculations'

const RADIUS = 44
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

// Card look as before the redesign: a soft status-coloured glow in the
// top-left corner over the purple gradient, and a status-coloured border.
const TONES = {
  safe: { color: '#4EF0A0', gradient: ['#4EF0A0', '#3CC8E8'], glow: 'rgba(78,240,160,0.18)', border: 'border-[#4EF0A0]/40' },
  borderline: { color: '#FFB23E', gradient: ['#FFB23E', '#FF916C'], glow: 'rgba(255,178,62,0.18)', border: 'border-[#FFB23E]/40' },
  danger: { color: '#FF5B5B', gradient: ['#FF5B5B', '#FF7AA8'], glow: 'rgba(255,91,91,0.18)', border: 'border-[#FF5B5B]/40' },
}

function pointOnRing(percent, radius = RADIUS) {
  const angle = ((percent / 100) * 360 - 90) * (Math.PI / 180)
  return { x: 50 + radius * Math.cos(angle), y: 50 + radius * Math.sin(angle) }
}

/**
 * Overall attendance card: gradient ring that sweeps in while the number counts
 * up, a glowing tip, a tick at the target, a warning when subjects are below
 * the target, and the stats row fading in one by one.
 */
function AttendanceOverviewCard({ percentage, target, status, headline, stats, subjectsBelowTarget = 0, onShowBelowTarget, topRight = null, footer = null }) {
  const gradientId = `att-ring-${useId().replace(/:/g, '')}`
  const tone = TONES[status] || TONES.safe
  const bounded = Math.max(0, Math.min(100, Number(percentage) || 0))
  const shown = useAnimatedNumber(bounded, { duration: 800 })
  const tip = pointOnRing(shown)
  const tickInner = pointOnRing(target, RADIUS - 6)
  const tickOuter = pointOnRing(target, RADIUS + 6)

  return (
    <div
      data-walkthrough="attendance-ring"
      className={`a75-card overflow-hidden rounded-2xl border ${tone.border} p-4 transition-[border-color] duration-500 md:p-5`}
      style={{ background: `radial-gradient(ellipse at 15% 20%, ${tone.glow} 0%, transparent 55%), linear-gradient(160deg, #635D8C 0%, #555080 100%)` }}
    >
      {topRight ? (
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-[8px] font-bold uppercase tracking-widest text-[#CFC5E8]">Overall attendance</p>
          {topRight}
        </div>
      ) : null}
      <div className="flex items-center gap-4">
        <div className="relative h-[110px] w-[110px] shrink-0 md:h-[136px] md:w-[136px]">
          <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden="true">
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor={tone.gradient[0]} />
                <stop offset="1" stopColor={tone.gradient[1]} />
              </linearGradient>
            </defs>
            <circle cx="50" cy="50" r={RADIUS} stroke="rgba(0,0,0,0.25)" strokeWidth="9" fill="none" />
            <circle
              cx="50"
              cy="50"
              r={RADIUS}
              stroke={`url(#${gradientId})`}
              strokeWidth="9"
              strokeLinecap="round"
              fill="none"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={CIRCUMFERENCE * (1 - shown / 100)}
              transform="rotate(-90 50 50)"
            />
            {/* Target tick */}
            <line x1={tickInner.x} y1={tickInner.y} x2={tickOuter.x} y2={tickOuter.y} stroke="#F7F4FF" strokeWidth="2" strokeLinecap="round" />
            {/* Glowing tip */}
            {shown > 0.5 ? (
              <>
                <circle cx={tip.x} cy={tip.y} r="8" fill={tone.color} opacity="0.3" />
                <circle cx={tip.x} cy={tip.y} r="3.2" fill="#FFFFFF" />
              </>
            ) : null}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-2xl font-extrabold leading-none text-[#F7F4FF] tabular-nums md:text-[28px]">{formatPercentage(shown)}</span>
            <span className="mt-1 text-[9px] text-[#CFC5E8] md:text-[10px]">of {target}% target</span>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <span
            className="inline-flex rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase text-[#1C2030]"
            style={{ backgroundColor: tone.color }}
          >
            {status}
          </span>
          <p className="mt-2 text-sm font-bold leading-snug text-[#F7F4FF] md:text-base">{headline}</p>
          {subjectsBelowTarget > 0 ? (
            <button
              type="button"
              onClick={onShowBelowTarget}
              className="a75-btn mt-2 inline-flex items-center gap-1.5 rounded-md text-left text-[11px] font-semibold text-[#FFB23E]"
            >
              <TriangleAlert className="h-3.5 w-3.5 shrink-0" strokeWidth={2.4} />
              <span>
                {subjectsBelowTarget} {subjectsBelowTarget === 1 ? 'subject' : 'subjects'} below {target}%{' '}
                <span className="text-[#F7F4FF] underline underline-offset-2">View</span>
              </span>
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-4 gap-2 border-t border-white/10 pt-3">
        {stats.slice(0, 4).map((stat, index) => (
          <div
            key={stat.label}
            className="motion-safe:animate-fade-in"
            style={{ animationDelay: `${300 + index * 60}ms` }}
          >
            <p className="text-[8px] font-bold uppercase tracking-widest text-[#CFC5E8]">{stat.label}</p>
            <p className="mt-0.5 text-lg font-extrabold tabular-nums md:text-xl" style={{ color: stat.color }}>{stat.value}</p>
          </div>
        ))}
      </div>
      {footer}
    </div>
  )
}

export default AttendanceOverviewCard
