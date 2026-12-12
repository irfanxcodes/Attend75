import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, Flag, RefreshCw, Send } from 'lucide-react'
import { AnimatePresence, MotionConfig, motion as Motion } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import AttendanceCircle from '../components/dashboard/AttendanceCircle'
import Header from '../components/dashboard/Header'
import PredictionCard from '../components/dashboard/PredictionCard'
import SubjectList from '../components/dashboard/SubjectList'
import AttendanceOverviewCard from '../components/dashboard/AttendanceOverviewCard'
import SubjectRow from '../components/dashboard/SubjectRow'
import TargetCard from '../components/dashboard/TargetCard'
import TermPicker from '../components/dashboard/TermPicker'
import InstagramButton from '../components/common/InstagramButton'
import { FollowCreatorCard } from '../components/common/FollowCreatorBanner'
import Walkthrough, { hasCompletedWalkthrough } from '../components/common/Walkthrough'
import DemoWalkthrough, { hasDemoWalkthroughCompleted } from '../components/common/DemoWalkthrough'
import useAppStore from '../hooks/useAppStore'
import { fetchAttendance, fetchMailsSentCount, isSessionExpiredError } from '../services/attendanceApi'
import { calculatePrediction } from '../utils/calculations'
import { calculateTotalAbsents } from '../utils/dashboardMetrics'
import { loadAttendanceSnapshot } from '../services/sessionPersistence'
import StaleDataBadge from '../components/common/StaleDataBadge'
import ArcadeBanner from '../components/arcade/ArcadeBanner'
import SupportCard from '../components/support/SupportCard'
import { fetchActiveAdvertisement } from '../services/advertisementApi'
import { collegeSupports } from '../colleges/registry'

const AD_MEDIA_BASE = import.meta.env.DEV
  ? 'http://127.0.0.1:8000'
  : (String(import.meta.env.VITE_API_BASE_URL || '').trim() || '/api')

const SUBJECTS_PREVIEW = 2
function Dashboard() {
  const navigate = useNavigate()
  const {
    state: {
      attendance: { overallPercentage, subjects },
      session,
      selectedTarget,
      ui,
      user,
    },
    actions,
  } = useAppStore()

  const isDemo = user.authProvider === 'demo'
  const facultyEnabled = collegeSupports(session.capabilities, 'facultyContacts')
  const arcadeEnabled = collegeSupports(session.capabilities, 'arcade')
  const walkthroughEnabled = ['attendanceHistory', 'studyTools', 'notices', 'marks']
    .every((feature) => collegeSupports(session.capabilities, feature))
  const [showWalkthrough, setShowWalkthrough] = useState(() => {
    if (user.authProvider === 'demo' || !walkthroughEnabled) return false
    // ?tour in the address replays it (for trying it out or showing a friend).
    const replay = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('tour')
    // Otherwise only first-time users see it.
    return replay || !hasCompletedWalkthrough()
  })
  const [showDemoWalkthrough, setShowDemoWalkthrough] = useState(() => {
    return isDemo && !hasDemoWalkthroughCompleted()
  })

  const prediction = useMemo(() => calculatePrediction(subjects, selectedTarget), [subjects, selectedTarget])
  const hasSyncedSavedSemester = useRef(false)
  const [mailsSent, setMailsSent] = useState(0)
  const [activeAd, setActiveAd] = useState(null)
  const subjectsListRef = useRef(null)
  const [showAllSubjects, setShowAllSubjects] = useState(false)
  const totals = useMemo(
    () =>
      subjects.reduce(
        (acc, s) => ({
          totalClasses: acc.totalClasses + s.totalClasses,
          totalAttended: acc.totalAttended + s.attendedClasses,
          totalClassesLeft: acc.totalClassesLeft + (s.classesLeft || 0),
        }),
        { totalClasses: 0, totalAttended: 0, totalClassesLeft: 0 },
      ),
    [subjects],
  )
  // Mobile list: riskiest first (lowest percentage), so the two shown
  // before "Show all" are the ones that need attention.
  const subjectsByRisk = useMemo(
    () => [...subjects].sort((a, b) => (Number(a.percentage) || 0) - (Number(b.percentage) || 0)),
    [subjects],
  )
  const totalAbsents = useMemo(() => calculateTotalAbsents(subjects), [subjects])
  const subjectsBelowTarget = useMemo(
    () => subjects.filter((s) => Number(s.percentage) < selectedTarget).length,
    [subjects, selectedTarget],
  )

  useEffect(() => {
    if (!session.token || isDemo || !facultyEnabled) { setMailsSent(0); return }
    fetchMailsSentCount(session.token).then(setMailsSent)
  }, [session.token, subjects, isDemo, facultyEnabled])

  // Fetch active advertisement — silently falls back to null if none
  useEffect(() => {
    fetchActiveAdvertisement().then(setActiveAd)
  }, [])

  const status = useMemo(() => {
    if (overallPercentage >= selectedTarget) return 'safe'
    if (overallPercentage >= 60) return 'borderline'
    return 'danger'
  }, [overallPercentage, selectedTarget])

  const handleRefresh = useCallback(async () => {
    if (isDemo) return
    try {
      actions.setLoading(true); actions.setError('')
      const result = await fetchAttendance({ token: session.token, semesterId: session.selectedSemester, programId: session.selectedProgram, forceRefresh: true })
      // Tag the cached snapshot with the semester/program setSessionSemesters stores below
      actions.setAttendanceData(result.attendanceData, { rollNumber: user.rollNumber, collegeId: session.collegeId, selectedSemester: result.selectedSemester, selectedProgram: result.selectedProgram })
      actions.setSessionSemesters(result.semesters, result.selectedSemester, result.programs, result.selectedProgram)
      if (result.selectedSemester) window.localStorage.setItem('attend75.selectedSemester', result.selectedSemester)
      if (result.selectedProgram) window.localStorage.setItem('attend75.selectedProgram', result.selectedProgram)
    } catch (error) {
      if (isSessionExpiredError(error)) { actions.logout(); window.localStorage.removeItem('attend75.selectedSemester'); window.localStorage.removeItem('attend75.selectedProgram'); navigate('/login', { replace: true }); return }
      actions.setError(error.message)
    } finally { actions.setLoading(false) }
  }, [actions, isDemo, navigate, session.collegeId, session.selectedProgram, session.selectedSemester, session.token, user.rollNumber])

  const handleSemesterChange = useCallback(async (semesterId) => {
    actions.setSelectedSemester(semesterId)
    window.localStorage.setItem('attend75.selectedSemester', semesterId)
    try {
      actions.setLoading(true); actions.setError('')
      const result = await fetchAttendance({ token: session.token, semesterId, programId: session.selectedProgram })
      actions.setAttendanceData(result.attendanceData, { rollNumber: user.rollNumber, collegeId: session.collegeId, selectedSemester: result.selectedSemester || semesterId, selectedProgram: result.selectedProgram })
      actions.setSessionSemesters(result.semesters, result.selectedSemester || semesterId, result.programs, result.selectedProgram)
    } catch (error) {
      if (isSessionExpiredError(error)) { actions.logout(); window.localStorage.removeItem('attend75.selectedSemester'); window.localStorage.removeItem('attend75.selectedProgram'); navigate('/login', { replace: true }); return }
      actions.setError(error.message)
    } finally { actions.setLoading(false) }
  }, [actions, navigate, session.collegeId, session.selectedProgram, session.token, user.rollNumber])

  const handleProgramChange = useCallback(async (programId) => {
    actions.setSelectedProgram(programId)
    window.localStorage.setItem('attend75.selectedProgram', programId)
    try {
      actions.setLoading(true); actions.setError('')
      const result = await fetchAttendance({ token: session.token, semesterId: session.selectedSemester, programId })
      actions.setAttendanceData(result.attendanceData, { rollNumber: user.rollNumber, collegeId: session.collegeId, selectedSemester: result.selectedSemester, selectedProgram: result.selectedProgram || programId })
      actions.setSessionSemesters(result.semesters, result.selectedSemester, result.programs, result.selectedProgram || programId)
    } catch (error) {
      if (isSessionExpiredError(error)) { actions.logout(); window.localStorage.removeItem('attend75.selectedSemester'); window.localStorage.removeItem('attend75.selectedProgram'); navigate('/login', { replace: true }); return }
      actions.setError(error.message)
    } finally { actions.setLoading(false) }
  }, [actions, navigate, session.collegeId, session.selectedSemester, session.token, user.rollNumber])

  useEffect(() => {
    if (hasSyncedSavedSemester.current) return
    if (!session.token || !session.semesters.length || isDemo) return
    hasSyncedSavedSemester.current = true
    const savedSemester = window.localStorage.getItem('attend75.selectedSemester')
    const savedProgram = window.localStorage.getItem('attend75.selectedProgram')
    const isSemesterValid = session.semesters.some((s) => s.id === savedSemester)
    const isProgramValid = !savedProgram || session.programs.some((p) => p.id === savedProgram)
    // Portal already selected the right semester (or user has nothing saved) — just sync localStorage and done
    if ((!savedSemester || savedSemester === session.selectedSemester) && (!savedProgram || savedProgram === session.selectedProgram)) {
      if (session.selectedSemester) window.localStorage.setItem('attend75.selectedSemester', session.selectedSemester)
      if (session.selectedProgram) window.localStorage.setItem('attend75.selectedProgram', session.selectedProgram)
      return
    }
    // User has a valid saved semester/program that differs from the portal default — re-fetch for it
    const nextSemesterId = (isSemesterValid && savedSemester) ? savedSemester : session.selectedSemester
    const nextProgramId = (isProgramValid && savedProgram) ? savedProgram : session.selectedProgram
    if (nextSemesterId && nextSemesterId !== session.selectedSemester) actions.setSelectedSemester(nextSemesterId)
    if (isProgramValid && savedProgram) actions.setSelectedProgram(savedProgram)
    void (async () => {
      try {
        actions.setLoading(true); actions.setError('')
        const result = await fetchAttendance({ token: session.token, semesterId: nextSemesterId, programId: nextProgramId })
        const syncedSemesterId = result.selectedSemester || session.selectedSemester || nextSemesterId
        const syncedProgramId = result.selectedProgram || session.selectedProgram || nextProgramId
        actions.setAttendanceData(result.attendanceData, { rollNumber: user.rollNumber, collegeId: session.collegeId, selectedSemester: syncedSemesterId, selectedProgram: syncedProgramId })
        actions.setSessionSemesters(
          result.semesters,
          syncedSemesterId,
          result.programs,
          syncedProgramId,
        )
      } catch (error) {
        if (isSessionExpiredError(error)) { actions.logout(); window.localStorage.removeItem('attend75.selectedSemester'); window.localStorage.removeItem('attend75.selectedProgram'); navigate('/login', { replace: true }); return }
        actions.setError(error.message)
      } finally { actions.setLoading(false) }
    })()
  }, [actions, isDemo, navigate, session.collegeId, session.programs, session.selectedProgram, session.selectedSemester, session.semesters, session.token, user.rollNumber])

  // Recovery for sessions saved with an empty semester list (an older bug when
  // picking a semester with no data): ask the backend for the semester list once
  // per app load so the semester picker comes back.
  const semesterRecoveryTriedRef = useRef(false)
  useEffect(() => {
    if (isDemo || !session.token || session.semesters.length > 0) return
    if (semesterRecoveryTriedRef.current) return
    semesterRecoveryTriedRef.current = true
    void (async () => {
      try {
        const result = await fetchAttendance({ token: session.token, programId: session.selectedProgram })
        if (!result.semesters?.length) return
        if (result.selectedSemester) window.localStorage.setItem('attend75.selectedSemester', result.selectedSemester)
        actions.setAttendanceData(result.attendanceData, { rollNumber: user.rollNumber, collegeId: session.collegeId, selectedSemester: result.selectedSemester, selectedProgram: result.selectedProgram })
        actions.setSessionSemesters(result.semesters, result.selectedSemester, result.programs, result.selectedProgram)
      } catch {
        // Leave the screen as it is; normal fetches still show their own errors.
      }
    })()
  }, [actions, isDemo, session.collegeId, session.selectedProgram, session.semesters.length, session.token, user.rollNumber])

  // Mobile attendance card: percentage clamped to 0–100
  const bounded = Math.max(0, Math.min(100, overallPercentage))
  const headline =
    status === 'safe'
      ? `You're clear of the ${selectedTarget}% line with room to spare.`
      : status === 'borderline'
        ? `Close to the ${selectedTarget}% line.`
        : `Need more classes for ${selectedTarget}%.`

  // Mobile stats: show only the relevant prediction number — never both together
  // Use current % vs target to decide: at/above target → canMiss, below → toAttend
  const mobileStats = []
  mobileStats.push({ label: 'Target', value: `${selectedTarget}%`, color: '#6CB4FF' })
  mobileStats.push({ label: 'Attended', value: totals.totalAttended, color: '#4EF0A0' })
  mobileStats.push({ label: 'Classes Left', value: totals.totalClassesLeft, color: '#F7F4FF' })
  if (overallPercentage >= selectedTarget) {
    mobileStats.push({ label: 'Can Miss', value: Math.max(0, prediction.canMiss), color: '#4EF0A0' })
  } else {
    mobileStats.push({ label: 'To Attend', value: Math.max(0, prediction.toAttend), color: '#FFB23E' })
  }

  // Calculate max possible percentage for disabling unreachable targets
  const maxPossiblePercentage = useMemo(() => {
    const attended = totals.totalAttended
    const conducted = totals.totalClasses
    const left = totals.totalClassesLeft
    const finalConducted = conducted + left
    if (finalConducted <= 0) return 100
    return ((attended + left) / finalConducted) * 100
  }, [totals])

  return (
    <section className="md:py-0">
      {/* ===== MOBILE LAYOUT ===== */}
      <MotionConfig reducedMotion="user">
      <div className="a75-rise space-y-2.5 md:hidden">
        {/* Header */}
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-2xl font-extrabold text-[#F7F4FF]">Dashboard</h1>
          <p className="text-[10px] text-[#C7C0E2]"><StaleDataBadge cachedAt={loadAttendanceSnapshot({ rollNumber: user.rollNumber, collegeId: session.collegeId, selectedSemester: session.selectedSemester, selectedProgram: session.selectedProgram })?.cachedAt} isRefreshing={ui.isLoading} /></p>
        </div>

        {ui.error ? (
          <div className="rounded-lg border border-[#FF5B5B]/40 bg-[#FF5B5B]/15 px-3 py-1.5 text-[11px] text-[#F7F4FF]">{ui.error}</div>
        ) : null}

        {/* Support card — daily-rotating contribution card */}
        <SupportCard />

        {/* Quick stats banner — replaced by ad banner when an active ad exists */}
        {activeAd ? (
          <div data-walkthrough="quick-stats" className="relative overflow-hidden rounded-xl ring-1 ring-white/5">
            {/* Sponsored label */}
            <span className="absolute left-2 top-1.5 z-10 rounded-full bg-black/50 px-2 py-0.5 text-[8px] font-bold uppercase tracking-wide text-white/60">
              Sponsored
            </span>
            {activeAd.link_url ? (
              <a href={activeAd.link_url} target="_blank" rel="noopener noreferrer" className="block">
                {activeAd.media_type === 'video' ? (
                  <video
                    src={`${AD_MEDIA_BASE}/uploads/ads/${activeAd.file_path}`}
                    className="h-[72px] w-full object-cover"
                    muted autoPlay loop playsInline
                  />
                ) : (
                  <img
                    src={`${AD_MEDIA_BASE}/uploads/ads/${activeAd.file_path}`}
                    alt={activeAd.advertiser_name || 'Sponsored'}
                    className="h-[72px] w-full object-cover"
                  />
                )}
              </a>
            ) : (
              activeAd.media_type === 'video' ? (
                <video
                  src={`${AD_MEDIA_BASE}/uploads/ads/${activeAd.file_path}`}
                  className="h-[72px] w-full object-cover"
                  muted autoPlay loop playsInline
                />
              ) : (
                <img
                  src={`${AD_MEDIA_BASE}/uploads/ads/${activeAd.file_path}`}
                  alt={activeAd.advertiser_name || 'Sponsored'}
                  className="h-[72px] w-full object-cover"
                />
              )
            )}
          </div>
        ) : (
          null
        )}

        <div className={`a75-rise space-y-2.5 transition-opacity duration-300 ${ui.isLoading ? 'opacity-60' : ''}`}>
        <AttendanceOverviewCard
          percentage={bounded}
          target={selectedTarget}
          status={status}
          headline={headline}
          stats={mobileStats}
          subjectsBelowTarget={subjectsBelowTarget}
          onShowBelowTarget={() => {
            if (subjectsBelowTarget > SUBJECTS_PREVIEW) setShowAllSubjects(true)
            subjectsListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }}
          topRight={(
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={ui.isLoading}
                aria-label="Refresh attendance"
                className="a75-btn flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.06] text-[#D8D4E7] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${ui.isLoading ? 'animate-spin' : ''}`} />
              </button>
              <TermPicker
                compact
                programs={session.programs}
                selectedProgram={session.selectedProgram}
                semesters={session.semesters}
                selectedSemester={session.selectedSemester}
                onProgramChange={handleProgramChange}
                onSemesterChange={handleSemesterChange}
                isLoading={ui.isLoading}
              />
            </div>
          )}
          footer={(
            <TargetCard
              attached
              target={selectedTarget}
              onChange={actions.setSelectedTarget}
              isAboveTarget={overallPercentage >= selectedTarget}
              canMiss={prediction.canMiss}
              toAttend={prediction.toAttend}
              maxPossible={maxPossiblePercentage}
            />
          )}
        />

        {/* Arcade banner */}
        {arcadeEnabled ? <ArcadeBanner /> : null}

        {/* Subjects - mobile compact */}
        <div ref={subjectsListRef} data-walkthrough="subjects-list" className="a75-card scroll-mt-4 rounded-2xl p-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-extrabold text-[#F7F4FF]">Subjects</h2>
              <p className="text-[9px] text-[#CFC5E8]">Ranked by risk</p>
            </div>
            <span className="text-[11px] font-bold text-[#CFC5E8]">{subjects.length}</span>
          </div>
          <div className="mt-2 space-y-1.5">
            {subjectsByRisk.slice(0, SUBJECTS_PREVIEW).map((subject) => (
              <SubjectRow key={subject.id} subject={subject} selectedTarget={selectedTarget} isDemo={isDemo} />
            ))}
          </div>
          <AnimatePresence initial={false}>
            {showAllSubjects && subjectsByRisk.length > SUBJECTS_PREVIEW ? (
              <Motion.div
                key="more-subjects"
                id="more-subjects"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                className="overflow-hidden"
              >
                <div className="space-y-1.5 pt-1.5">
                  {subjectsByRisk.slice(SUBJECTS_PREVIEW).map((subject) => (
                    <SubjectRow key={subject.id} subject={subject} selectedTarget={selectedTarget} isDemo={isDemo} />
                  ))}
                </div>
              </Motion.div>
            ) : null}
          </AnimatePresence>
          {subjectsByRisk.length > SUBJECTS_PREVIEW ? (
            <button
              type="button"
              onClick={() => setShowAllSubjects((open) => !open)}
              aria-expanded={showAllSubjects}
              aria-controls="more-subjects"
              className="a75-btn mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.06] py-2 text-[11px] font-bold text-[#F7F4FF]"
            >
              {showAllSubjects ? 'Show less' : `Show all ${subjectsByRisk.length} subjects`}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${showAllSubjects ? 'rotate-180' : ''}`} strokeWidth={2.4} />
            </button>
          ) : null}
        </div>
        {/* Follow the creator - inline card, hidden for good once dismissed */}
        <FollowCreatorCard />
        </div>
      </div>
      </MotionConfig>

      {/* ===== DESKTOP LAYOUT (unchanged) ===== */}
      <div className="hidden space-y-3 md:block">
        <Header target={selectedTarget} />

        {ui.error ? (
          <div className="rounded-xl border border-[#FF5B5B]/40 bg-[#FF5B5B]/15 px-3 py-2 text-xs text-[#F7F4FF]">{ui.error}</div>
        ) : null}

        <div className="flex items-center gap-3">
          {/* Program selector (desktop) - only show if student has multiple programs */}
          {session.programs.length > 0 ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#4A466A] px-3 py-2 shadow-sm">
              <label htmlFor="program-select-desktop" className="text-[11px] font-semibold text-[#9F9AB5]">Program</label>
              <select
                id="program-select-desktop"
                value={session.selectedProgram || ''}
                onChange={(event) => handleProgramChange(event.target.value)}
                disabled={ui.isLoading}
                className="min-w-[150px] rounded-lg border border-white/15 bg-[#565275] px-2.5 py-1 text-[11px] font-semibold text-[#F7F4FF] outline-none transition-colors focus:border-[#6CB4FF] disabled:opacity-60"
              >
                {session.programs.map((prog) => (<option key={prog.id} value={prog.id}>{prog.label}</option>))}
              </select>
            </div>
          ) : null}

          {/* Semester selector (desktop) */}
          <div data-walkthrough="desktop-semester-selector" className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#4A466A] px-3 py-2 shadow-sm">
            <label htmlFor="semester-select-desktop" className="text-[11px] font-semibold text-[#9F9AB5]">Semester</label>
            <select
              id="semester-select-desktop"
              value={session.selectedSemester || ''}
              onChange={(event) => handleSemesterChange(event.target.value)}
              disabled={ui.isLoading || !session.semesters.length}
              className="min-w-[130px] rounded-lg border border-white/15 bg-[#565275] px-2.5 py-1 text-[11px] font-semibold text-[#F7F4FF] outline-none transition-colors focus:border-[#FF916C] disabled:opacity-60"
            >
              {!session.semesters.length ? <option value="">No semesters</option> : null}
              {session.semesters.map((sem) => (<option key={sem.id} value={sem.id}>{sem.label}</option>))}
            </select>
          </div>

          <div data-walkthrough="desktop-quick-stats" className={`grid flex-1 gap-2.5 ${facultyEnabled ? 'grid-cols-3' : 'grid-cols-2'}`}>
            <div className="flex items-center gap-2.5 rounded-xl bg-[#4A466A] px-3 py-2 shadow-sm ring-1 ring-black/5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#6B4A4A] text-[#FF9E6C]"><AlertTriangle className="h-4 w-4" strokeWidth={2.4} /></span>
              <div className="min-w-0"><p className="text-lg font-extrabold leading-tight text-[#F7F4FF]">{subjectsBelowTarget}</p><p className="truncate text-[10px] font-medium text-[#9F9AB5]">below target</p></div>
            </div>
            <div className="flex items-center gap-2.5 rounded-xl bg-[#4A466A] px-3 py-2 shadow-sm ring-1 ring-black/5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#7E4A68] text-[#FF695E]"><Flag className="h-4 w-4" strokeWidth={2.2} /></span>
              <div className="min-w-0"><p className="text-lg font-extrabold leading-tight text-[#F7F4FF]">{totalAbsents}</p><p className="truncate text-[10px] font-medium text-[#9F9AB5]">total absents</p></div>
            </div>
            {facultyEnabled ? (
              <div className="flex items-center gap-2.5 rounded-xl bg-[#4A466A] px-3 py-2 shadow-sm ring-1 ring-black/5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#4A5C78] text-[#6CB4FF]"><Send className="h-4 w-4" strokeWidth={2.2} /></span>
                <div className="min-w-0"><p className="text-lg font-extrabold leading-tight text-[#F7F4FF]">{mailsSent}</p><p className="truncate text-[10px] font-medium text-[#9F9AB5]">emails sent</p></div>
              </div>
            ) : null}
          </div>
        </div>

        <div data-walkthrough="desktop-attendance-ring" className="grid gap-2.5 xl:grid-cols-[1fr_340px]">
          {/* Support card — desktop */}
          <div className="xl:col-span-2">
            <SupportCard />
          </div>
          <AttendanceCircle
            percentage={overallPercentage}
            totalClasses={totals.totalClasses}
            totalAttended={totals.totalAttended}
            classesLeft={totals.totalClassesLeft}
            canMiss={prediction.canMiss}
            toAttend={prediction.toAttend}
            status={status}
            target={selectedTarget}
            onRefresh={handleRefresh}
            isRefreshing={ui.isLoading}
          />
          <PredictionCard
            selectedTarget={selectedTarget}
            prediction={prediction}
            totals={totals}
            onChangeTarget={actions.setSelectedTarget}
          />
        </div>

        {/* Arcade banner - desktop */}
        {arcadeEnabled ? <ArcadeBanner /> : null}

        <div data-walkthrough="desktop-subjects-list">
          <SubjectList subjects={subjects} target={selectedTarget} />
        </div>

        <div className="flex items-center justify-end gap-2 px-1 pb-0.5">
          <span className="text-[10px] text-[#9F9AB5]">Follow us</span>
          <InstagramButton className="h-6 w-6 bg-[#4A466A]" iconClassName="h-3 w-3" />
        </div>
      </div>


      {/* Interactive walkthrough for first-time users */}
      {showWalkthrough ? (
        <Walkthrough onComplete={() => setShowWalkthrough(false)} />
      ) : null}

      {/* Demo walkthrough for guest explorers */}
      {showDemoWalkthrough ? (
        <DemoWalkthrough onComplete={() => {
          setShowDemoWalkthrough(false)
        }} />
      ) : null}
    </section>
  )
}

export default Dashboard
