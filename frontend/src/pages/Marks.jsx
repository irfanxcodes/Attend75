import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import { PendingRow, Podium, StatSticker, StickerRow } from '../components/marks/MarksPodium'
import MarksSheet from '../components/marks/MarksSheet'
import CmrMidExams from '../components/marks/CmrMidExams'
import { formatMark, rankSubjects, weightedAverage } from '../components/marks/marksUtils'
import useAppStore from '../hooks/useAppStore'
import { fetchConsolidatedMarks, fetchGradeList, isSessionExpiredError } from '../services/attendanceApi'
import { loadMarksSnapshot, persistMarksSnapshot } from '../services/sessionPersistence'
import { collegeSupports } from '../colleges/registry'

function normalizeCode(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

function toSubjectCode(subject) {
  const shortName = String(subject?.shortName || '').trim().toUpperCase()
  if (shortName) return shortName
  const name = String(subject?.name || '').trim()
  if (!name) return 'SUBJ'
  const initials = name.split(/\s+/).map((s) => s[0]).join('').toUpperCase()
  return initials || name.slice(0, 6).toUpperCase()
}

function normalizeSubjectName(value) {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, ' ')
}

function safeNumber(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function normalizeComponentValue(raw) {
  const name = String(raw?.name || raw?.component || '').trim()
  const fallback = raw?.numericValue ?? raw?.numeric_value ?? raw?.value
  const display = String(raw?.value ?? raw?.weightage ?? fallback ?? '').trim()
  return {
    name,
    value: display || '-',
    numericValue: safeNumber(raw?.numericValue ?? raw?.numeric_value),
    maxValue: safeNumber(raw?.maxValue ?? raw?.max_value),
  }
}

function normalizeComponentList(raw) {
  if (Array.isArray(raw?.components)) {
    return raw.components.map(normalizeComponentValue).filter((c) => c.name)
  }
  if (raw?.components && typeof raw.components === 'object') {
    return Object.entries(raw.components).map(([name, value]) => ({
      name: String(name || '').trim(),
      value: value === null || value === undefined ? '-' : String(value),
      numericValue: safeNumber(value),
      maxValue: null,
    }))
  }
  return []
}

function normalizeMarksSubject(raw) {
  const components = normalizeComponentList(raw)
  const explicitTotal = safeNumber(raw?.total)
  const derivedTotal = components.reduce((sum, c) => sum + (c.numericValue || 0), 0)
  const derivedMaxTotal = components.reduce((sum, c) => sum + (c.maxValue || 0), 0)
  const hasNumeric = components.some((c) => c.numericValue !== null)
  return {
    subjectCode: String(raw?.subjectCode || raw?.subject_code || raw?.code || '').trim().toUpperCase(),
    subjectName: String(raw?.subjectName || raw?.subject_name || raw?.name || '').trim(),
    units: String(raw?.units || '').trim() || null,
    components,
    total: hasNumeric ? derivedTotal : (explicitTotal ?? 0),
    maxTotal: safeNumber(raw?.maxTotal ?? raw?.max_total) || derivedMaxTotal || 60,
  }
}

/**
 * Pair marks rows with attendance subjects. Rows that match no attendance
 * subject are kept too, so marks still show when attendance is empty or
 * hasn't loaded yet.
 */
function matchMarksToSubjects(rows, subjectOptions) {
  const byCode = {}
  const byName = {}
  rows.forEach((n) => {
    const key = normalizeCode(n.subjectCode)
    if (key) byCode[key] = n
    const nameKey = normalizeSubjectName(n.subjectName)
    if (nameKey) byName[nameKey] = n
  })
  const used = new Set()
  const matched = subjectOptions.map((s) => {
    const marks = byCode[s.backendCode] || byCode[normalizeCode(s.subjectCode)] || byName[s.nameKey] || null
    if (marks) used.add(marks)
    return { subjectCode: s.subjectCode, subjectName: s.subjectName, marks }
  })
  const extras = rows
    .filter((n) => !used.has(n))
    .map((n) => ({
      subjectCode: n.subjectCode || toSubjectCode({ name: n.subjectName }),
      subjectName: n.subjectName,
      marks: n,
    }))
  return [...matched, ...extras]
}

function IcfaiMarks() {
  const navigate = useNavigate()
  const { state: { attendance, session, user }, actions } = useAppStore()
  const isDemo = user.authProvider === 'demo'
  const gradesEnabled = collegeSupports(session.capabilities, 'grades')
  const [openCode, setOpenCode] = useState('')
  const [marksRows, setMarksRows] = useState([])
  const [hasFetchedMarks, setHasFetchedMarks] = useState(false)
  const [isLoadingMarks, setIsLoadingMarks] = useState(false)
  const [marksError, setMarksError] = useState('')
  const [cgpa, setCgpa] = useState(null)
  const subjectOptions = useMemo(() => {
    const subjects = Array.isArray(attendance?.subjects) ? attendance.subjects : []
    return subjects.map((subject) => ({
      subjectId: String(subject?.id || toSubjectCode(subject)).toLowerCase(),
      subjectCode: toSubjectCode(subject),
      subjectName: String(subject?.name || '').trim(),
      backendCode: normalizeCode(subject?.id),
      nameKey: normalizeSubjectName(subject?.name),
    }))
  }, [attendance?.subjects])
  const { ranked, pending } = useMemo(() => {
    if (!hasFetchedMarks) return { ranked: [], pending: [] }
    return rankSubjects(matchMarksToSubjects(marksRows, subjectOptions))
  }, [hasFetchedMarks, marksRows, subjectOptions])
  const stats = useMemo(() => {
    if (!ranked.length) return null
    const credits = ranked.reduce((sum, s) => sum + (Number(s.marks.units) || 0), 0)
    return { average: weightedAverage(ranked), credits }
  }, [ranked])
  const openIndex = ranked.findIndex((s) => s.subjectCode === openCode)
  const openSubject = openIndex >= 0 ? ranked[openIndex] : null
  const closeSheet = useCallback(() => setOpenCode(''), [])
  const stepSheet = useCallback((delta) => {
    setOpenCode((current) => {
      const i = ranked.findIndex((s) => s.subjectCode === current)
      if (i < 0 || ranked.length < 2) return current
      return ranked[(i + delta + ranked.length) % ranked.length].subjectCode
    })
  }, [ranked])
  const loadMarksData = useCallback(async (forceRefresh = false) => {
    if (hasFetchedMarks && !forceRefresh) return true

    // Demo mode: load demo marks
    if (isDemo) {
      const { DEMO_MARKS } = await import('../constants/demoData')
      const marksRows = Array.isArray(DEMO_MARKS?.subjects) ? DEMO_MARKS.subjects : []
      setMarksRows(marksRows.map(normalizeMarksSubject))
      setHasFetchedMarks(true)
      return true
    }

    // Don't pre-check session.token here — let the API call determine if session is expired.
    // The token might be loading from persistence or the check might be premature.
    // If the session is truly expired, the API will return a 401 and we'll handle it below.

    const snapshotOwner = {
      rollNumber: user.rollNumber,
      collegeId: session.collegeId,
      selectedSemester: session.selectedSemester,
      selectedProgram: session.selectedProgram,
    }

    try {
      setIsLoadingMarks(true)
      const [response, gradeData] = await Promise.allSettled([
        fetchConsolidatedMarks({ token: session.token, semesterId: session.selectedSemester, programId: session.selectedProgram, forceRefresh }),
        gradesEnabled
          ? fetchGradeList({ token: session.token, forceRefresh })
          : Promise.resolve(null),
      ])

      // Apply CGPA if available
      if (gradeData.status === 'fulfilled' && gradeData.value?.current_cgpa != null) {
        setCgpa(gradeData.value.current_cgpa)
      }

      if (response.status === 'rejected') throw response.reason
      let marksResponse = response.value
      let marksRows = Array.isArray(marksResponse?.subjects) ? marksResponse.subjects : []

      // An empty list is often a stale server cache or a portal hiccup
      // (the backend returns success + portal_error for those). Ask once more
      // with a fresh portal fetch before believing it.
      if (!marksRows.length && !forceRefresh) {
        try {
          marksResponse = await fetchConsolidatedMarks({ token: session.token, semesterId: session.selectedSemester, programId: session.selectedProgram, forceRefresh: true })
          marksRows = Array.isArray(marksResponse?.subjects) ? marksResponse.subjects : []
        } catch (retryError) {
          if (isSessionExpiredError(retryError)) throw retryError
        }
      }

      if (!marksRows.length) {
        // Don't overwrite good cached marks with an empty result
        const cachedMarks = loadMarksSnapshot(snapshotOwner)
        const portalError = marksResponse?.portal_error
        if (cachedMarks && Array.isArray(cachedMarks.subjects) && cachedMarks.subjects.length > 0) {
          setMarksRows(cachedMarks.subjects.map(normalizeMarksSubject))
          setMarksError('The portal didn\'t send marks just now. Showing your last saved marks; tap refresh to try again.')
        } else {
          setMarksRows([])
          if (portalError) setMarksError('The portal didn\'t send marks just now. Tap refresh to try again.')
        }
        setHasFetchedMarks(true)
        return true
      }

      // Cache marks for offline access, tagged with the student/semester/program they belong to
      persistMarksSnapshot(marksResponse, snapshotOwner)
      setMarksError('')

      setMarksRows(marksRows.map(normalizeMarksSubject))
      setHasFetchedMarks(true)
      return true
    } catch (error) {
      if (isSessionExpiredError(error)) { actions.logout(); navigate('/login', { replace: true }); return false }

      // Try to show cached marks if available for this same student, semester and program
      const cachedMarks = loadMarksSnapshot(snapshotOwner)
      if (cachedMarks && Array.isArray(cachedMarks.subjects) && cachedMarks.subjects.length > 0) {
        const marksRows = cachedMarks.subjects
        setMarksRows(marksRows.map(normalizeMarksSubject))
        setHasFetchedMarks(true)
        setMarksError(`${error?.message || 'Unable to load marks.'} Showing previously cached data.`)
        return true
      }

      setMarksError(error?.message || 'Unable to load marks right now.')
      return false
    } finally {
      setIsLoadingMarks(false)
    }
  }, [actions, gradesEnabled, hasFetchedMarks, isDemo, navigate, session.collegeId, session.selectedProgram, session.selectedSemester, session.token, user.rollNumber])

  // Refetch when the semester, program or session changes (e.g. the saved
  // session or semester is restored after this page has already loaded).
  const marksScopeKey = `${session.token || ''}|${session.selectedSemester || ''}|${session.selectedProgram || ''}|${isDemo}`
  const [loadedScopeKey, setLoadedScopeKey] = useState(marksScopeKey)
  if (loadedScopeKey !== marksScopeKey) {
    setLoadedScopeKey(marksScopeKey)
    setHasFetchedMarks(false)
    setMarksRows([])
    setMarksError('')
    setOpenCode('')
  }

  useEffect(() => {
    if (isLoadingMarks || hasFetchedMarks) return
    void loadMarksData(false)
  }, [hasFetchedMarks, isLoadingMarks, loadMarksData])

  const rest = ranked.filter((s) => s.rank > 3)
  const hasMoreRows = rest.length > 0 || pending.length > 0
  const showSkeleton = isLoadingMarks && !hasFetchedMarks
  return (
    <MotionConfig reducedMotion="user">
      <section className="space-y-3 pb-3">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h1 className="font-['Space_Grotesk'] text-2xl font-bold text-[#F7F4FF] sm:text-3xl">Marks</h1>
            <p className="mt-0.5 text-[11px] text-[#CFC5E8]">Internals out of 60 · ranked high to low</p>
          </div>
          <button
            type="button"
            onClick={() => { setMarksError(''); loadMarksData(true) }}
            disabled={isLoadingMarks}
            className="a75-press inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 text-[#D8D4E7] transition hover:bg-white/10 disabled:opacity-60"
            aria-label="Refresh marks"
          >
            <svg viewBox="0 0 24 24" className={`h-4 w-4 ${isLoadingMarks ? 'animate-spin' : ''}`}><path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" /></svg>
          </button>
        </header>
        {marksError ? (
          <div className="rounded-xl border border-[#FF5B5B]/40 bg-[#FF5B5B]/10 px-3 py-2 text-xs text-[#FFD4D4]">
            {marksError}
          </div>
        ) : null}
        {showSkeleton ? (
          <div className="space-y-3" aria-label="Loading marks">
            <div className="a75-card flex h-40 items-end gap-2 rounded-2xl p-3">
              {['h-16', 'h-24', 'h-12'].map((h) => <div key={h} className={`flex-1 animate-pulse rounded-t-xl bg-white/10 ${h}`} />)}
            </div>
            {[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-white/10" />)}
          </div>
        ) : null}
        {hasFetchedMarks && !ranked.length && !isLoadingMarks ? (
          <div className="a75-card rounded-2xl px-4 py-8 text-center">
            <p className="font-['Space_Grotesk'] text-base font-bold text-white">No marks yet</p>
            <p className="mt-1 text-xs text-[#CFC5E8]">Marks show up here once the portal publishes your internals.</p>
          </div>
        ) : null}
        {ranked.length ? (
          // One column on phones and tablets; from lg up the stats and podium sit
          // beside the rest of the ranking (one centered column when there is no rest).
          <div className={hasMoreRows
            ? 'space-y-3 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start lg:gap-5 lg:space-y-0'
            : 'space-y-3 md:mx-auto md:max-w-2xl'}
          >
            <div className="space-y-3 md:space-y-4">
              {stats ? (
                <div className="flex gap-2.5 px-0.5">
                  {gradesEnabled ? <StatSticker label="CGPA" value={cgpa != null ? Number(cgpa).toFixed(2) : '–'} tone="#4EF0A0" tilt={-1.5} /> : null}
                  <StatSticker label="AVERAGE" value={stats.average != null ? `${Math.round(stats.average)}%` : '–'} tone="#FFFFFF" tilt={1} />
                  <StatSticker label="CREDITS" value={formatMark(stats.credits)} tone="#FF916C" tilt={-0.5} />
                </div>
              ) : null}
              <Podium ranked={ranked} onOpen={setOpenCode} />
            </div>
            <div className="space-y-3">
              {hasMoreRows ? (
                <div className="space-y-2.5 md:space-y-3">
                  {rest.map((s) => <StickerRow key={s.subjectCode} subject={s} onOpen={setOpenCode} />)}
                  {pending.map((s) => <PendingRow key={s.subjectCode} subject={s} />)}
                </div>
              ) : null}
              <p className="px-1 text-center text-[10px] text-[#CFC5E8]/80 md:text-[11px]">
                Pass is 40 of 100: internals out of 60 plus the end-term paper (out of 100) scaled to 40.
              </p>
            </div>
          </div>
        ) : null}
      </section>
      <MarksSheet subject={openSubject} index={openIndex} count={ranked.length} onClose={closeSheet} onStep={stepSheet} />
    </MotionConfig>
  )
}
function Marks() {
  const { state: { session } } = useAppStore()
  return session.collegeId === 'cmr' ? <CmrMidExams /> : <IcfaiMarks />
}

export default Marks
