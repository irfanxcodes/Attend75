import '@fontsource/space-grotesk/700.css'
import '@fontsource/jetbrains-mono/500.css'
import { useEffect } from 'react'
import { AnimatePresence, motion as Motion } from 'framer-motion'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import {
  END_TERM_MAX,
  END_TERM_PAPER_MAX,
  INTERNAL_MAX,
  INTERNAL_TESTS,
  PASS_MARK,
  componentMax,
  componentPct,
  endTermNeeded,
  formatMark,
  latestVsAverage,
  passStatus,
  shortComponentName,
} from './marksUtils'

const INK = '#16131F'
const TILTS = [-2, 1.5, -1, 2, -1.5]

/** The five internal tests in order, with placeholders for ones not uploaded yet. */
function testSlots(components) {
  const byName = new Map(components.map((c) => [shortComponentName(c.name), c]))
  const slots = INTERNAL_TESTS.map((name) => byName.get(name) || { name, numericValue: null, maxValue: null, pending: true })
  const extras = components.filter((c) => !INTERNAL_TESTS.includes(shortComponentName(c.name)))
  return [...slots, ...extras]
}

function TestTile({ component, index }) {
  const max = componentMax(component)
  const marked = component.numericValue !== null && component.numericValue !== undefined
  if (!marked) {
    return (
      <div className="flex min-w-0 flex-1 flex-col items-center rounded-lg border-2 border-dashed border-[#16131F]/40 px-1 py-1.5 text-[#16131F]/55">
        <span className="whitespace-nowrap font-mono text-[9px] font-bold">{shortComponentName(component.name)}</span>
        <span className="font-mono text-lg font-bold leading-tight">–</span>
        <span className="font-mono text-[9px]">not out</span>
      </div>
    )
  }
  return (
    <Motion.div
      initial={{ opacity: 0, y: -14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.12 + index * 0.06, type: 'spring', stiffness: 420, damping: 24 }}
      style={{ rotate: TILTS[index % TILTS.length] }}
      className="a75-sticker flex min-w-0 flex-1 flex-col items-center rounded-lg bg-white px-1 py-1.5"
    >
      <span className="whitespace-nowrap font-mono text-[9px] font-bold" style={{ color: INK }}>
        {shortComponentName(component.name)}
      </span>
      <span className="font-mono text-lg font-bold leading-tight" style={{ color: INK }}>
        {formatMark(component.numericValue)}
      </span>
      <span className="font-mono text-[9px] text-[#16131F]/60">{max ? `of ${max}` : '\u00A0'}</span>
    </Motion.div>
  )
}

function TrendChart({ components }) {
  const W = 300
  const H = 84
  const PAD = 10
  const names = components.map((c) => shortComponentName(c.name))
  const step = components.length > 1 ? (W - PAD * 2) / (components.length - 1) : 0
  const points = components
    .map((c, i) => ({ i, pct: componentPct(c) }))
    .filter((p) => p.pct !== null)
    .map((p) => ({ x: PAD + p.i * step, y: PAD + (1 - p.pct / 100) * (H - PAD * 2) }))
  const form = latestVsAverage(components)
  const trend = form.direction
  const trendLabel = { up: '▲ above your average', down: '▼ below your average', steady: '● about your average' }[trend]
  const trendColor = { up: '#0B7A45', down: '#B42318', steady: '#16131F' }[trend]
  const line = points.map((p) => `${p.x},${p.y}`).join(' ')
  const area = points.length > 1
    ? `M${points[0].x},${H - PAD} L${line.replace(/ /g, ' L')} L${points[points.length - 1].x},${H - PAD} Z`
    : ''

  return (
    <div className="a75-sticker rounded-xl bg-white/70 px-3 pb-2 pt-2.5">
      <div className="flex items-center justify-between">
        <p className="font-mono text-[10px] font-bold tracking-wider" style={{ color: INK }}>EACH TEST · % SCORED</p>
        {form.average !== null ? <p className="font-mono text-[10px] font-bold" style={{ color: trendColor }}>{trendLabel}</p> : null}
      </div>
      {points.length ? (
        <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 h-20 w-full" role="img" aria-label={`Trend ${trend}`}>
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1={PAD} x2={W - PAD} y1={PAD + f * (H - PAD * 2)} y2={PAD + f * (H - PAD * 2)} stroke={INK} strokeOpacity="0.08" />
          ))}
          {area ? <path d={area} fill={INK} fillOpacity="0.12" /> : null}
          <Motion.polyline
            points={line}
            fill="none"
            stroke={INK}
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.6, delay: 0.25 }}
          />
          {points.map((p) => (
            <circle key={`${p.x}-${p.y}`} cx={p.x} cy={p.y} r="4" fill="#fff" stroke={INK} strokeWidth="2" />
          ))}
        </svg>
      ) : (
        <p className="py-6 text-center text-xs text-[#16131F]/60">No tests marked yet.</p>
      )}
      <div className="flex justify-between px-0.5 font-mono text-[8px] text-[#16131F]/55">
        {names.map((n) => <span key={n}>{n}</span>)}
      </div>
      {form.average !== null ? (
        <p className="mt-1.5 text-[10px] text-[#16131F]/65">
          Latest test {form.latest.name}: {Math.round(form.latest.pct)}%. Your earlier tests averaged {Math.round(form.average)}%.
        </p>
      ) : null}
    </div>
  )
}

function PassCard({ marks }) {
  const status = passStatus(marks)
  const { marked, total, missing } = status.progress
  const waitingFor = missing.join(', ')
  if (status.secured || status.onTrack) {
    return (
      <div className="a75-sticker flex items-center gap-3 rounded-xl bg-white px-3 py-2.5">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 font-bold"
          style={{ background: status.secured ? '#4EF0A0' : '#FFB23E', borderColor: INK }}
        >
          {status.secured ? '✓' : '…'}
        </span>
        <div className="min-w-0">
          <p className="font-['Space_Grotesk'] text-base font-bold leading-tight">{status.secured ? 'Pass secured' : 'On track to pass'}</p>
          <p className="text-[11px] text-[#16131F]/65">
            {status.secured
              ? `All ${total} tests are in. ${formatMark(status.internal)}/${INTERNAL_MAX} in internals is above the pass mark of ${PASS_MARK}.`
              : `${formatMark(status.internal)}/${INTERNAL_MAX} with ${marked} of ${total} tests in. Confirmed once ${waitingFor} ${missing.length > 1 ? 'are' : 'is'} uploaded.`}
          </p>
        </div>
      </div>
    )
  }
  return (
    <div className="a75-sticker rounded-xl bg-white px-3 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[10px] font-bold tracking-wider text-[#B42318]">TO PASS{status.progress.complete ? '' : ' · SO FAR'}</p>
          <p className="font-['Space_Grotesk'] text-sm font-bold leading-tight">Write this in the end-term paper</p>
        </div>
        <p className="shrink-0 font-mono font-bold leading-none">
          <span className="text-3xl">{status.paper}</span>
          <span className="text-sm text-[#16131F]/60">/{END_TERM_PAPER_MAX}</span>
        </p>
      </div>
      <p className="mt-1.5 text-[11px] text-[#16131F]/65">
        That gives {formatMark(status.scaled)}/{END_TERM_MAX} after scaling: {formatMark(status.internal)} + {formatMark(status.scaled)} = {PASS_MARK}.
        {status.progress.complete ? '' : ` Based on ${marked} of ${total} tests; this drops as ${waitingFor} ${missing.length > 1 ? 'come' : 'comes'} in.`}
      </p>
    </div>
  )
}

function TargetsRow({ marks }) {
  const targets = endTermNeeded(marks).filter((t) => t.key !== 'pass')
  return (
    <div className="a75-sticker rounded-xl bg-white/70 px-3 py-2">
      <p className="text-xs font-bold">Want a higher total?</p>
      <p className="text-[10px] text-[#16131F]/60">End-term paper marks (out of {END_TERM_PAPER_MAX}) you'd need for each final total</p>
      <div className="mt-1.5 grid grid-cols-3 gap-2 text-center">
        {targets.map((t) => (
          <div key={t.key} className="rounded-lg bg-white/80 px-1 py-1.5">
            <p className="font-mono text-[8px] font-bold text-[#16131F]/60">TOTAL {t.label}/100</p>
            {t.possible ? (
              <p className="font-mono text-base font-bold leading-tight">{t.paper}<span className="text-[10px] text-[#16131F]/55">/100</span></p>
            ) : (
              <p className="text-[11px] font-bold leading-6 text-[#B42318]">Not possible</p>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Way 2 "sticker sheet": slides up in the subject's colour with the five test
 * tiles, the trend line and the end-term calculator. Swipe sideways (or use
 * the arrows) to move between subjects without closing.
 */
function MarksSheet({ subject, index, count, onClose, onStep }) {
  const open = Boolean(subject)

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') onStep(1)
      if (e.key === 'ArrowLeft') onStep(-1)
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose, onStep])

  return (
    <AnimatePresence>
      {open ? (
        <Motion.div
          key="marks-sheet-backdrop"
          className="fixed inset-0 z-[110] flex items-end justify-center bg-black/55 sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <Motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`${subject.subjectCode} marks`}
            className="relative w-full max-w-md overflow-hidden rounded-t-3xl border-2 border-b-0 pb-[calc(20px+env(safe-area-inset-bottom))] sm:rounded-3xl sm:border-b-2"
            style={{ background: subject.color, borderColor: INK, color: INK }}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 pt-2.5">
              <button type="button" onClick={() => onStep(-1)} disabled={count < 2} aria-label="Previous subject" className="rounded-full p-1.5 hover:bg-black/10 disabled:opacity-30">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="h-1.5 w-12 rounded-full bg-[#16131F]/30" aria-hidden="true" />
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => onStep(1)} disabled={count < 2} aria-label="Next subject" className="rounded-full p-1.5 hover:bg-black/10 disabled:opacity-30">
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 hover:bg-black/10">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <Motion.div
                key={subject.subjectCode}
                className="space-y-3 px-4 pt-1"
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.4}
                onDragEnd={(_, info) => {
                  if (info.offset.x < -70) onStep(1)
                  else if (info.offset.x > 70) onStep(-1)
                }}
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -24 }}
                transition={{ duration: 0.18 }}
              >
                <div className="flex items-end justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-[10px] font-bold tracking-wider">
                      #{subject.rank}{subject.marks.units ? ` · ${subject.marks.units} CREDITS` : ''} · {index + 1}/{count}
                    </p>
                    <h2 className="font-['Space_Grotesk'] text-2xl font-bold leading-tight">{subject.subjectCode}</h2>
                    <p className="truncate text-xs text-[#16131F]/70">{subject.subjectName || subject.marks.subjectName}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-3xl font-bold leading-none">{formatMark(passStatus(subject.marks).internal)}</p>
                    <p className="mt-1 font-mono text-[9px] font-bold text-[#16131F]/65">
                      OUT OF {INTERNAL_MAX} · {Math.round((passStatus(subject.marks).internal / INTERNAL_MAX) * 100)}%
                    </p>
                  </div>
                </div>

                <div className="flex gap-1.5 pt-1">
                  {testSlots(subject.marks.components).map((c, i) => <TestTile key={c.name} component={c} index={i} />)}
                </div>

                <TrendChart components={subject.marks.components} />
                <PassCard marks={subject.marks} />
                <TargetsRow marks={subject.marks} />
                <p className="text-center text-[10px] text-[#16131F]/55">Swipe sideways for the next subject</p>
              </Motion.div>
            </AnimatePresence>
          </Motion.div>
        </Motion.div>
      ) : null}
    </AnimatePresence>
  )
}

export default MarksSheet
