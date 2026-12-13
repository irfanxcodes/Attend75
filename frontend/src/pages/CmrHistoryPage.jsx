import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock3,
  MapPin,
  RotateCw,
  UserRound,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import useAppStore from '../hooks/useAppStore'
import { fetchAttendanceHistory, isSessionExpiredError } from '../services/attendanceApi'

function toDateKey(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

// DHONDI's listWeek view starts on Sunday. Keeping the same boundary means a
// date such as Sunday 3 January shows the classes for 3–9 January.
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
  const suffix = hour >= 12 ? 'PM' : 'AM'
  const displayHour = hour % 12 || 12
  return `${displayHour}:${minute} ${suffix}`
}

function statusStyle(status) {
  switch (String(status || '').toLowerCase()) {
    case 'present':
      return { dot: 'bg-[#4EF0A0]', pill: 'border-[#4EF0A0]/30 bg-[#4EF0A0]/10 text-[#8BFFBF]' }
    case 'absent':
      return { dot: 'bg-[#FF5B5B]', pill: 'border-[#FF5B5B]/30 bg-[#FF5B5B]/10 text-[#FFAAAA]' }
    case 'running':
      return { dot: 'bg-[#FFB23E]', pill: 'border-[#FFB23E]/30 bg-[#FFB23E]/10 text-[#FFD08A]' }
    case 'scheduled':
      return { dot: 'bg-[#8CA7FF]', pill: 'border-[#8CA7FF]/30 bg-[#8CA7FF]/10 text-[#B9C8FF]' }
    default:
      return { dot: 'bg-[#9F9AB5]', pill: 'border-white/15 bg-white/[0.06] text-[#CFCBE0]' }
  }
}

function Stat({ label, value, color }) {
  return (
    <div className="min-w-0 flex-1 rounded-xl border border-white/[0.07] bg-[#3B3658] px-2.5 py-2.5 text-center sm:px-4">
      <p className={`font-['Space_Grotesk'] text-xl font-bold ${color}`}>{value}</p>
      <p className="mt-0.5 truncate text-[9px] font-bold uppercase tracking-[0.13em] text-[#A9A4BD]">{label}</p>
    </div>
  )
}

function ClassCard({ entry, isLast }) {
  const style = statusStyle(entry.status)
  const timeLabel = entry.endTime
    ? `${formatClock(entry.startTime)} – ${formatClock(entry.endTime)}`
    : formatClock(entry.startTime)

  return (
    <div className="relative grid grid-cols-[68px_14px_minmax(0,1fr)] gap-2.5 sm:grid-cols-[92px_18px_minmax(0,1fr)] sm:gap-4">
      <div className="pt-3 text-right">
        <p className="text-[11px] font-bold text-[#F7F4FF] sm:text-xs">{formatClock(entry.startTime)}</p>
        {entry.endTime ? <p className="mt-0.5 text-[9px] text-[#9F9AB5]">to {formatClock(entry.endTime)}</p> : null}
      </div>
      <div className="relative flex justify-center pt-[18px]">
        {!isLast ? <span className="absolute bottom-[-14px] top-6 w-px bg-white/10" aria-hidden="true" /> : null}
        <span className={`relative z-10 h-2.5 w-2.5 rounded-full ring-4 ring-[#2D2945] ${style.dot}`} aria-hidden="true" />
      </div>
      <article className="mb-3 min-w-0 rounded-2xl border border-white/[0.08] bg-[#3D3859] p-3 shadow-[0_10px_28px_rgba(14,10,32,0.16)] sm:p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate font-['Space_Grotesk'] text-base font-bold text-white sm:text-lg">{entry.subject || 'Class'}</h3>
            <p className="mt-0.5 text-[10px] text-[#AAA5BD] sm:hidden">{timeLabel}</p>
          </div>
          <span className={`shrink-0 rounded-full border px-2 py-1 text-[9px] font-bold uppercase tracking-wide ${style.pill}`}>
            {entry.status || 'Not available'}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-[#D1CCDF]">
          {entry.faculty ? (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <UserRound className="h-3.5 w-3.5 shrink-0 text-[#FF916C]" aria-hidden="true" />
              <span className="truncate">{entry.faculty}</span>
            </span>
          ) : null}
          {entry.room ? (
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-[#8CA7FF]" aria-hidden="true" />
              Room {entry.room}
            </span>
          ) : null}
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <Clock3 className="h-3.5 w-3.5 text-[#9F9AB5]" aria-hidden="true" />
            {timeLabel}
          </span>
        </div>
      </article>
    </div>
  )
}

function CmrHistoryPage() {
  const navigate = useNavigate()
  const {
    state: { session },
    actions,
  } = useAppStore()
  const [historyByDate, setHistoryByDate] = useState({})
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()))
  const [selectedDayKey, setSelectedDayKey] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  const loadCalendar = useCallback(async () => {
    if (!session.token) return
    setIsLoading(true)
    setError('')
    try {
      const result = await fetchAttendanceHistory({
        token: session.token,
        semesterId: session.selectedSemester,
        programId: session.selectedProgram,
      })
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

  useEffect(() => {
    void loadCalendar()
  }, [loadCalendar, reloadKey])

  const weekDates = useMemo(
    () => Array.from({ length: 7 }, (_, index) => moveDate(weekStart, index)),
    [weekStart],
  )

  const groups = useMemo(() => {
    const all = weekDates.map((date) => {
      const dateKey = toDateKey(date)
      return { date, dateKey, entries: historyByDate[dateKey] || [] }
    })
    if (selectedDayKey) return all.filter((group) => group.dateKey === selectedDayKey)
    return all.filter((group) => group.entries.length > 0)
  }, [historyByDate, selectedDayKey, weekDates])

  const visibleEntries = useMemo(() => groups.flatMap((group) => group.entries), [groups])
  const stats = useMemo(() => {
    const count = (target) => visibleEntries.filter((entry) => String(entry.status || '').toLowerCase() === target).length
    return {
      classes: visibleEntries.length,
      present: count('present'),
      absent: count('absent'),
      scheduled: count('scheduled') + count('running'),
    }
  }, [visibleEntries])

  const chooseWeek = (nextStart) => {
    setWeekStart(startOfWeek(nextStart))
    setSelectedDayKey(null)
  }

  const moveYear = (amount) => {
    chooseWeek(new Date(weekStart.getFullYear() + amount, weekStart.getMonth(), weekStart.getDate()))
  }

  const todayKey = toDateKey(new Date())

  return (
    <section className="space-y-3 pb-3">
      <header className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FF916C]/15 text-[#FF916C]">
              <CalendarDays className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="font-['Space_Grotesk'] text-2xl font-bold text-[#F7F4FF] sm:text-3xl">Class history</h1>
              <p className="text-[10px] text-[#AFA9C2] sm:text-xs">Attendance and upcoming timetable from CMR</p>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setReloadKey((value) => value + 1)}
          disabled={isLoading}
          className="a75-press inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 text-[#D8D4E7] transition hover:bg-white/10 disabled:opacity-60"
          aria-label="Refresh class history"
        >
          <RotateCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </header>

      {error ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#FF5B5B]/35 bg-[#FF5B5B]/10 px-3 py-2 text-xs text-[#FFD4D4]">
          <span>{error}</span>
          <button type="button" className="shrink-0 font-bold text-white underline" onClick={() => setReloadKey((value) => value + 1)}>Retry</button>
        </div>
      ) : null}

      <div className="rounded-2xl border border-white/[0.08] bg-[#332E50] p-2.5 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => moveYear(-1)} className="a75-press rounded-lg p-2 text-[#AAA5BD] hover:bg-white/10 hover:text-white" aria-label="Previous year">
              <ChevronsLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => chooseWeek(moveDate(weekStart, -7))} className="a75-press rounded-lg p-2 text-[#AAA5BD] hover:bg-white/10 hover:text-white" aria-label="Previous week">
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="min-w-0 text-center">
            <p className="truncate font-['Space_Grotesk'] text-sm font-bold text-white sm:text-base">{formatWeekRange(weekStart)}</p>
            <button type="button" onClick={() => chooseWeek(new Date())} className="mt-0.5 text-[9px] font-bold uppercase tracking-[0.16em] text-[#FF916C] hover:text-[#FFAD91]">Today</button>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => chooseWeek(moveDate(weekStart, 7))} className="a75-press rounded-lg p-2 text-[#AAA5BD] hover:bg-white/10 hover:text-white" aria-label="Next week">
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => moveYear(1)} className="a75-press rounded-lg p-2 text-[#AAA5BD] hover:bg-white/10 hover:text-white" aria-label="Next year">
              <ChevronsRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-8 gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedDayKey(null)}
            className={`rounded-xl px-1 py-2 text-center transition ${selectedDayKey === null ? 'bg-[#FF916C] text-[#241D3B] shadow-[0_5px_16px_rgba(255,145,108,0.25)]' : 'bg-white/[0.05] text-[#B8B3C8] hover:bg-white/10'}`}
            aria-label="Show whole week"
          >
            <span className="block text-[8px] font-bold uppercase sm:text-[9px]">All</span>
            <span className="mt-1 block text-xs font-extrabold sm:text-sm">{weekDates.reduce((sum, date) => sum + (historyByDate[toDateKey(date)]?.length || 0), 0)}</span>
          </button>
          {weekDates.map((date) => {
            const dateKey = toDateKey(date)
            const entries = historyByDate[dateKey] || []
            const active = selectedDayKey === dateKey
            const isToday = dateKey === todayKey
            return (
              <button
                key={dateKey}
                type="button"
                onClick={() => setSelectedDayKey(dateKey)}
                className={`relative rounded-xl px-0.5 py-2 text-center transition ${active ? 'bg-[#FF916C] text-[#241D3B] shadow-[0_5px_16px_rgba(255,145,108,0.25)]' : 'bg-white/[0.05] text-[#B8B3C8] hover:bg-white/10'}`}
                aria-label={`${date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}, ${entries.length} ${entries.length === 1 ? 'class' : 'classes'}`}
              >
                <span className="block text-[8px] font-bold uppercase sm:text-[9px]">{date.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 2)}</span>
                <span className="mt-1 block text-xs font-extrabold sm:text-sm">{date.getDate()}</span>
                <span className={`absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full ${active ? 'bg-[#241D3B]' : entries.length ? 'bg-[#8CA7FF]' : isToday ? 'bg-[#FF916C]' : 'bg-transparent'}`} aria-hidden="true" />
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex gap-2">
        <Stat label="Classes" value={stats.classes} color="text-white" />
        <Stat label="Present" value={stats.present} color="text-[#4EF0A0]" />
        <Stat label="Absent" value={stats.absent} color="text-[#FF7777]" />
        <Stat label="Scheduled" value={stats.scheduled} color="text-[#9EB2FF]" />
      </div>

      {isLoading ? (
        <div className="space-y-3" aria-label="Loading class history">
          {[0, 1, 2].map((item) => (
            <div key={item} className="grid grid-cols-[68px_minmax(0,1fr)] gap-4">
              <div className="mt-3 h-4 animate-pulse rounded bg-white/10" />
              <div className="h-24 animate-pulse rounded-2xl bg-white/[0.08]" />
            </div>
          ))}
        </div>
      ) : groups.length > 0 && visibleEntries.length > 0 ? (
        <div className="space-y-4">
          {groups.map((group) => (
            <div key={group.dateKey}>
              <div className="mb-2 flex items-center gap-2 px-1">
                <h2 className="font-['Space_Grotesk'] text-sm font-bold text-white">
                  {group.date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
                </h2>
                <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[9px] font-bold text-[#AFA9C2]">
                  {group.entries.length} {group.entries.length === 1 ? 'class' : 'classes'}
                </span>
              </div>
              <div>
                {group.entries.map((entry, index) => (
                  <ClassCard
                    key={`${entry.start || group.dateKey}-${entry.subject}-${entry.room || ''}-${index}`}
                    entry={entry}
                    isLast={index === group.entries.length - 1}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.035] px-5 py-10 text-center">
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.06] text-[#8F89A5]">
            <CalendarDays className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="mt-3 font-['Space_Grotesk'] text-base font-bold text-white">No classes scheduled</p>
          <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-[#A9A4BD]">
            {selectedDayKey ? 'CMR has not listed any classes for this day.' : 'CMR has not listed any classes for this week.'}
          </p>
        </div>
      )}
    </section>
  )
}

export default CmrHistoryPage
