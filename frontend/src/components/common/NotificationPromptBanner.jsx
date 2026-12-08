import { useEffect, useMemo, useState } from 'react'
import { Bell } from 'lucide-react'
import { isIOSDevice, isStandalonePWA, requestPushSubscription } from '../../pwa/push/subscribe'
import useAppStore from '../../hooks/useAppStore'

const DISMISS_KEY = 'attend75.notifBanner.dismissed'

function NotificationPromptBanner() {
  const { state: { session, user } } = useAppStore()
  const [show, setShow] = useState(false)
  const [isEnabling, setIsEnabling] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const accountKey = user.rollNumber || user.id || session.token
  const dismissKey = useMemo(() => accountKey ? `${DISMISS_KEY}:${accountKey}` : DISMISS_KEY, [accountKey])

  useEffect(() => {
    setShow(false)
    setErrorMessage('')
    if (!session.token || !accountKey || localStorage.getItem(dismissKey)) return () => {}
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return () => {}
    if (Notification.permission !== 'default') return () => {}
    if (isIOSDevice() && !isStandalonePWA()) return () => {}

    const handlePushStateChanged = (event) => {
      if (event.detail?.enabled) {
        localStorage.setItem(dismissKey, '1')
        setShow(false)
      }
    }
    window.addEventListener('attend75:push-state-changed', handlePushStateChanged)
    const timer = window.setTimeout(() => {
      if (Notification.permission === 'default' && !localStorage.getItem(dismissKey)) setShow(true)
    }, 15000)

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('attend75:push-state-changed', handlePushStateChanged)
    }
  }, [accountKey, dismissKey, session.token])

  const handleAllow = async () => {
    if (!session.token || isEnabling) return
    setIsEnabling(true)
    setErrorMessage('')
    try {
      await requestPushSubscription(session.token)
      localStorage.setItem(dismissKey, '1')
      setShow(false)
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
    setShow(false)
  }

  if (!show) return null

  return (
    <div className="fixed bottom-20 left-4 right-4 z-40 animate-slide-up">
      <div className="mx-auto max-w-md overflow-hidden rounded-2xl bg-[#2E2A3A] shadow-2xl shadow-black/40 ring-1 ring-white/10">
        <div className="flex items-start gap-3 p-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FF916C]/15">
            <Bell className="h-5 w-5 text-[#FF916C]" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-bold text-[#F7F4FF]">Stay in the loop</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[#9F9AB5]">Get notified about new notices, attendance alerts, and replies to your feedback.</p>
            {errorMessage && <p className="mt-2 text-[10px] text-[#FF5B5B]">{errorMessage}</p>}
          </div>
          <button type="button" onClick={() => setShow(false)} aria-label="Close notification prompt" className="shrink-0 p-1 text-[#9F9AB5] hover:text-[#F7F4FF]">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-white/[0.06] px-4 py-2.5">
          <button type="button" onClick={handleNotNow} className="rounded-lg px-3 py-1.5 text-[11px] font-semibold text-[#9F9AB5] transition hover:bg-white/5">Not now</button>
          <button type="button" onClick={handleAllow} disabled={isEnabling} className="rounded-lg bg-[#FF916C] px-4 py-1.5 text-[11px] font-bold text-[#1D183E] transition active:scale-95 disabled:opacity-60">
            {isEnabling ? 'Enabling…' : 'Allow notifications'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default NotificationPromptBanner
