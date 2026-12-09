import { useEffect, useMemo, useState } from 'react'
import { isIOSDevice, isStandalonePWA, requestPushSubscription } from '../../pwa/push/subscribe'
import useAppStore from '../../hooks/useAppStore'
import useQueuedPopup from '../../pwa/useQueuedPopup'
import { INK } from './stickerTokens'
import StickerSheet, { SheetButton, SheetTitle } from './StickerSheet'

const DISMISS_KEY = 'attend75.notifBanner.dismissed'

function NotificationPromptBanner() {
  const { state: { session, user, attendance, selectedTarget } } = useAppStore()
  const [isEnabling, setIsEnabling] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [resolved, setResolved] = useState(false) // turned on or dismissed this session
  const accountKey = user.rollNumber || user.id || session.token
  const dismissKey = useMemo(() => accountKey ? `${DISMISS_KEY}:${accountKey}` : DISMISS_KEY, [accountKey])

  const eligible = useMemo(() => {
    if (!session.token || !accountKey || resolved) return false
    try { if (localStorage.getItem(dismissKey)) return false } catch { /* storage unavailable */ }
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return false
    if (Notification.permission !== 'default') return false
    if (isIOSDevice() && !isStandalonePWA()) return false
    return true
  }, [session.token, accountKey, dismissKey, resolved])

  // Asks after 15 s in the app, then waits for its turn in the attention queue.
  const [show, close] = useQueuedPopup('notifications', { enabled: eligible, priority: 2, delayMs: 15000 })

  // Turned on somewhere else (Profile): never ask again.
  useEffect(() => {
    const onChange = (event) => {
      if (!event.detail?.enabled) return
      try { localStorage.setItem(dismissKey, '1') } catch { /* storage unavailable */ }
      setResolved(true)
    }
    window.addEventListener('attend75:push-state-changed', onChange)
    return () => window.removeEventListener('attend75:push-state-changed', onChange)
  }, [dismissKey])

  const handleAllow = async () => {
    if (!session.token || isEnabling) return
    setIsEnabling(true)
    setErrorMessage('')
    try {
      await requestPushSubscription(session.token)
      localStorage.setItem(dismissKey, '1')
      setResolved(true)
      close()
    } catch (error) {
      if (error?.code === 'PERMISSION_DENIED') setErrorMessage('Notifications are blocked. Enable them in your browser or device settings.')
      else if (error?.code === 'IOS_INSTALL_REQUIRED') setErrorMessage('Install Attend75 to your Home Screen before enabling notifications.')
      else if (error?.code === 'SESSION_EXPIRED') setErrorMessage('Your session expired. Log in again before enabling notifications.')
      else setErrorMessage('Notifications could not be enabled. Please try again.')
    } finally {
      setIsEnabling(false)
    }
  }

  const handleNotNow = () => {
    localStorage.setItem(dismissKey, '1')
    setResolved(true)
    close()
  }

  return (
    <StickerSheet open={show} onClose={handleNotNow} tone="mint" zIndex={125} labelledBy="notif-title" describedBy="notif-desc">
      <SheetTitle id="notif-title">Never walk in late again</SheetTitle>
      <p id="notif-desc" className="mt-1 text-[13px] opacity-75">Reminders before your classes and a weekly attendance summary, like these:</p>
      <LockScreenPreview subjects={attendance.subjects} target={selectedTarget} />
      {errorMessage ? (
        <p role="alert" className="mb-3 rounded-lg border-2 bg-[#FF8A8A] px-3 py-2 text-xs font-bold" style={{ borderColor: INK }}>{errorMessage}</p>
      ) : null}
      <SheetButton onClick={handleAllow} disabled={isEnabling}>
        {isEnabling ? 'Turning on…' : 'Turn on reminders'}
      </SheetButton>
      <SheetButton variant="plain" className="mt-1" onClick={handleNotNow}>Not now</SheetButton>
    </StickerSheet>
  )
}

function formatPercent(value) {
  return `${Math.round(value)}%`
}

/** Builds the two sample notifications from the student's own attendance. */
function buildPreview(subjects = [], target = 75) {
  const tracked = subjects.filter((subject) => Number(subject.totalClasses) > 0)
  if (!tracked.length) {
    return [
      { title: 'Class starts in 15 min', body: 'Tap to see where your attendance stands.' },
      { title: 'Weekly summary', body: 'How every subject did this week, in one place.' },
    ]
  }
  const riskiest = tracked.reduce((low, subject) => (subject.percentage < low.percentage ? subject : low), tracked[0])
  const afterSkip = (Number(riskiest.attendedClasses) / (Number(riskiest.totalClasses) + 1)) * 100
  const safe = tracked.filter((subject) => subject.percentage >= target).length
  return [
    {
      title: `${riskiest.name} starts in 15 min`,
      body: `You're at ${formatPercent(riskiest.percentage)}. Skipping drops you to ${formatPercent(afterSkip)}.`,
    },
    {
      title: 'Weekly summary',
      body: `${safe} of ${tracked.length} subjects are at ${target}% or above.`,
    },
  ]
}

function LockScreenPreview({ subjects, target }) {
  const notifications = buildPreview(subjects, target)
  return (
    <div
      aria-hidden="true"
      className="relative my-4 h-40 overflow-hidden rounded-2xl border-2 px-3 pt-3"
      style={{ borderColor: INK, background: 'linear-gradient(170deg, #3B2F7A, #1D183E)' }}
    >
      <p className="text-center font-sans text-3xl font-bold tracking-tight text-white/90">9:45</p>
      {notifications.map((item, index) => (
        <div
          key={item.title}
          className={`a75-notif ${index === 1 ? 'a75-notif-2' : ''} absolute inset-x-3 top-[60px] flex gap-2 rounded-2xl bg-white/90 px-3 py-2 font-sans text-[#111]`}
        >
          <img src="/icons/icon-192.png" alt="" className="h-7 w-7 shrink-0 rounded-[22%]" />
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold">{item.title}</p>
            <p className="text-[11px] leading-snug opacity-80">{item.body}</p>
          </div>
        </div>
      ))}
    </div>
  )
}

export default NotificationPromptBanner
