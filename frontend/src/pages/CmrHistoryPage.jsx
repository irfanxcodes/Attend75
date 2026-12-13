import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  MapPin,
  Radio,
  RotateCw,
  UserRound,
  X,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import useAppStore from '../hooks/useAppStore'
import { fetchAttendanceHistory, isSessionExpiredError } from '../services/attendanceApi'

const INK = '#1D183E'

function toDateKey(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function startOfWeek(value) {
  const date = new Date(value.getFullYear(), value.getMonth(), value.getDate())
  date.setDate(date.getDate() - date.getDay())
  return date
}

function moveDate(value, days) {
  const date = new Date(value.getFullYear(), value.getMonth(), value.getDate())
  date.setDate(date.getDate() + days)
  return date
}

function formatWeekRange(start) {
  const end = moveDate(start, 6)
  const startLabel = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const endLabel = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()
    ? `${end.getDate()}, ${end.getFullYear()}`
    : end.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  return `${startLabel} – ${endLabel}`
}

function formatClock(value) {
  const [hourValue, minuteValue] = String(value || '').split(':')
  const hour = Number(hourValue)
  if (!Number.isFinite(hour)) return 'Time unavailable'
  const minute = String(minuteValue || '00').padStart(2, '0')
  return `${hour % 12 || 12}:${minute} ${hour >= 12 ? 'PM' : 'AM'}`
}

function statusMeta(status) {
  switch (String(status || '').toLowerCase()) {
    case 'present':
      return { label: 'Present', accent: '#25D98F', bg: 'rgba(37,217,143,.08)', Icon: Check }
    case 'absent':
      return { label: 'Absent', accent: '#FF6B75', bg: 'rgba(255,107,117,.08)', Icon: X }
    case 'running':
      return { label: 'Now', accent: '#FFB23E', bg: 'rgba(255,178,62,.09)', Icon: Radio }
    case 'scheduled':
      return { label: 'Upcoming', accent: '#7EA6FF', bg: 'rgba(126,166,255,.08)', Icon: Clock3 }
    default:
      return { label: 'Status pending', accent: '#9F9AB5', bg: 'rgba(255,255,255,.04)', Icon: Clock3 }
  }
}

function dayDot(entries) {
  if (entries.some((entry) => String(entry.status).toLowerCase() === 'absent')) return '#FF6B75'
  if (entries.some((entry) => String(entry.status).toLowerCase() === 'present')) return '#25D98F'
  return entries.length ? '#7EA6FF' : 'transparent'
}

function AttendanceRing({ percentage, completed }) {
  const radius = 29
  const circumference = 2 * Math.PI * radius
  const value = percentage ?? 0
  return (
    <div className="relative h-20 w-20 shrink-0">
      <svg viewBox="0 0 72 72" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="36" cy="36" r={radius} fill="none" stroke="rgba(29,24,62,.12)" strokeWidth="7" />
        <circle
          cx="36" cy="36" r={radius} fill="none" stroke={completed ? '#25A66F' : '#7C75A0'} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={circumference * (1 - value / 100)}
          className="transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-['Space_Grotesk'] text-lg font-bold" style={{ color: INK }}>
        {completed ? `${Math.round(value)}%` : '—'}
      </span>
    </div>
  )
}

function OverviewCard({ entries, label }) {
  const present = entries.filter((entry) => String(entry.status).toLowerCase() === 'present').length
  const absent = entries.filter((entry) => String(entry.status).toLowerCase() === 'absent').length
  const completed = present + absent
  const upcoming = entries.length - completed
  const percentage = completed ? present / completed * 100 : null

  return (
    <div className="a75-sticker rounded-2xl bg-[#F4E7D3] p-3.5 sm:p-4" style={{ color: INK }}>
      <div className="flex items-center gap-3.5">
        <AttendanceRing percentage={percentage} completed={completed} />
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-[#1D183E]/55">{label}</p>
          <p className="mt-0.5 font-['Space_Grotesk'] text-xl font-bold leading-tight">
            {entries.length} {entries.length === 1 ? 'class' : 'classes'}
          </p>
          <p className="mt-1 text-[11px] leading-snug text-[#1D183E]/65">
            {completed ? `${completed} attendance ${completed === 1 ? 'record' : 'records'} published` : 'Attendance has not been published yet'}
          </p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-[#25D98F]/15 px-2.5 py-2"><p className="font-mono text-[9px] font-bold text-[#1D183E]/55">PRESENT</p><p className="font-mono text-lg font-bold text-[#168158]">{present}</p></div>
        <div className="rounded-xl bg-[#FF6B75]/15 px-2.5 py-2"><p className="font-mono text-[9px] font-bold text-[#1D183E]/55">ABSENT</p><p className="font-mono text-lg font-bold text-[#BD3845]">{absent}</p></div>
        <div className="rounded-xl bg-[#7EA6FF]/15 px-2.5 py-2"><p className="font-mono text-[9px] font-bold text-[#1D183E]/55">UPCOMING</p><p className="font-mono text-lg font-bold text-[#456FC4]">{upcoming}</p></div>
      </div>
    </div>
  )
}

function ClassRow({ entry, isLast }) {
  const meta = statusMeta(entry.status)
  const StatusIcon = meta.Icon
  return (
    <div className="grid grid-cols-[58px_14px_minmax(0,1fr)] gap-2 sm:grid-cols-[72px_16px_minmax(0,1fr)] sm:gap-3">
      <div className="pt-3 text-right">
        <p className="font-mono text-[11px] font-bold text-[#F7F4FF]">{formatClock(entry.startTime)}</p>
        {entry.endTime ? <p className="mt-0.5 font-mono text-[8px] text-[#8F89A5]">{formatClock(entry.endTime)}</p> : null}
      </div>
      <div className="relative flex justify-center pt-4">
        {!isLast ? <span className="absolute bottom-[-10px] top-6 w-px bg-white/10" aria-hidden="true" /> : null}
        <span className="relative z-10 h-3 w-3 rounded-full border-2 border-[#2D2945]" style={{ background: meta.accent, boxShadow: `0 0 0 3px ${meta.accent}25` }} aria-hidden="true" />
      </div>
      <article className="mb-2.5 min-w-0 rounded-2xl border border-white/[0.08] border-l-[3px] px-3 py-2.5 sm:px-3.5 sm:py-3" style={{ borderLeftColor: meta.accent, background: meta.bg }}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate font-['Space_Grotesk'] text-[15px] font-bold text-white">{entry.subject || 'Class'}</h3>
            <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[#BDB7CF]">
              {entry.faculty ? <span className="inline-flex min-w-0 items-center gap-1"><UserRound className="h-3 w-3 shrink-0 text-[#FF916C]" /><span className="truncate">{entry.faculty}</span></span> : null}
              {entry.room ? <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3 text-[#7EA6FF]" />{entry.room}</span> : null}
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[8px] font-bold uppercase tracking-wide" style={{ color: meta.accent, background: `${meta.accent}14` }}>
            <StatusIcon className="h-3 w-3" />{meta.label}
          </span>
        </div>
      </article>
    </div>
  )
}

function CmrHistoryPage() {
  const navigate = useNavigate()
  const { state: { session }, actions } = useAppStore()
  const [historyByDate, setHistoryByDate] = useState({})
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()))
  const [selectedDayKey, setSelectedDayKey] = useState(null)
  const [manualDaySelection, setManualDaySelection] = useState(false)
  const [showWholeWeek, setShowWholeWeek] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  const loadCalendar = useCallback(async () => {
    if (!session.token) return
    setIsLoading(true)
    setError('')
    try {
      const result = await fetchAttendanceHistory({ token: session.token, semesterId: session.selectedSemester, programId: session.selectedProgram })
      setHistoryByDate(result.historyByDate || {})
    } catch (loadError) {
      if (isSessionExpiredError(loadError)) {
        actions.logout()
        window.localStorage.removeItem('attend75.selectedSemester')
        navigate('/login', { replace: true })
        return
      }
      setError(loadError?.message || 'Unable to load your class calendar right now.')
    } finally {
      setIsLoading(false)
    }
  }, [actions, navigate, session.selectedProgram, session.selectedSemester, session.token])

  useEffect(() => { void loadCalendar() }, [loadCalendar, reloadKey])

  const weekDates = useMemo(() => Array.from({ length: 7 }, (_, index) => moveDate(weekStart, index)), [weekStart])
  const todayKey = toDateKey(new Date())

  useEffect(() => {
    const keys = weekDates.map(toDateKey)
    if (manualDaySelection && selectedDayKey && keys.includes(selectedDayKey)) return
    if (selectedDayKey && keys.includes(selectedDayKey) && (historyByDate[selectedDayKey]?.length || 0) > 0) return
    const todayHasClasses = keys.includes(todayKey) && (historyByDate[todayKey]?.length || 0) > 0
    const firstWithClasses = keys.find((key) => (historyByDate[key]?.length || 0) > 0)
    setSelectedDayKey(todayHasClasses ? todayKey : firstWithClasses || keys[0])
  }, [historyByDate, manualDaySelection, selectedDayKey, todayKey, weekDates])

  const allGroups = useMemo(() => weekDates.map((date) => ({ date, dateKey: toDateKey(date), entries: historyByDate[toDateKey(date)] || [] })), [historyByDate, weekDates])
  const groups = useMemo(() => showWholeWeek
    ? allGroups.filter((group) => group.entries.length > 0)
    : allGroups.filter((group) => group.dateKey === selectedDayKey), [allGroups, selectedDayKey, showWholeWeek])
  const visibleEntries = useMemo(() => groups.flatMap((group) => group.entries), [groups])

  const chooseWeek = (nextStart) => {
    setWeekStart(startOfWeek(nextStart))
    setSelectedDayKey(null)
    setManualDaySelection(false)
    setShowWholeWeek(false)
  }

  const selectedDate = allGroups.find((group) => group.dateKey === selectedDayKey)?.date
  const overviewLabel = showWholeWeek
    ? formatWeekRange(weekStart)
    : selectedDate?.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) || 'Selected day'

  return (
    <section className="space-y-3 pb-3">
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FF916C]/15 text-[#FF916C]"><CalendarDays className="h-5 w-5" /></span>
          <div className="min-w-0">
            <h1 className="font-['Space_Grotesk'] text-2xl font-bold text-[#F7F4FF] sm:text-3xl">Class history</h1>
            <p className="truncate text-[10px] text-[#AFA9C2] sm:text-xs">Your CMR attendance and class schedule</p>
          </div>
        </div>
        <button type="button" onClick={() => setReloadKey((value) => value + 1)} disabled={isLoading} className="a75-press inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 text-[#D8D4E7] hover:bg-white/10 disabled:opacity-60" aria-label="Refresh class history">
          <RotateCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </header>

      {error ? <div className="flex items-center justify-between gap-3 rounded-xl border border-[#FF5B5B]/35 bg-[#FF5B5B]/10 px-3 py-2 text-xs text-[#FFD4D4]"><span>{error}</span><button type="button" className="font-bold text-white underline" onClick={() => setReloadKey((value) => value + 1)}>Retry</button></div> : null}

      <div className="a75-card rounded-2xl p-2.5 sm:p-3.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <button type="button" onClick={() => chooseWeek(moveDate(weekStart, -7))} className="a75-press rounded-lg p-2 text-[#BDB7CF] hover:bg-white/10 hover:text-white" aria-label="Previous week"><ChevronLeft className="h-4 w-4" /></button>
          <div className="text-center">
            <p className="font-['Space_Grotesk'] text-sm font-bold text-white">{formatWeekRange(weekStart)}</p>
            <div className="mt-0.5 flex items-center justify-center gap-2 text-[9px] font-bold uppercase tracking-wider">
              <button type="button" onClick={() => chooseWeek(new Date())} className="text-[#FF916C]">Today</button>
              <span className="text-white/20">•</span>
              <button type="button" onClick={() => setShowWholeWeek((value) => !value)} className={showWholeWeek ? 'text-[#7EA6FF]' : 'text-[#9F9AB5]'}>{showWholeWeek ? 'Day view' : 'Week agenda'}</button>
            </div>
          </div>
          <button type="button" onClick={() => chooseWeek(moveDate(weekStart, 7))} className="a75-press rounded-lg p-2 text-[#BDB7CF] hover:bg-white/10 hover:text-white" aria-label="Next week"><ChevronRight className="h-4 w-4" /></button>
        </div>

        <div className="mt-3 grid grid-cols-7 gap-1.5">
          {allGroups.map(({ date, dateKey, entries }) => {
            const active = !showWholeWeek && selectedDayKey === dateKey
            return (
              <button key={dateKey} type="button" onClick={() => { setSelectedDayKey(dateKey); setManualDaySelection(true); setShowWholeWeek(false) }} className={`relative rounded-xl py-2 text-center transition ${active ? 'bg-[#FF916C] text-[#241D3B] shadow-[0_5px_16px_rgba(255,145,108,.24)]' : 'bg-white/[0.05] text-[#B8B3C8] hover:bg-white/10'}`} aria-label={`${date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}, ${entries.length} ${entries.length === 1 ? 'class' : 'classes'}`}>
                <span className="block text-[8px] font-bold uppercase">{date.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 2)}</span>
                <span className="mt-0.5 block text-sm font-extrabold">{date.getDate()}</span>
                <span className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full" style={{ background: active ? INK : dayDot(entries) }} />
              </button>
            )
          })}
        </div>
      </div>

      <OverviewCard entries={visibleEntries} label={overviewLabel} />

      {isLoading ? (
        <div className="space-y-2" aria-label="Loading class history">{[0, 1, 2].map((item) => <div key={item} className="h-20 animate-pulse rounded-2xl bg-white/[0.08]" />)}</div>
      ) : groups.length && visibleEntries.length ? (
        <div className="space-y-3">
          {groups.map((group) => (
            <div key={group.dateKey}>
              <div className="mb-1.5 flex items-center justify-between px-1">
                <h2 className="font-['Space_Grotesk'] text-sm font-bold text-white">{group.date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
                <span className="font-mono text-[9px] text-[#9F9AB5]">{group.entries.length} {group.entries.length === 1 ? 'CLASS' : 'CLASSES'}</span>
              </div>
              {group.entries.map((entry, index) => <ClassRow key={`${entry.start || group.dateKey}-${entry.subject}-${entry.room || ''}-${index}`} entry={entry} isLast={index === group.entries.length - 1} />)}
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.035] px-5 py-10 text-center">
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.06] text-[#8F89A5]"><CalendarDays className="h-5 w-5" /></span>
          <p className="mt-3 font-['Space_Grotesk'] text-base font-bold text-white">Nothing scheduled</p>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-[#A9A4BD]">{showWholeWeek ? 'CMR has not listed any classes for this week.' : 'CMR has not listed any classes for this day.'}</p>
        </div>
      )}
    </section>
  )
}

export default CmrHistoryPage
