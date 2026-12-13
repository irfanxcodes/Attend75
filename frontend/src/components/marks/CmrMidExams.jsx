import '@fontsource/space-grotesk/700.css'
import '@fontsource/jetbrains-mono/500.css'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, MotionConfig, motion as Motion } from 'framer-motion'
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw, UserRound, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import useAppStore from '../../hooks/useAppStore'
import { fetchMidExaminations, isSessionExpiredError } from '../../services/attendanceApi'
import { subjectColor } from './marksUtils'
import { StatSticker } from './MarksPodium'

const INK = '#16131F'
const PODIUM_ORDER = [2, 1, 3]
const PODIUM_HEIGHT = { 1: 'h-24', 2: 'h-[4.5rem]', 3: 'h-14' }

function numeric(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function formatNumber(value) {
  const number = numeric(value)
  if (number == null) return '—'
  return Number.isInteger(number) ? String(number) : number.toFixed(1).replace(/\.0$/, '')
}

function componentScore(component) {
  return {
    obtained: numeric(component?.numeric_value ?? component?.numericValue),
    maximum: numeric(component?.max_value ?? component?.maxValue),
  }
}

function subjectStats(subject) {
  const total = numeric(subject?.total)
  const maximum = numeric(subject?.max_total)
  const percentage = maximum && total != null ? Math.max(0, Math.min(100, total / maximum * 100)) : null
  const components = Array.isArray(subject?.components) ? subject.components : []
  const mid = components.find((component) => component.name === 'Mid Exam') || components[0]
  const midScore = componentScore(mid)
  return { total, maximum, percentage, components, hasMidMark: midScore.obtained != null }
}

function performanceLabel(percentage) {
  if (percentage == null) return 'Awaiting'
  if (percentage >= 85) return 'Excellent'
  if (percentage >= 70) return 'Strong'
  if (percentage >= 55) return 'Steady'
  return 'Review'
}

function buildRanking(subjects) {
  const prepared = subjects.map((subject, index) => ({
    ...subject,
    ...subjectStats(subject),
    color: subjectColor(index),
  }))
  const ranked = prepared
    .filter((subject) => subject.hasMidMark && subject.percentage != null)
    .sort((left, right) => right.percentage - left.percentage)
    .map((subject, index) => ({ ...subject, rank: index + 1 }))
  const pending = prepared.filter((subject) => !subject.hasMidMark || subject.percentage == null)
  return { ranked, pending }
}

function PerformanceChip({ percentage }) {
  const label = performanceLabel(percentage)
  const background = percentage >= 70 ? '#4EF0A0' : percentage >= 55 ? '#FFB23E' : percentage == null ? '#E8E3F2' : INK
  const color = percentage != null && percentage < 55 ? '#FFD0C2' : INK
  return <span className="rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-bold" style={{ background, color, borderColor: INK }}>{label}</span>
}

function ExamPodium({ ranked, onOpen }) {
  const top = PODIUM_ORDER.map((rank) => ranked.find((subject) => subject.rank === rank)).filter(Boolean)
  if (!top.length) return null
  return (
    <div className="a75-card rounded-2xl px-3 pb-3 pt-3">
      <div className="flex items-end gap-2">
        {top.map((subject) => (
          <button
            key={subject.subject_code}
            type="button"
            onClick={() => onOpen(subject.subject_code)}
            className="flex min-w-0 flex-1 flex-col items-center"
            aria-label={`Rank ${subject.rank}, ${subject.subject_code}, ${Math.round(subject.percentage)} percent`}
          >
            <span className="max-w-full truncate font-['Space_Grotesk'] text-xs font-bold text-white">{subject.subject_code}</span>
            <span className="font-mono text-[11px] text-[#CFC5E8]">{formatNumber(subject.total)}/{formatNumber(subject.maximum)}</span>
            <span className="mb-1.5 mt-0.5"><PerformanceChip percentage={subject.percentage} /></span>
            <Motion.span
              initial={{ scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{ delay: 0.08 * (4 - subject.rank), type: 'spring', stiffness: 260, damping: 22 }}
              style={{ background: subject.color, color: INK, transformOrigin: 'bottom' }}
              className={`a75-sticker flex w-full items-start justify-center rounded-b-sm rounded-t-xl pt-1.5 font-mono text-2xl font-bold ${PODIUM_HEIGHT[subject.rank]}`}
            >
              {subject.rank}
            </Motion.span>
          </button>
        ))}
      </div>
      <div className="mt-2 h-1 rounded-full bg-[#16131F]/60" aria-hidden="true" />
      <p className="mt-2 text-center text-[10px] text-[#CFC5E8]">Ranked by percentage · tap a subject for marks, schedule and evaluator</p>
    </div>
  )
}

function RankedRow({ subject, onOpen }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(subject.subject_code)}
      className="a75-sticker flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left"
      style={{ background: subject.color, color: INK }}
    >
      <span className="w-5 font-mono text-base font-bold">{subject.rank}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-['Space_Grotesk'] text-sm font-bold leading-tight">{subject.subject_code}</span>
        <span className="block truncate text-[10px] text-[#16131F]/70">{subject.subject_name}</span>
      </span>
      <span className="flex flex-col items-end gap-0.5">
        <span className="font-mono text-lg font-bold leading-none">{formatNumber(subject.total)}/{formatNumber(subject.maximum)}</span>
        <span className="font-mono text-[9px] font-bold text-[#16131F]/65">{Math.round(subject.percentage)}%</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 opacity-60" aria-hidden="true" />
    </button>
  )
}

function PendingRow({ subject, onOpen }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(subject.subject_code)}
      className="flex w-full items-center gap-3 rounded-xl border-2 border-dashed border-white/20 px-3 py-2.5 text-left text-[#CFC5E8]"
    >
      <span className="h-3 w-3 rounded-full" style={{ background: subject.color }} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block font-['Space_Grotesk'] text-sm font-bold">{subject.subject_code}</span>
        <span className="block truncate text-[10px] opacity-70">{subject.subject_name}</span>
      </span>
      <span className="text-[11px]">Awaiting mid mark</span>
      <ChevronRight className="h-4 w-4 opacity-50" />
    </button>
  )
}

function ScoreTile({ component, label }) {
  const { obtained, maximum } = componentScore(component)
  const percentage = maximum && obtained != null ? Math.max(0, Math.min(100, obtained / maximum * 100)) : null
  return (
    <div className="a75-sticker rounded-xl bg-white/80 p-3">
      <div className="flex items-end justify-between gap-2">
        <p className="font-mono text-[9px] font-bold uppercase tracking-wider text-[#16131F]/60">{label}</p>
        <p className="font-mono text-lg font-bold">{obtained == null ? '—' : formatNumber(obtained)}<span className="text-[10px] text-[#16131F]/55">{maximum ? `/${formatNumber(maximum)}` : ''}</span></p>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/10">
        <div className="h-full rounded-full bg-[#16131F]" style={{ width: `${percentage || 0}%` }} />
      </div>
      <p className="mt-1 font-mono text-[9px] text-[#16131F]/55">{percentage == null ? 'Not published' : `${Math.round(percentage)}%`}</p>
    </div>
  )
}

function ScoreRing({ percentage }) {
  const radius = 34
  const circumference = 2 * Math.PI * radius
  const bounded = Math.max(0, Math.min(100, percentage || 0))
  return (
    <div className="relative h-24 w-24 shrink-0">
      <svg viewBox="0 0 84 84" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="42" cy="42" r={radius} fill="none" stroke="rgba(22,19,31,.16)" strokeWidth="8" />
        <Motion.circle
          cx="42" cy="42" r={radius} fill="none" stroke={INK} strokeWidth="8" strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: circumference * (1 - bounded / 100) }}
          transition={{ duration: 0.65, ease: 'easeOut' }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-mono text-xl font-bold">{percentage == null ? '—' : `${Math.round(percentage)}%`}</span>
    </div>
  )
}

function ExamDetailSheet({ subject, index, count, onClose, onStep }) {
  const open = Boolean(subject)
  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowRight') onStep(1)
      if (event.key === 'ArrowLeft') onStep(-1)
    }
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose, onStep, open])

  const mid = subject?.components?.find((component) => component.name === 'Mid Exam') || subject?.components?.[0]
  const assignment = subject?.components?.find((component) => component.name === 'Assignment') || subject?.components?.[1]

  return (
    <AnimatePresence>
      {open ? (
        <Motion.div
          className="fixed inset-0 z-[110] flex items-end justify-center bg-black/55 sm:items-center sm:p-6"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}
        >
          <Motion.div
            role="dialog" aria-modal="true" aria-label={`${subject.subject_code} mid examination details`}
            className="relative w-full max-w-md overflow-hidden rounded-t-3xl border-2 border-b-0 pb-[calc(20px+env(safe-area-inset-bottom))] sm:rounded-3xl sm:border-b-2"
            style={{ background: subject.color, borderColor: INK, color: INK }}
            initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 36 }} onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 pt-2.5">
              <button type="button" onClick={() => onStep(-1)} disabled={count < 2} aria-label="Previous subject" className="rounded-full p-1.5 hover:bg-black/10 disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
              <span className="h-1.5 w-12 rounded-full bg-[#16131F]/30" />
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => onStep(1)} disabled={count < 2} aria-label="Next subject" className="rounded-full p-1.5 hover:bg-black/10 disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
                <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 hover:bg-black/10"><X className="h-4 w-4" /></button>
              </div>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <Motion.div
                key={subject.subject_code}
                className="space-y-3 px-4 pt-1"
                drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={0.4}
                onDragEnd={(_, info) => { if (info.offset.x < -70) onStep(1); else if (info.offset.x > 70) onStep(-1) }}
                initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-[10px] font-bold tracking-wider">#{subject.rank || '—'} · {index + 1}/{count}</p>
                    <h2 className="font-['Space_Grotesk'] text-2xl font-bold leading-tight">{subject.subject_code}</h2>
                    <p className="text-xs text-[#16131F]/65">{subject.subject_name}</p>
                  </div>
                  <ScoreRing percentage={subject.percentage} />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <ScoreTile label="Mid exam" component={mid} />
                  <ScoreTile label="Assignment" component={assignment} />
                </div>

                {subject.exam_date_time ? (
                  <div className="a75-sticker flex items-start gap-3 rounded-xl bg-white/80 p-3">
                    <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" />
                    <div><p className="font-mono text-[9px] font-bold uppercase text-[#16131F]/55">Schedule</p><p className="text-xs font-semibold">{subject.exam_date_time}</p></div>
                  </div>
                ) : null}
                {subject.evaluator ? (
                  <div className="a75-sticker flex items-start gap-3 rounded-xl bg-white/80 p-3">
                    <UserRound className="mt-0.5 h-4 w-4 shrink-0" />
                    <div><p className="font-mono text-[9px] font-bold uppercase text-[#16131F]/55">Evaluator</p><p className="text-xs font-semibold">{subject.evaluator}</p></div>
                  </div>
                ) : null}
                <p className="text-center text-[10px] text-[#16131F]/55">Swipe sideways for another subject</p>
              </Motion.div>
            </AnimatePresence>
          </Motion.div>
        </Motion.div>
      ) : null}
    </AnimatePresence>
  )
}

export default function CmrMidExams() {
  const navigate = useNavigate()
  const { state: { session }, actions } = useAppStore()
  const [data, setData] = useState(null)
  const [selectedExam, setSelectedExam] = useState('')
  const [openCode, setOpenCode] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async (examId = null, forceRefresh = false) => {
    try {
      setLoading(true)
      setError('')
      const result = await fetchMidExaminations({ token: session.token, examId, forceRefresh })
      setData(result)
      setSelectedExam(result.selected_exam || '')
      setOpenCode('')
    } catch (requestError) {
      if (isSessionExpiredError(requestError)) {
        actions.logout()
        navigate('/login', { replace: true })
        return
      }
      setError(requestError?.message || 'Unable to load mid examinations right now.')
    } finally {
      setLoading(false)
    }
  }, [actions, navigate, session.token])

  useEffect(() => { void load() }, [load])

  const subjects = useMemo(() => Array.isArray(data?.subjects) ? data.subjects : [], [data?.subjects])
  const { ranked, pending } = useMemo(() => buildRanking(subjects), [subjects])
  const displaySubjects = useMemo(() => [...ranked, ...pending], [pending, ranked])
  const openIndex = displaySubjects.findIndex((subject) => subject.subject_code === openCode)
  const openSubject = openIndex >= 0 ? displaySubjects[openIndex] : null
  const closeSheet = useCallback(() => setOpenCode(''), [])
  const stepSheet = useCallback((delta) => {
    setOpenCode((current) => {
      const index = displaySubjects.findIndex((subject) => subject.subject_code === current)
      if (index < 0 || displaySubjects.length < 2) return current
      return displaySubjects[(index + delta + displaySubjects.length) % displaySubjects.length].subject_code
    })
  }, [displaySubjects])

  const average = ranked.length ? Math.round(ranked.reduce((sum, subject) => sum + subject.percentage, 0) / ranked.length) : null
  const highest = ranked[0]
  const rest = ranked.filter((subject) => subject.rank > 3)

  return (
    <MotionConfig reducedMotion="user">
      <section className="space-y-3 pb-3">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-['Space_Grotesk'] text-2xl font-bold text-[#F7F4FF] sm:text-3xl">Mid Examinations</h1>
            <p className="mt-0.5 text-[11px] text-[#CFC5E8]">{data?.title || 'Marks, assignments and exam schedule'}</p>
          </div>
          <button type="button" onClick={() => load(selectedExam || null, true)} disabled={loading} className="a75-press inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 text-[#D8D4E7] hover:bg-white/10 disabled:opacity-60" aria-label="Refresh mid examinations">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </header>

        {Array.isArray(data?.exams) && data.exams.length ? (
          <label className="block rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2">
            <span className="text-[9px] font-bold uppercase tracking-wider text-[#9F9AB5]">Examination</span>
            <select value={selectedExam} onChange={(event) => load(event.target.value)} disabled={loading} className="mt-1 w-full bg-transparent text-sm font-semibold text-[#F7F4FF] outline-none disabled:opacity-60">
              {data.exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.title}</option>)}
            </select>
          </label>
        ) : null}

        {error ? <div className="rounded-xl border border-[#FF5B5B]/40 bg-[#FF5B5B]/10 px-3 py-2 text-xs text-[#FFD4D4]">{error}</div> : null}
        {loading && !data ? <div className="space-y-2" aria-label="Loading mid examinations">{[0, 1, 2].map((item) => <div key={item} className="h-32 animate-pulse rounded-2xl bg-white/10" />)}</div> : null}

        {data ? (
          <div className="flex gap-2.5 px-0.5">
            <StatSticker label="AVERAGE" value={average == null ? '–' : `${average}%`} tone="#FFFFFF" tilt={-1} />
            <StatSticker label="HIGHEST" value={highest ? `${formatNumber(highest.total)}/${formatNumber(highest.maximum)}` : '–'} tone="#4EF0A0" tilt={1.2} />
            <StatSticker label="EVALUATED" value={`${ranked.length}/${subjects.length}`} tone="#FF916C" tilt={-0.5} />
          </div>
        ) : null}

        <ExamPodium ranked={ranked} onOpen={setOpenCode} />

        {rest.length ? <div className="space-y-2.5">{rest.map((subject) => <RankedRow key={subject.subject_code} subject={subject} onOpen={setOpenCode} />)}</div> : null}

        {pending.length ? (
          <div className="space-y-2">
            <p className="px-1 font-mono text-[9px] font-bold uppercase tracking-wider text-[#9F9AB5]">Awaiting mid marks · {pending.length}</p>
            {pending.map((subject) => <PendingRow key={subject.subject_code} subject={subject} onOpen={setOpenCode} />)}
          </div>
        ) : null}

        {ranked.length ? <p className="px-1 text-center text-[10px] text-[#CFC5E8]/80">Ranks use percentage, so subjects with different maximum marks compare fairly.</p> : null}
        {data && !subjects.length && !loading ? <div className="a75-card rounded-2xl px-4 py-8 text-center"><p className="font-bold text-white">No subject details available</p><p className="mt-1 text-xs text-[#CFC5E8]">Choose another mid examination from the list.</p></div> : null}
      </section>
      <ExamDetailSheet subject={openSubject} index={openIndex} count={displaySubjects.length} onClose={closeSheet} onStep={stepSheet} />
    </MotionConfig>
  )
}
