import '@fontsource/space-grotesk/700.css'
import '@fontsource/jetbrains-mono/500.css'
import { motion as Motion } from 'framer-motion'
import { ChevronRight } from 'lucide-react'
import { END_TERM_PAPER_MAX, formatMark, internalOutOf60, passStatus } from './marksUtils'

const INK = '#16131F'
// Visual order on the podium: 2nd, 1st, 3rd.
const PODIUM_ORDER = [2, 1, 3]
const BLOCK_HEIGHT = { 1: 'h-24 md:h-32', 2: 'h-[4.5rem] md:h-24', 3: 'h-14 md:h-[4.5rem]' }

/**
 * PASS ✓ once all five tests are in and internals reach 40; ON TRACK when
 * internals reach 40 but tests are missing; otherwise the paper mark needed.
 */
export function PassChip({ marks }) {
  const status = passStatus(marks)
  const { marked, total } = status.progress
  let label = `NEED ${status.paper}/${END_TERM_PAPER_MAX}`
  let style = { background: INK, color: '#FFD0C2', borderColor: INK }
  let title = `Write ${status.paper} out of 100 in the end-term to pass`
  if (status.secured) {
    label = 'PASS ✓'
    style = { background: '#4EF0A0', color: INK, borderColor: INK }
    title = 'All five tests are in and internals reach the pass mark of 40'
  } else if (status.onTrack) {
    label = `ON TRACK · ${marked}/${total}`
    style = { background: '#FFB23E', color: INK, borderColor: INK }
    title = `Internals already reach 40 with ${marked} of ${total} tests in`
  } else if (!status.progress.complete) {
    label = `NEED ${status.paper}/${END_TERM_PAPER_MAX} · ${marked}/${total}`
    title = `${title}, based on ${marked} of ${total} tests so far`
  }
  return (
    <span className="inline-block whitespace-nowrap rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-bold" style={style} title={title}>
      {label}
    </span>
  )
}

export function Podium({ ranked, onOpen }) {
  const top = PODIUM_ORDER.map((rank) => ranked.find((s) => s.rank === rank)).filter(Boolean)
  if (!top.length) return null
  return (
    <div className="a75-card rounded-2xl px-3 pb-3 pt-3 md:px-5 md:pb-4 md:pt-5">
      <div className="flex items-end gap-2 md:gap-3">
        {top.map((s) => (
          <button
            key={s.subjectCode}
            type="button"
            onClick={() => onOpen(s.subjectCode)}
            className="flex min-w-0 flex-1 flex-col items-center"
            aria-label={`Rank ${s.rank}, ${s.subjectCode}, ${formatMark(internalOutOf60(s.marks))} out of 60`}
          >
            <span className="max-w-full truncate font-['Space_Grotesk'] text-xs font-bold text-white md:text-sm">{s.subjectCode}</span>
            <span className="font-mono text-[11px] text-[#CFC5E8] md:text-xs">{formatMark(internalOutOf60(s.marks))}</span>
            <span className="mb-1.5 mt-0.5"><PassChip marks={s.marks} /></span>
            <Motion.span
              initial={{ scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{ delay: 0.08 * (4 - s.rank), type: 'spring', stiffness: 260, damping: 22 }}
              style={{ background: s.color, color: INK, transformOrigin: 'bottom' }}
              className={`a75-sticker flex w-full items-start justify-center rounded-t-xl rounded-b-sm pt-1.5 font-mono text-2xl font-bold ${BLOCK_HEIGHT[s.rank]}`}
            >
              {s.rank}
            </Motion.span>
          </button>
        ))}
      </div>
      <div className="mt-2 h-1 rounded-full bg-[#16131F]/60" aria-hidden="true" />
      <p className="mt-2 text-center text-[10px] text-[#CFC5E8]">Tap any subject for each test, the trend and end-term needs</p>
    </div>
  )
}

export function StickerRow({ subject, onOpen }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(subject.subjectCode)}
      className="a75-sticker flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left"
      style={{ background: subject.color, color: INK }}
    >
      <span className="w-5 font-mono text-base font-bold">{subject.rank}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-['Space_Grotesk'] text-sm font-bold leading-tight">{subject.subjectCode}</span>
        <span className="block truncate text-[10px] text-[#16131F]/70">{subject.subjectName || subject.marks.subjectName}</span>
      </span>
      <span className="flex flex-col items-end gap-0.5">
        <span className="font-mono text-lg font-bold leading-none">{formatMark(internalOutOf60(subject.marks))}</span>
        <PassChip marks={subject.marks} />
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 opacity-60" aria-hidden="true" />
    </button>
  )
}

export function PendingRow({ subject }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border-2 border-dashed border-white/20 px-3 py-2.5 text-[#CFC5E8]">
      <span className="h-3 w-3 rounded-full" style={{ background: subject.color }} aria-hidden="true" />
      <span className="flex-1 font-['Space_Grotesk'] text-sm font-bold">{subject.subjectCode}</span>
      <span className="text-[11px]">No marks yet</span>
    </div>
  )
}

export function StatSticker({ label, value, tone = '#FFFFFF', tilt = 0 }) {
  return (
    <div
      className="a75-sticker min-w-0 flex-1 rounded-xl px-3 py-2"
      style={{ background: tone, color: INK, transform: `rotate(${tilt}deg)` }}
    >
      <p className="font-mono text-[9px] font-bold tracking-wider text-[#16131F]/65">{label}</p>
      <p className="font-mono text-xl font-bold leading-tight">{value}</p>
    </div>
  )
}
