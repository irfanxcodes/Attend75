import { useEffect, useMemo, useState } from 'react'
import { BellRing, CalendarClock, Download, Music2, User } from 'lucide-react'
import { MotionConfig, motion as Motion } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { FollowCreatorSection } from '../components/common/FollowCreatorBanner'
import { StatSticker } from '../components/marks/MarksPodium'
import { ConfirmLogoutSheet, FlipSticker, INK, IdSticker, LogoutSticker, SavedPill, SectionTitle } from '../components/profile/ProfileStickers'
import useAppStore from '../hooks/useAppStore'
import { fetchUserRating, submitFeedback, submitRating } from '../services/attendanceApi'
import { useInstallPrompt } from '../pwa/useInstallPrompt'
import { getPreferences, updatePreferences } from '../services/pushApi'
import { requestPushSubscription, isPushSubscribed, getNotificationPermission, ensurePushRegistered } from '../pwa/push/subscribe'
import { calculatePrediction } from '../utils/calculations'
import { isSplashSoundEnabled } from '../utils/splashSound'

const GRAPH_PAPER = {
  backgroundImage:
    'linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)',
  backgroundSize: '18px 18px',
}
const LEAD_TIME_OPTIONS = [10, 15, 30, 60]
const SOUND_PREF_KEY = 'attend75.sound'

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
  const userName = isFirebaseUser
    ? (user.name || user.portalName || user.rollNumber || user.id || 'Student')
    : (user.portalName || user.name || user.rollNumber || user.id || 'Student')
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
  const [feedbackStatus, setFeedbackStatus] = useState('')
  const [feedbackError, setFeedbackError] = useState('')
  const [shareStatus, setShareStatus] = useState('')
  const { canInstall, isInstalled, promptInstall, isIOS } = useInstallPrompt()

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

  // ── Log out ──────────────────────────────────────────────────────────────
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  useEffect(() => {
    if (!session.token || isDemo) return
    getPreferences({ token: session.token }).then(setPrefs).catch(() => {})
    isPushSubscribed().then((subscribed) => {
      setIsSubscribed(subscribed)
      if (subscribed) ensurePushRegistered(session.token)
    }).catch(() => setIsSubscribed(false))
    setPermissionState(getNotificationPermission())
  }, [session.token, isDemo])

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

  const handleEnablePush = async () => {
    if (!session.token || isEnabling) return
    setIsEnabling(true)
    setPushMessage(null)
    try {
      await requestPushSubscription(session.token)
      setIsSubscribed(true)
      setPermissionState(getNotificationPermission())
      getPreferences({ token: session.token }).then(setPrefs).catch(() => {})
      setPushMessage({ ok: true, text: 'Notifications are on for this phone.' })
    } catch (err) {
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
    setFeedbackStatus('')
    setFeedbackError('')
    if (!feedbackMessage.trim()) { setFeedbackError('Write something first.'); return }
    try {
      setIsSubmittingFeedback(true)
      await submitFeedback(feedbackMessage, userName)
      setFeedbackStatus('Sent! Thank you.')
      setFeedbackMessage('')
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

        <IdSticker initials={getInitials(userName)} icon={User} name={userName} roll={rollNumber} program={programLabel} semester={semesterLabel} />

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
          <div className="a75-sticker rounded-xl bg-white px-3.5 py-3" style={{ color: INK }}>
            <div className="flex items-center gap-3">
              <BellRing className="h-5 w-5 shrink-0" strokeWidth={2.2} />
              <div className="min-w-0 flex-1">
                <p className="font-['Space_Grotesk'] text-[14px] font-bold leading-tight">{pushBlocked ? 'Notifications are blocked' : 'Turn on notifications'}</p>
                <p className="text-[11px] opacity-70">{pushBlocked ? 'Allow them in your phone settings for this site.' : 'Needed for class reminders and the weekly summary.'}</p>
              </div>
              {!pushBlocked ? (
                <button type="button" onClick={handleEnablePush} disabled={isEnabling} className="a75-sticker shrink-0 rounded-lg px-3 py-1.5 text-[12px] font-bold text-[#FFB45E] disabled:opacity-60" style={{ background: INK }}>
                  {isEnabling ? 'Turning on…' : 'Turn on'}
                </button>
              ) : null}
            </div>
          </div>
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
            disabled={!canUseAlerts || isSaving}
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
            disabled={!canUseAlerts || isSaving}
            onToggle={(v) => savePref('weeklySummaryEnabled', v)}
            tilt={0.5}
          />
          <FlipSticker
            label="Splash sound"
            desc="Plays when the installed app opens"
            icon={Music2}
            color="#FFE14D"
            on={soundOn}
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
        <form onSubmit={handleFeedbackSubmit} className="a75-sticker rounded-xl bg-[#C4B0FF] p-3" style={{ color: INK }}>
          <textarea
            value={feedbackMessage}
            onChange={(e) => { setFeedbackMessage(e.target.value); setFeedbackStatus(''); setFeedbackError('') }}
            placeholder="What should we build next?"
            rows={3}
            aria-label="Feedback"
            className="w-full resize-none rounded-lg border-2 bg-white px-3 py-2 text-[13px] text-[#16131F] outline-none placeholder:text-[#16131F]/45"
            style={{ borderColor: INK }}
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-[11px] font-semibold">
              {feedbackError ? <span className="text-[#8A1C1C]">{feedbackError}</span> : feedbackStatus || ' '}
            </span>
            <button type="submit" disabled={isSubmittingFeedback} className="a75-sticker rounded-lg px-4 py-1.5 text-[12px] font-bold text-[#C4B0FF] disabled:opacity-60" style={{ background: INK }}>
              {isSubmittingFeedback ? 'Sending…' : 'Send'}
            </button>
          </div>
        </form>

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
        ) : isIOS ? (
          <div className="a75-sticker rounded-xl bg-[#8EC5FF] px-3.5 py-3" style={{ color: INK }}>
            <p className="font-['Space_Grotesk'] text-[14px] font-bold">Install Attend75</p>
            <p className="text-[11px] opacity-75">In Safari, tap Share → “Add to Home Screen”.</p>
          </div>
        ) : null}

        <div className="pt-2"><LogoutSticker onClick={() => setConfirmLogout(true)} /></div>

        <div className="md:hidden">
          <FollowCreatorSection />
        </div>

        <ConfirmLogoutSheet open={confirmLogout} busy={isLoggingOut} onCancel={() => setConfirmLogout(false)} onConfirm={handleLogout} />
      </section>
    </MotionConfig>
  )
}

export default Profile
