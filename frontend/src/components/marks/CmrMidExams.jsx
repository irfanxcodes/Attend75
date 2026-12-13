import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, RefreshCw, UserRound } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import useAppStore from '../../hooks/useAppStore'
import { fetchMidExaminations, isSessionExpiredError } from '../../services/attendanceApi'

function numeric(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function componentScore(component) {
  const obtained = numeric(component?.numeric_value ?? component?.numericValue)
  const maximum = numeric(component?.max_value ?? component?.maxValue)
  return { obtained, maximum }
}

function ScorePill({ label, component }) {
  const { obtained, maximum } = componentScore(component)
  const value = component?.value && component.value !== '-' ? component.value : 'Awaiting'
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2">
      <p className="text-[9px] font-bold uppercase tracking-wider text-[#9F9AB5]">{label}</p>
      <p className={`mt-0.5 text-sm font-extrabold ${obtained == null ? 'text-[#B7AECF]' : 'text-[#F7F4FF]'}`}>
        {maximum != null && obtained != null ? `${obtained}/${maximum}` : value}
      </p>
    </div>
  )
}

function SubjectExamCard({ subject }) {
  const components = Array.isArray(subject.components) ? subject.components : []
  const mid = components.find((component) => component.name === 'Mid Exam') || components[0]
  const assignment = components.find((component) => component.name === 'Assignment') || components[1]
  const total = numeric(subject.total)
  const maximum = numeric(subject.max_total)
  const percentage = maximum && total != null ? Math.max(0, Math.min(100, total / maximum * 100)) : null

  return (
    <article className="a75-card rounded-2xl p-3.5 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-[#FF916C]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#FFAA8D]">{subject.subject_code || subject.code}</span>
            {subject.marks_published ? (
              <span className="rounded-full bg-[#4EF0A0]/12 px-2 py-0.5 text-[9px] font-bold uppercase text-[#4EF0A0]">Evaluated</span>
            ) : (
              <span className="rounded-full bg-[#FFB23E]/12 px-2 py-0.5 text-[9px] font-bold uppercase text-[#FFB23E]">Awaiting marks</span>
            )}
          </div>
          <h2 className="mt-1 text-sm font-extrabold leading-snug text-[#F7F4FF]">{subject.subject_name || subject.name}</h2>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[9px] font-bold uppercase tracking-wider text-[#9F9AB5]">Total</p>
          <p className="text-lg font-extrabold text-[#F7F4FF]">{total != null && maximum ? `${total}/${maximum}` : '—'}</p>
        </div>
      </div>

      {percentage != null ? (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-[#4EF0A0]" style={{ width: `${percentage}%` }} />
        </div>
      ) : null}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <ScorePill label="Mid exam" component={mid} />
        <ScorePill label="Assignment" component={assignment} />
      </div>

      <div className="mt-3 space-y-1.5 text-[11px] text-[#CFC5E8]">
        {subject.exam_date_time ? (
          <p className="flex items-start gap-2"><CalendarDays className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6CB4FF]" /><span>{subject.exam_date_time}</span></p>
        ) : null}
        {subject.evaluator ? (
          <p className="flex items-start gap-2"><UserRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C9B8FF]" /><span>Evaluator: {subject.evaluator}</span></p>
        ) : null}
      </div>
    </article>
  )
}

export default function CmrMidExams() {
  const navigate = useNavigate()
  const { state: { session }, actions } = useAppStore()
  const [data, setData] = useState(null)
  const [selectedExam, setSelectedExam] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async (examId = null, forceRefresh = false) => {
    try {
      setLoading(true)
      setError('')
      const result = await fetchMidExaminations({
        token: session.token,
        examId,
        forceRefresh,
      })
      setData(result)
      setSelectedExam(result.selected_exam || '')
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

  useEffect(() => {
    void load()
  }, [load])

  const subjects = Array.isArray(data?.subjects) ? data.subjects : []
  const summary = useMemo(() => {
    const evaluated = subjects.filter((subject) => subject.marks_published)
    const percentages = evaluated.map((subject) => {
      const total = numeric(subject.total)
      const maximum = numeric(subject.max_total)
      return maximum && total != null ? total / maximum * 100 : null
    }).filter((value) => value != null)
    return {
      evaluated: evaluated.length,
      scheduled: subjects.filter((subject) => subject.exam_date_time).length,
      average: percentages.length ? Math.round(percentages.reduce((sum, value) => sum + value, 0) / percentages.length) : null,
    }
  }, [subjects])

  return (
    <section className="space-y-3 pb-3">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-['Space_Grotesk'] text-2xl font-bold text-[#F7F4FF] sm:text-3xl">Mid Examinations</h1>
          <p className="mt-0.5 text-[11px] text-[#CFC5E8]">{data?.title || 'Marks, assignments and exam schedule'}</p>
        </div>
        <button
          type="button"
          onClick={() => load(selectedExam || null, true)}
          disabled={loading}
          className="a75-press inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 text-[#D8D4E7] hover:bg-white/10 disabled:opacity-60"
          aria-label="Refresh mid examinations"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </header>

      {Array.isArray(data?.exams) && data.exams.length ? (
        <label className="block rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2">
          <span className="text-[9px] font-bold uppercase tracking-wider text-[#9F9AB5]">Examination</span>
          <select
            value={selectedExam}
            onChange={(event) => load(event.target.value)}
            disabled={loading}
            className="mt-1 w-full bg-transparent text-sm font-semibold text-[#F7F4FF] outline-none disabled:opacity-60"
          >
            {data.exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.title}</option>)}
          </select>
        </label>
      ) : null}

      {error ? <div className="rounded-xl border border-[#FF5B5B]/40 bg-[#FF5B5B]/10 px-3 py-2 text-xs text-[#FFD4D4]">{error}</div> : null}

      {loading && !data ? (
        <div className="space-y-2" aria-label="Loading mid examinations">
          {[0, 1, 2].map((item) => <div key={item} className="h-32 animate-pulse rounded-2xl bg-white/10" />)}
        </div>
      ) : null}

      {data ? (
        <div className="grid grid-cols-3 gap-2">
          <div className="a75-card rounded-xl px-3 py-2"><p className="text-[9px] uppercase text-[#9F9AB5]">Evaluated</p><p className="text-xl font-extrabold text-[#4EF0A0]">{summary.evaluated}/{subjects.length}</p></div>
          <div className="a75-card rounded-xl px-3 py-2"><p className="text-[9px] uppercase text-[#9F9AB5]">Average</p><p className="text-xl font-extrabold text-[#F7F4FF]">{summary.average == null ? '—' : `${summary.average}%`}</p></div>
          <div className="a75-card rounded-xl px-3 py-2"><p className="text-[9px] uppercase text-[#9F9AB5]">Scheduled</p><p className="text-xl font-extrabold text-[#6CB4FF]">{summary.scheduled}</p></div>
        </div>
      ) : null}

      <div className="grid gap-2.5 lg:grid-cols-2">
        {subjects.map((subject) => <SubjectExamCard key={subject.subject_code || subject.code} subject={subject} />)}
      </div>

      {data && !subjects.length && !loading ? (
        <div className="a75-card rounded-2xl px-4 py-8 text-center"><p className="font-bold text-white">No subject details available</p><p className="mt-1 text-xs text-[#CFC5E8]">Choose another mid examination from the list.</p></div>
      ) : null}
    </section>
  )
}
