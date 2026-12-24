import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, RefreshCw } from 'lucide-react'
import { AnimatePresence, MotionConfig, motion as Motion } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import AttendanceOverviewCard from '../components/dashboard/AttendanceOverviewCard'
import SubjectRow from '../components/dashboard/SubjectRow'
import TargetCard from '../components/dashboard/TargetCard'
import TermPicker from '../components/dashboard/TermPicker'
import { FollowCreatorCard } from '../components/common/FollowCreatorBanner'
import Walkthrough, { hasCompletedWalkthrough } from '../components/common/Walkthrough'
import DemoWalkthrough, { hasDemoWalkthroughCompleted } from '../components/common/DemoWalkthrough'
import useAppStore from '../hooks/useAppStore'
import { fetchAttendance, isSessionExpiredError } from '../services/attendanceApi'
import { shouldRefreshCmrAttendanceOnForeground } from '../services/cmrAttendanceRefresh'
import { calculatePrediction } from '../utils/calculations'
import { loadAttendanceSnapshot } from '../services/sessionPersistence'
import StaleDataBadge from '../components/common/StaleDataBadge'
import { collegeSupports } from '../colleges/registry'
import ArcadeBanner from '../components/arcade/ArcadeBanner'
import ShopBanner from '../components/shop/ShopBanner'
import ContributionSlot from '../components/support/ContributionSlot'
import { fetchActiveAdvertisement } from '../services/advertisementApi'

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
  const lastCmrAttendanceRefreshAtRef = useRef(Date.now())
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
          classesLeftKnown: acc.classesLeftKnown && s.classesLeft !== null && s.classesLeft !== undefined,
        }),
        { totalClasses: 0, totalAttended: 0, totalClassesLeft: 0, classesLeftKnown: true },
      ),
    [subjects],
  )
  // Riskiest first (lowest percentage), so the two shown
  // before "Show all" are the ones that need attention.
  const subjectsByRisk = useMemo(
    () => [...subjects].sort((a, b) => (Number(a.percentage) || 0) - (Number(b.percentage) || 0)),
    [subjects],
  )
  const subjectsBelowTarget = useMemo(
    () => subjects.filter((s) => Number(s.percentage) < selectedTarget).length,
    [subjects, selectedTarget],
  )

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
      if (session.collegeId === 'cmr') lastCmrAttendanceRefreshAtRef.current = Date.now()
    } catch (error) {
      if (isSessionExpiredError(error)) { actions.logout(); window.localStorage.removeItem('attend75.selectedSemester'); window.localStorage.removeItem('attend75.selectedProgram'); navigate('/login', { replace: true }); return }
      actions.setError(error.message)
    } finally { actions.setLoading(false) }
  }, [actions, isDemo, navigate, session.collegeId, session.selectedProgram, session.selectedSemester, session.token, user.rollNumber])

  // CMR attendance changes throughout the day. When the installed app or tab
  // returns from the background, fetch the profile again instead of requiring
  // a logout/login. The cooldown prevents rapid app switching from hammering DHONDI.
  useEffect(() => {
    if (isDemo || session.collegeId !== 'cmr' || !session.token) return undefined

    const refreshWhenVisible = () => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (!shouldRefreshCmrAttendanceOnForeground({
        collegeId: session.collegeId,
        lastRefreshAt: lastCmrAttendanceRefreshAtRef.current,
        now,
      })) return

      // Reserve the refresh before starting it so duplicate visibility events
      // cannot issue concurrent force-refresh requests.
      lastCmrAttendanceRefreshAtRef.current = now
      void handleRefresh()
    }

    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => document.removeEventListener('visibilitychange', refreshWhenVisible)
  }, [handleRefresh, isDemo, session.collegeId, session.token])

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

  // Attendance card: percentage clamped to 0–100
  const bounded = Math.max(0, Math.min(100, overallPercentage))
  const headline =
    status === 'safe'
      ? `You're clear of the ${selectedTarget}% line with room to spare.`
      : status === 'borderline'
        ? `Close to the ${selectedTarget}% line.`
        : `Need more classes for ${selectedTarget}%.`

  // Stats: show only the relevant prediction number — never both together
  // Semester-end view when classes left is known (see calculatePrediction)
  const mobileStats = []
  mobileStats.push({ label: 'Target', value: `${selectedTarget}%`, color: '#6CB4FF' })
  mobileStats.push({ label: 'Attended', value: `${totals.totalAttended}/${totals.totalClasses}`, color: '#4EF0A0' })
  mobileStats.push({ label: 'Classes Left', value: totals.classesLeftKnown ? totals.totalClassesLeft : '—', color: '#F7F4FF' })
  if (prediction.showCanMiss) {
    mobileStats.push({ label: 'Can Miss', value: Math.max(0, prediction.canMiss), color: '#4EF0A0' })
  } else {
    mobileStats.push({ label: 'To Attend', value: Math.max(0, prediction.toAttend), color: '#FFB23E' })
  }

  // Calculate max possible percentage for disabling unreachable targets
  const maxPossiblePercentage = useMemo(() => {
    const attended = totals.totalAttended
    const conducted = totals.totalClasses
    // Unknown remaining classes: don't block any target as unreachable
    if (!totals.classesLeftKnown) return 100
    const left = totals.totalClassesLeft
    const finalConducted = conducted + left
    if (finalConducted <= 0) return 100
    return ((attended + left) / finalConducted) * 100
  }, [totals])

  return (
    <section className="md:py-0">
      {/* One layout: a single column on phones and tablets, two columns from lg up */}
      <MotionConfig reducedMotion="user">
      <div className="a75-rise space-y-2.5 md:space-y-4">
        {/* Header */}
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-2xl font-extrabold text-[#F7F4FF] md:text-3xl">Dashboard</h1>
          <p className="text-[10px] text-[#C7C0E2]"><StaleDataBadge cachedAt={loadAttendanceSnapshot({ rollNumber: user.rollNumber, collegeId: session.collegeId, selectedSemester: session.selectedSemester, selectedProgram: session.selectedProgram })?.cachedAt} isRefreshing={ui.isLoading} /></p>
        </div>

        {ui.error ? (
          <div className="rounded-lg border border-[#FF5B5B]/40 bg-[#FF5B5B]/15 px-3 py-1.5 text-[11px] text-[#F7F4FF]">{ui.error}</div>
        ) : null}

        {/* Contribution slot: the daily contribution card, then club events and messages, 5 s each */}
        <ContributionSlot />

        {/* Quick stats banner — replaced by ad banner when an active ad exists */}
        {activeAd ? (
          <div data-walkthrough="quick-stats" className="relative overflow-hidden rounded-xl ring-1 ring-white/5 md:bg-[#1E1A33]">
            {/* Sponsored label */}
            <span className="absolute left-2 top-1.5 z-10 rounded-full bg-black/50 px-2 py-0.5 text-[8px] font-bold uppercase tracking-wide text-white/60">
              Sponsored
            </span>
            {activeAd.link_url ? (
              <a href={activeAd.link_url} target="_blank" rel="noopener noreferrer" className="block">
                {activeAd.media_type === 'video' ? (
                  <video
                    src={`${AD_MEDIA_BASE}/uploads/ads/${activeAd.file_path}`}
                    className="h-[72px] w-full object-cover md:h-[96px] md:object-contain"
                    muted autoPlay loop playsInline
                  />
                ) : (
                  <img
                    src={`${AD_MEDIA_BASE}/uploads/ads/${activeAd.file_path}`}
                    alt={activeAd.advertiser_name || 'Sponsored'}
                    className="h-[72px] w-full object-cover md:h-[96px] md:object-contain"
                  />
                )}
              </a>
            ) : (
              activeAd.media_type === 'video' ? (
                <video
                  src={`${AD_MEDIA_BASE}/uploads/ads/${activeAd.file_path}`}
                  className="h-[72px] w-full object-cover md:h-[96px] md:object-contain"
                  muted autoPlay loop playsInline
                />
              ) : (
                <img
                  src={`${AD_MEDIA_BASE}/uploads/ads/${activeAd.file_path}`}
                  alt={activeAd.advertiser_name || 'Sponsored'}
                  className="h-[72px] w-full object-cover md:h-[96px] md:object-contain"
                />
              )
            )}
          </div>
        ) : (
          null
        )}

        {/* From lg up: attendance, arcade and follow cards on the left, subjects on the right */}
        <div className={`a75-rise space-y-2.5 transition-opacity duration-300 md:space-y-4 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:grid-rows-[auto_auto_1fr] lg:items-start lg:gap-4 lg:space-y-0 ${ui.isLoading ? 'opacity-60' : ''}`}>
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
              isAboveTarget={prediction.showCanMiss}
              canMiss={prediction.canMiss}
              toAttend={prediction.toAttend}
              maxPossible={maxPossiblePercentage}
            />
          )}
        />

        {/* Arcade and shop cards share one grid cell, so the lg layout keeps its rows */}
        <div className="space-y-2.5 md:space-y-4">
          {arcadeEnabled ? <ArcadeBanner /> : null}
          <ShopBanner />
        </div>

        {/* Subjects: two on phones until "Show all", every subject from md up */}
        <div ref={subjectsListRef} data-walkthrough="subjects-list" className="a75-card scroll-mt-4 rounded-2xl p-3 md:scroll-mt-28 md:p-4 lg:col-start-2 lg:row-span-3 lg:row-start-1">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-extrabold text-[#F7F4FF] md:text-base">Subjects</h2>
              <p className="text-[9px] text-[#CFC5E8]">Ranked by risk</p>
            </div>
            <span className="text-[11px] font-bold text-[#CFC5E8]">{subjects.length}</span>
          </div>
          <div className="mt-2 space-y-1.5">
            {subjectsByRisk.slice(0, SUBJECTS_PREVIEW).map((subject) => (
              <SubjectRow key={subject.id} subject={subject} selectedTarget={selectedTarget} isDemo={isDemo} />
            ))}
          </div>
          {subjectsByRisk.length > SUBJECTS_PREVIEW ? (
            <div className="hidden space-y-1.5 pt-1.5 md:block">
              {subjectsByRisk.slice(SUBJECTS_PREVIEW).map((subject) => (
                <SubjectRow key={subject.id} subject={subject} selectedTarget={selectedTarget} isDemo={isDemo} />
              ))}
            </div>
          ) : null}
          <AnimatePresence initial={false}>
            {showAllSubjects && subjectsByRisk.length > SUBJECTS_PREVIEW ? (
              <Motion.div
                key="more-subjects"
                id="more-subjects"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                className="overflow-hidden md:hidden"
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
              className="a75-btn mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.06] py-2 text-[11px] font-bold text-[#F7F4FF] md:hidden"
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
