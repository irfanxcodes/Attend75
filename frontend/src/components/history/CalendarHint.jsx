import { Check, Mail, X } from 'lucide-react'
import { MotionConfig, motion as Motion } from 'framer-motion'

const EXAMPLE_TIMES = ['9:30 AM', '11:00 AM']

/**
 * Option H3: a faded example of a day card under the calendar, so users see
 * what tapping a date gives them (present / absent per class, Mail on an
 * absence). Shown until a date is picked; tapping the pill opens today.
 */
function CalendarHint({ subjectCodes = [], onTryToday }) {
  const [first = 'FM', second = 'CCFA'] = subjectCodes.filter(Boolean)
  const rows = [
    { code: first, time: EXAMPLE_TIMES[0], present: true },
    { code: second, time: EXAMPLE_TIMES[1], present: false },
  ]

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="relative overflow-hidden rounded-2xl border border-dashed border-white/25 bg-[#4A466A]/60 p-4"
        aria-label="Example of a day: tap a date on the calendar to see your attendance for that day"
      >
        <Motion.div
          aria-hidden="true"
          initial={{ opacity: 1 }}
          animate={{ opacity: 0.45 }}
          transition={{ delay: 1.1, duration: 0.6 }}
          className="pointer-events-none select-none"
        >
          <p className="text-sm font-bold text-[#F7F4FF]">Example day</p>
          <div className="mt-2.5 space-y-2">
            {rows.map((row, i) => (
              <Motion.div
                key={row.code + row.time}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 + i * 0.18, duration: 0.35, ease: 'easeOut' }}
                className="relative flex items-center gap-2.5 overflow-hidden rounded-xl bg-white/[0.05] px-3 py-2.5"
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${row.present ? 'bg-[#4EF0A0]/20 text-[#4EF0A0]' : 'bg-[#FF5B5B]/20 text-[#FF5B5B]'}`}
                >
                  {row.present ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : <X className="h-3.5 w-3.5" strokeWidth={3} />}
                </span>
                <span className="flex-1 text-xs font-semibold text-[#F7F4FF]">
                  {row.code} <span className="font-normal text-[#9F9AB5]">· {row.time}</span>
                </span>
                <span className={`text-[11px] font-bold ${row.present ? 'text-[#4EF0A0]' : 'text-[#FF5B5B]'}`}>
                  {row.present ? 'Present' : 'Absent'}
                </span>
                {!row.present ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#FF916C] px-2 py-0.5 text-[10px] font-bold text-[#FF916C]">
                    <Mail className="h-3 w-3" strokeWidth={2} /> Mail
                  </span>
                ) : null}
                {/* shimmer sweep */}
                <Motion.i
                  className="absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-white/15 to-transparent"
                  initial={{ x: '0%' }}
                  animate={{ x: '400%' }}
                  transition={{ delay: 0.3 + i * 0.18, duration: 0.9, ease: 'easeInOut' }}
                />
              </Motion.div>
            ))}
          </div>
        </Motion.div>

        <div className="absolute inset-0 flex items-center justify-center">
          <Motion.button
            type="button"
            onClick={onTryToday}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 1.2, type: 'spring', stiffness: 420, damping: 22 }}
            className="a75-press inline-flex items-center gap-1.5 rounded-full bg-[#16131F] px-4 py-2 text-xs font-bold text-[#F7F4FF] shadow-lg shadow-black/40 ring-1 ring-white/10"
          >
            <span aria-hidden="true">👆</span> Tap a date to see this
          </Motion.button>
        </div>
      </div>
    </MotionConfig>
  )
}

export default CalendarHint
