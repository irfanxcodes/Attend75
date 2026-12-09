import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BellRing, CalendarClock, Download, Music2, User, Users } from 'lucide-react'
import { MotionConfig, motion as Motion } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { INSTAGRAM_URL } from '../components/common/FollowCreatorBanner'
import { StatSticker } from '../components/marks/MarksPodium'
import { ConfirmLogoutSheet, FeedbackSticker, FlipSticker, HelpSticker, INK, IdSticker, LogoutSticker, SavedPill, SectionTitle } from '../components/profile/ProfileStickers'
import useAppStore from '../hooks/useAppStore'
import { fetchUserRating, submitFeedback, submitRating } from '../services/attendanceApi'
import { useInstallPrompt } from '../pwa/useInstallPrompt'
import { getPreferences, updatePreferences } from '../services/pushApi'
import { requestPushSubscription, isPushSubscribed, getNotificationPermission, ensurePushRegistered, isIOSDevice, isStandalonePWA } from '../pwa/push/subscribe'
import { calculatePrediction } from '../utils/calculations'
import { isSplashSoundEnabled, splashSoundSupport } from '../utils/splashSound'

const GRAPH_PAPER = {
  backgroundImage:
    'linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)',
  backgroundSize: '18px 18px',
}
const LEAD_TIME_OPTIONS = [10, 15, 30, 60]
const SOUND_DESC = {
  yes: 'Plays when the app opens',
  install: 'Plays only in the installed app, not the browser',
  never: 'Not available on iPhone or iPad',
}
const SOUND_PREF_KEY = 'attend75.sound'

/** How to allow notifications again on this device, once they are blocked. */
function unblockSteps() {
  const ua = navigator.userAgent || ''
  if (isIOSDevice()) return ['Open the iPhone Settings app', 'Notifications → Attend75', 'Turn on Allow Notifications']
  if (/Android/i.test(ua) && isStandalonePWA()) return ['Long-press the Attend75 icon → App info', 'Notifications → turn them on', 'Come back here']
  if (/Android/i.test(ua)) return ['Tap the icon left of the web address', 'Permissions → Notifications → Allow', 'Come back here']
  return ['Click the icon left of the web address', 'Site settings → Notifications → Allow', 'Come back here']
}

function getInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length || !/[A-Za-z]/.test(name)) return null
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase()
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase()
}

function Profile() {
  const navigate = useNavigate()
  const {
    state: { user, session, attendance, selectedTarget },
    actions,
  } = useAppStore()
  const isDemo = user.authProvider === 'demo'

  const isFirebaseUser = user.authProvider === 'firebase'
  // Never show the roll number as the name: it is already on the line below.
  const roll = String(user.rollNumber || user.id || '').trim().toUpperCase()
  const realName = (value) => {
    const text = String(value || '').trim()
    return text && text.toUpperCase() !== roll ? text : ''
  }
  const userName = (isFirebaseUser
    ? realName(user.name) || realName(user.portalName)
    : realName(user.portalName) || realName(user.name)) || 'Student'
  const rollNumber = user.rollNumber || user.id || '--'
  const programLabel = session.programFull || session.programSn || null
  const semesterLabel = (session.semesters || []).find((s) => s.id === session.selectedSemester)?.label?.split('—')[0]?.trim() || null

  const subjects = useMemo(() => attendance?.subjects || [], [attendance?.subjects])
  const overallPercentage = Number(attendance?.overallPercentage) || 0
  const prediction = useMemo(() => calculatePrediction(subjects, selectedTarget), [subjects, selectedTarget])
  const aboveTarget = overallPercentage >= selectedTarget

  // ── Rating, feedback, share ──────────────────────────────────────────────
  const [rating, setRating] = useState(0)
  const [feedbackMessage, setFeedbackMessage] = useState('')
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false)
  const [feedbackTopic, setFeedbackTopic] = useState('Idea')
  const [feedbackSent, setFeedbackSent] = useState(false)
  const [feedbackError, setFeedbackError] = useState('')
  const [shareStatus, setShareStatus] = useState('')
  const { canInstall, isInstalled, promptInstall } = useInstallPrompt()

  // ── Notifications ────────────────────────────────────────────────────────
  const [isSubscribed, setIsSubscribed] = useState(false)
  const [permissionState, setPermissionState] = useState('default')
  const [prefs, setPrefs] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isEnabling, setIsEnabling] = useState(false)
  const [pushMessage, setPushMessage] = useState(null)
  const [savedTick, setSavedTick] = useState(0)
  const [saveError, setSaveError] = useState(false)

  // ── Splash sound (local only) ────────────────────────────────────────────
  const [soundOn, setSoundOn] = useState(() => isSplashSoundEnabled())
  const soundSupport = useMemo(() => splashSoundSupport(), [])

  // ── Log out ──────────────────────────────────────────────────────────────
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const blockedCardRef = useRef(null)
  const [nudge, setNudge] = useState(0)

  const refreshPushState = useCallback(() => {
    setPermissionState(getNotificationPermission())
    return isPushSubscribed().then((subscribed) => {
      setIsSubscribed(subscribed)
      if (subscribed && session.token) ensurePushRegistered(session.token)
      return subscribed
    }).catch(() => { setIsSubscribed(false); return false })
  }, [session.token])

  useEffect(() => {
    if (!session.token || isDemo) return
    getPreferences({ token: session.token }).then(setPrefs).catch(() => {})
    refreshPushState()
  }, [session.token, isDemo, refreshPushState])

  // Students fix a block in the phone's settings, then come back. Re-read the
  // permission when the page is shown again or the browser reports a change.
  useEffect(() => {
    if (isDemo) return undefined
    const onVisible = () => { if (document.visibilityState === 'visible') refreshPushState() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    let status = null
    navigator.permissions?.query({ name: 'notifications' }).then((s) => {
      status = s
      status.onchange = () => refreshPushState()
    }).catch(() => {})
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      if (status) status.onchange = null
    }
  }, [isDemo, refreshPushState])

  useEffect(() => {
    if (!session.token || isDemo) return
    void (async () => {
      const r = await fetchUserRating(session.token)
      if (r) setRating(r)
    })()
  }, [session.token, isDemo])

  const savePref = async (key, value) => {
    if (!session.token || !prefs) return
    const previous = prefs
    setPrefs({ ...prefs, [key]: value }) // show the change right away
    setIsSaving(true)
    try {
      const updated = await updatePreferences({ token: session.token, [key]: value })
      setPrefs(updated)
      setSaveError(false)
    } catch {
      setPrefs(previous)
      setSaveError(true)
    } finally {
      setIsSaving(false)
      setSavedTick((n) => n + 1)
    }
  }

  // `thenEnable` is a preference key to switch on once notifications work,
  // so tapping "Class reminders" does the whole job in one go.
  const handleEnablePush = async (thenEnable = null) => {
    if (!session.token || isEnabling) return
    setIsEnabling(true)
    setPushMessage(null)
    try {
      await requestPushSubscription(session.token)
      setIsSubscribed(true)
      setPermissionState(getNotificationPermission())
      let latest = await getPreferences({ token: session.token }).catch(() => null)
      if (thenEnable && latest && !latest[thenEnable]) {
        latest = await updatePreferences({ token: session.token, [thenEnable]: true }).catch(() => latest)
      }
      if (latest) setPrefs(latest)
      setPushMessage({ ok: true, text: 'Notifications are on for this phone.' })
    } catch (err) {
      setPermissionState(getNotificationPermission())
      const code = err?.code || ''
      const text = {
        SESSION_EXPIRED: 'Your session has expired. Log in again, then turn notifications on.',
        IOS_INSTALL_REQUIRED: 'On iPhone, install the app first: Safari → Share → “Add to Home Screen”, then open it from your home screen.',
        PERMISSION_DENIED: 'Notifications are blocked. Allow them in your phone’s settings for this browser or app.',
        SUBSCRIBE_FAILED: 'Notifications aren’t available in this browser. Try Chrome, or install the app.',
      }[code] || 'Something went wrong. Please try again later.'
      setPushMessage({ ok: false, text })
    } finally {
      setIsEnabling(false)
    }
  }

  // Coming back from the phone's settings with notifications now allowed:
  // finish turning them on without another tap.
  const lastPermission = useRef(permissionState)
  useEffect(() => {
    const was = lastPermission.current
    lastPermission.current = permissionState
    if (was === 'denied' && permissionState === 'granted' && !isSubscribed) handleEnablePush()
  }, [permissionState]) // eslint-disable-line react-hooks/exhaustive-deps

  // Tapping a reminder switch before notifications work: ask for permission
  // if we still can, otherwise point at the steps to unblock them.
  const handleLockedAlert = (key) => {
    if (permissionState === 'denied') {
      blockedCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setNudge((n) => n + 1)
      return
    }
    if (permissionState === 'unsupported' || (isIOSDevice() && !isStandalonePWA())) {
      setPushMessage({ ok: false, text: 'On iPhone, install the app first: Safari → Share → “Add to Home Screen”, then open it from your home screen.' })
      return
    }
    handleEnablePush(key)
  }

  const handleSound = (on) => {
    setSoundOn(on)
    try { window.localStorage.setItem(SOUND_PREF_KEY, on ? 'on' : 'off') } catch { /* ignore */ }
    setSaveError(false)
    setSavedTick((n) => n + 1)
  }

  const handleRating = async (value) => {
    setRating(value)
    if (session.token && !isDemo) await submitRating(session.token, value)
  }

  const handleFeedbackSubmit = async (event) => {
    event.preventDefault()
    setFeedbackError('')
    if (!feedbackMessage.trim()) { setFeedbackError('Write something first.'); return }
    try {
      setIsSubmittingFeedback(true)
      await submitFeedback(`[${feedbackTopic}] ${feedbackMessage.trim()}`, userName)
      setFeedbackMessage('')
      setFeedbackSent(true)
      setTimeout(() => setFeedbackSent(false), 2600)
    } catch (error) {
      setFeedbackError(error.message || 'Unable to send.')
    } finally {
      setIsSubmittingFeedback(false)
    }
  }

  const handleShare = async (platform) => {
    const url = window.location.origin
    const text = 'Track your attendance with Attend75'
    if (platform === 'whatsapp') {
      window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, '_blank')
      return
    }
    try { await navigator.clipboard.writeText(url) } catch { /* ignore */ }
    if (platform === 'instagram') window.open('https://instagram.com', '_blank')
    else { setShareStatus('Link copied'); setTimeout(() => setShareStatus(''), 1800) }
  }

  const handleLogout = async () => {
    setIsLoggingOut(true)
    await actions.logout()
    navigate('/login', { replace: true })
  }

  const canUseAlerts = isSubscribed && prefs && !isDemo
  const pushBlocked = permissionState === 'denied'

  return (
    <MotionConfig reducedMotion="user">
      <section className="a75-rise relative space-y-4 pb-4">
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-[1]" style={GRAPH_PAPER} />

        <header className="px-1">
          <h1 className="font-['Space_Grotesk'] text-2xl font-bold text-[#F7F4FF]">Profile</h1>
          <p className="mt-0.5 text-[11px] text-[#CFC5E8]">Your sticker sheet</p>
        </header>

        <IdSticker initials={userName === 'Student' ? null : getInitials(userName)} icon={User} name={userName} roll={rollNumber} program={programLabel} semester={semesterLabel} />

        <div className="flex gap-2.5 px-0.5">
          <StatSticker label="OVERALL" value={`${overallPercentage.toFixed(1)}%`} tone={aboveTarget ? '#4EF0A0' : overallPercentage >= 60 ? '#FFB23E' : '#FF8A8A'} tilt={-1.5} />
          <StatSticker label="TARGET" value={`${selectedTarget}%`} tone="#FFFFFF" tilt={1} />
          {aboveTarget
            ? <StatSticker label="CAN MISS" value={Math.max(0, prediction.canMiss)} tone="#8EC5FF" tilt={-0.5} />
            : <StatSticker label="TO ATTEND" value={Math.max(0, prediction.toAttend)} tone="#FFB45E" tilt={-0.5} />}
        </div>

        {/* Alerts */}
        <SectionTitle right={<SavedPill tick={savedTick} error={saveError} />}>ALERTS · TAP TO FLIP</SectionTitle>

        {!isDemo && !isSubscribed ? (
          <Motion.div
            key={nudge}
            ref={blockedCardRef}
            animate={nudge ? { x: [0, -8, 7, -5, 3, 0] } : undefined}
            transition={{ duration: 0.4 }}
            className="a75-sticker rounded-xl bg-white px-3.5 py-3"
            style={{ color: INK }}
          >
            <div className="flex items-center gap-3">
              <BellRing className="h-5 w-5 shrink-0" strokeWidth={2.2} />
              <div className="min-w-0 flex-1">
                <p className="font-['Space_Grotesk'] text-[14px] font-bold leading-tight">{pushBlocked ? 'Notifications are blocked' : 'Turn on notifications'}</p>
                <p className="text-[11px] opacity-70">{pushBlocked ? 'Your phone is blocking Attend75. Only you can allow it again:' : 'Needed for class reminders and the weekly summary.'}</p>
              </div>
              {!pushBlocked ? (
                <button type="button" onClick={() => handleEnablePush()} disabled={isEnabling} className="a75-sticker shrink-0 rounded-lg px-3 py-1.5 text-[12px] font-bold text-[#FFB45E] disabled:opacity-60" style={{ background: INK }}>
                  {isEnabling ? 'Turning on…' : 'Turn on'}
                </button>
              ) : null}
            </div>
            {pushBlocked ? (
              <>
                <ol className="mt-2.5 space-y-1 rounded-lg bg-[#FFF6E0] px-3 py-2 text-[12px]">
                  {unblockSteps().map((step, i) => (
                    <li key={step} className="flex gap-2"><b className="font-mono">{i + 1}</b><span>{step}</span></li>
                  ))}
                </ol>
                <button type="button" onClick={refreshPushState} className="a75-sticker mt-2.5 w-full rounded-lg py-2 text-[12px] font-bold text-white" style={{ background: INK }}>
                  I&apos;ve allowed it, check again
                </button>
              </>
            ) : null}
          </Motion.div>
        ) : null}
        {pushMessage ? (
          <p className={`rounded-xl px-3 py-2 text-[12px] ring-1 ${pushMessage.ok ? 'bg-[#4EF0A0]/10 text-[#9DF7C9] ring-[#4EF0A0]/25' : 'bg-[#6CB4FF]/10 text-[#B8DAFF] ring-[#6CB4FF]/25'}`}>{pushMessage.text}</p>
        ) : null}

        <div className="space-y-2.5">
          <FlipSticker
            label="Class reminders"
            desc={canUseAlerts ? `${prefs.reminderLeadMinutes || 10} min before each class` : 'Before each class starts'}
            icon={CalendarClock}
            color="#8EC5FF"
            on={Boolean(canUseAlerts && prefs.timetableEnabled)}
            disabled={isDemo || isSaving || isEnabling}
            locked={!canUseAlerts && !isDemo}
            onLockedTap={() => handleLockedAlert('timetableEnabled')}
            onToggle={(v) => savePref('timetableEnabled', v)}
            tilt={-0.6}
          >
            {canUseAlerts && prefs.timetableEnabled ? (
              <Motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="mt-2 flex gap-2 pl-1">
                {LEAD_TIME_OPTIONS.map((mins) => {
                  const picked = prefs.reminderLeadMinutes === mins
                  return (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => savePref('reminderLeadMinutes', mins)}
                      disabled={isSaving}
                      aria-pressed={picked}
                      className={`rounded-lg border-2 px-2.5 py-1 font-mono text-[11px] font-bold transition ${picked ? 'bg-[#8EC5FF] text-[#16131F]' : 'bg-transparent text-[#CFC5E8]'}`}
                      style={{ borderColor: picked ? INK : 'rgba(255,255,255,0.18)' }}
                    >
                      {mins} min
                    </button>
                  )
                })}
              </Motion.div>
            ) : null}
          </FlipSticker>
          <FlipSticker
            label="Weekly summary"
            desc="Monday attendance recap"
            icon={BellRing}
            color="#C4B0FF"
            on={Boolean(canUseAlerts && prefs.weeklySummaryEnabled)}
            disabled={isDemo || isSaving || isEnabling}
            locked={!canUseAlerts && !isDemo}
            onLockedTap={() => handleLockedAlert('weeklySummaryEnabled')}
            onToggle={(v) => savePref('weeklySummaryEnabled', v)}
            tilt={0.5}
          />
          <FlipSticker
            label="Splash sound"
            desc={SOUND_DESC[soundSupport]}
            icon={Music2}
            color="#FFE14D"
            on={soundOn && soundSupport !== 'never'}
            locked={soundSupport === 'never'}
            onLockedTap={() => setPushMessage({ ok: false, text: 'iPhone and iPad never let a web app play sound before you tap, so the splash stays silent there. It plays in the installed app on Android and computers.' })}
            onToggle={handleSound}
            tilt={-0.4}
          />
        </div>

        {/* Rate */}
        <SectionTitle>RATE US</SectionTitle>
        <div className="a75-sticker flex items-center justify-between gap-3 rounded-xl bg-[#FFF6E0] px-3.5 py-3" style={{ color: INK }}>
          <span className="font-['Space_Grotesk'] text-[14px] font-bold">How’s Attend75?</span>
          <span className="flex gap-1.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <Motion.button
                key={n}
                type="button"
                whileTap={{ scale: 0.8, rotate: -14 }}
                onClick={() => handleRating(n)}
                aria-label={`Rate ${n} star${n > 1 ? 's' : ''}`}
                aria-pressed={n <= rating}
                className="flex h-7 w-7 items-center justify-center rounded-full border-2 text-[13px]"
                style={{ borderColor: INK, background: n <= rating ? '#FFE14D' : '#fff', rotate: [-8, 6, -4, 9, -6][n - 1] }}
              >
                ★
              </Motion.button>
            ))}
          </span>
        </div>

        {/* Share */}
        <SectionTitle right={shareStatus ? <span className="rounded-full bg-[#16131F] px-2 py-0.5 text-[10px] font-bold text-[#4EF0A0]">✓ {shareStatus}</span> : null}>SHARE WITH CLASSMATES</SectionTitle>
        <div className="grid grid-cols-3 gap-2.5">
          {[['WhatsApp', '#7CF0B8', 'whatsapp'], ['Instagram', '#FF9FD0', 'instagram'], ['Copy link', '#FFFFFF', 'copy']].map(([t, c, key], i) => (
            <button
              key={key}
              type="button"
              onClick={() => handleShare(key)}
              className="a75-sticker rounded-xl py-2.5 text-[12px] font-bold"
              style={{ background: c, color: INK, transform: `rotate(${[-1, 0.8, -0.6][i]}deg)` }}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Feedback */}
        <SectionTitle>SEND FEEDBACK</SectionTitle>
        <FeedbackSticker
          value={feedbackMessage}
          onChange={(v) => { setFeedbackMessage(v); setFeedbackError('') }}
          topic={feedbackTopic}
          onTopic={setFeedbackTopic}
          onSubmit={handleFeedbackSubmit}
          busy={isSubmittingFeedback}
          sent={feedbackSent}
          error={feedbackError}
        />

        {/* Install */}
        {isInstalled ? (
          <p className="text-center font-mono text-[11px] font-bold text-[#4EF0A0]">✓ RUNNING AS INSTALLED APP</p>
        ) : canInstall ? (
          <button type="button" onClick={promptInstall} className="a75-sticker flex w-full items-center gap-3 rounded-xl bg-[#8EC5FF] px-3.5 py-3 text-left" style={{ color: INK, transform: 'rotate(0.4deg)' }}>
            <Download className="h-5 w-5 shrink-0" strokeWidth={2.2} />
            <span className="min-w-0 flex-1">
              <span className="block font-['Space_Grotesk'] text-[14px] font-bold">Install Attend75</span>
              <span className="block text-[11px] opacity-70">Add it to your home screen</span>
            </span>
            <span className="rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#8EC5FF]" style={{ background: INK }}>ADD</span>
          </button>
        ) : null}

        <button type="button" onClick={() => navigate('/app/circle')} className="a75-sticker flex w-full items-center gap-3 rounded-xl bg-[#C9B8FF] px-3.5 py-3 text-left" style={{ color: INK, transform: 'rotate(-0.4deg)' }}>
          <Users className="h-5 w-5 shrink-0" strokeWidth={2.2} />
          <span className="min-w-0 flex-1">
            <span className="block font-['Space_Grotesk'] text-[14px] font-bold">Attendance Circle</span>
            <span className="block text-[11px] opacity-70">See your classmates&apos; attendance</span>
          </span>
          <span className="rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#C9B8FF]" style={{ background: INK }}>PREMIUM</span>
        </button>
        <SectionTitle>HELP</SectionTitle>
        <HelpSticker href={INSTAGRAM_URL} />

        <div className="pt-2"><LogoutSticker onClick={() => setConfirmLogout(true)} /></div>


        <ConfirmLogoutSheet open={confirmLogout} busy={isLoggingOut} onCancel={() => setConfirmLogout(false)} onConfirm={handleLogout} />
      </section>
    </MotionConfig>
  )
}

export default Profile
