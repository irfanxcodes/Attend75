import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import useAppStore from '../../hooks/useAppStore'
import useQueuedPopup from '../../pwa/useQueuedPopup'
import { collegeSupports } from '../../colleges/registry'
import { getCircleStatus, markCircleAccessSeen } from '../../services/circleApi'
import StickerSheet, { SheetButton, SheetEmoji, SheetTitle } from '../common/StickerSheet'

// How long after opening the app before the notice asks for its turn.
export const ACCESS_NOTICE_DELAY_MS = 1200

/**
 * "Friend Circle unlocked": shown once, the next time the student opens the
 * app after an admin grants them access or approves their request. Checked
 * when the app opens and when it comes back to the foreground. Closing it in
 * any way tells the server it was seen, so it never shows twice.
 *
 * Not shown on the Circle page itself: there the page unlocking is the news,
 * and that page marks it seen.
 */
export default function CircleAccessNotice() {
  const { state: { session, user } } = useAppStore()
  const token = session?.token
  const isDemo = user?.authProvider === 'demo'
  const isCircleEnabled = collegeSupports(session?.capabilities, 'friendCircle')
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const onCirclePage = pathname.startsWith('/app/circle')
  const [granted, setGranted] = useState(false)

  const canCheck = Boolean(token) && isCircleEnabled && !isDemo
  useEffect(() => {
    if (!canCheck) return undefined
    let live = true
    const check = () => {
      if (document.visibilityState === 'hidden') return
      getCircleStatus({ token })
        .then((data) => { if (live && data?.accessGranted) setGranted(true) })
        .catch(() => {}) // the notice is a nicety; a failed check never shows an error
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', check)
    }
  }, [canCheck, token])

  const [visible, close] = useQueuedPopup('circle-access', {
    enabled: canCheck && granted && !onCirclePage,
    priority: 10, // good news about something they paid for goes first
    delayMs: ACCESS_NOTICE_DELAY_MS,
    counts: false,
  })

  const finish = useCallback((openCircle) => {
    close()
    setGranted(false)
    markCircleAccessSeen({ token }).catch(() => {})
    if (openCircle) navigate('/app/circle')
  }, [close, navigate, token])

  return (
    <StickerSheet
      open={visible}
      onClose={() => finish(false)}
      tone="mint"
      labelledBy="circle-access-title"
      describedBy="circle-access-desc"
    >
      <SheetEmoji>🎉</SheetEmoji>
      <SheetTitle id="circle-access-title">Friend Circle unlocked</SheetTitle>
      <p id="circle-access-desc" className="mt-1 text-[14px] leading-relaxed opacity-80">
        Your access is approved. Find anyone at your college, send friend requests and compare attendance with your circle.
      </p>
      <div className="mt-5 space-y-2">
        <SheetButton variant="ink" onClick={() => finish(true)}>Open Friend Circle</SheetButton>
        <SheetButton variant="plain" onClick={() => finish(false)}>Later</SheetButton>
      </div>
    </StickerSheet>
  )
}
