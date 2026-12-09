import { useEffect, useState } from 'react'
import { useInstallPrompt } from '../../pwa/useInstallPrompt'
import { onWalkthroughDone } from '../../pwa/installCoordinator'
import { INK } from './stickerTokens'
import StickerSheet, { SheetButton, SheetTitle } from './StickerSheet'

const DISMISS_KEY = 'attend75.iosGuide.dismissed'

function isSafariBrowser() {
  const ua = navigator.userAgent || ''
  return /Safari/.test(ua) && !/Chrome|CriOS|FxiOS|Edg/.test(ua)
}

function isIPhone() {
  return /iPhone|iPod/.test(navigator.userAgent)
}

// iPadOS Safari reports a Mac user agent, so also check for touch.
function isIPad() {
  const ua = navigator.userAgent || ''
  return /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}

/**
 * Safari install guide: a looping demo of the Share → Add → confirm flow
 * plus written steps. Adapts for iPhone (bar below), iPad (toolbar above,
 * Home Screen) and macOS (toolbar above, Dock).
 */
function IOSInstallGuide() {
  const { isInstalled, canInstall } = useInstallPrompt()
  const [show, setShow] = useState(false)
  const [engagementMet, setEngagementMet] = useState(false)

  const isSafari = isSafariBrowser()
  const isPhone = isIPhone()
  const isIOS = isPhone || isIPad()
  const shouldTrackEngagement = isSafari && !isInstalled && !canInstall

  useEffect(() => {
    if (!shouldTrackEngagement) return

    // Wait for walkthrough to complete before starting engagement timer
    const innerCleanupRef = { current: null }

    const cleanupWalkthrough = onWalkthroughDone(() => {
      let pageViews = 0
      const timer = setTimeout(() => {
        setEngagementMet(true)
      }, 9000)

      function handleNavigation() {
        pageViews++
        if (pageViews >= 2) {
          setEngagementMet(true)
        }
      }

      window.addEventListener('popstate', handleNavigation)
      const originalPushState = history.pushState
      history.pushState = function (...args) {
        originalPushState.apply(this, args)
        handleNavigation()
      }

      innerCleanupRef.current = () => {
        clearTimeout(timer)
        window.removeEventListener('popstate', handleNavigation)
        history.pushState = originalPushState
      }
    })

    return () => {
      cleanupWalkthrough()
      if (innerCleanupRef.current) innerCleanupRef.current()
    }
  }, [shouldTrackEngagement])

  useEffect(() => {
    if (!engagementMet || !shouldTrackEngagement) return

    try {
      if (window.sessionStorage.getItem(DISMISS_KEY)) {
        return
      }
    } catch { /* */ }

    setShow(true)
  }, [engagementMet, shouldTrackEngagement])

  const handleDismiss = () => {
    setShow(false)
    try { window.sessionStorage.setItem(DISMISS_KEY, '1') } catch { /* */ }
  }

  const action = isIOS ? 'Tap' : 'Click'
  const target = isIOS ? 'Add to Home Screen' : 'Add to Dock'

  return (
    <StickerSheet open={show} onClose={handleDismiss} tone="white" zIndex={150} labelledBy="ios-install-title">
      <SheetTitle id="ios-install-title">Watch, then do it</SheetTitle>
      <p className="mt-1 text-[13px] opacity-75">
        Install Attend75 for class reminders and one-tap launch.
      </p>
      <InstallDemo barAtTop={!isPhone} target={target} />
      <ol className="space-y-1.5 text-[13px]">
        <li><b className="font-mono">1</b> · {action} <b className="text-[#0A84FF]">Share</b> <ShareIcon className="inline h-3.5 w-3.5 -translate-y-px text-[#0A84FF]" /> {isPhone ? 'in the bar below' : 'in the toolbar above'}</li>
        <li><b className="font-mono">2</b> · Scroll down, {action.toLowerCase()} <b>{target}</b></li>
        <li><b className="font-mono">3</b> · {action} <b>Add</b> to confirm</li>
      </ol>
      {isPhone ? <p className="mt-2 text-xs opacity-60">Don&apos;t see Share? Tap ••• in the bar first.</p> : null}
      <SheetButton className="mt-5" style={{ background: '#FF916C' }} onClick={handleDismiss}>I&apos;ll do it now</SheetButton>
    </StickerSheet>
  )
}

function ShareIcon({ className = 'h-4 w-4' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <polyline points="16 6 12 2 8 6" />
      <line x1="12" y1="2" x2="12" y2="15" />
    </svg>
  )
}

/**
 * 6-second CSS loop of the Safari install flow (keyframes in index.css):
 * a finger taps Share, the share sheet rises, the target row lights up,
 * then the confirm screen slides in. Decorative; the steps list is the text.
 */
function InstallDemo({ barAtTop, target }) {
  return (
    <div
      aria-hidden="true"
      data-bar={barAtTop ? 'top' : 'bottom'}
      className="a75-demo relative my-4 h-44 overflow-hidden rounded-2xl border-2 bg-[#E9E9EF] font-sans"
      style={{ borderColor: INK }}
    >
      <div className={`absolute inset-x-0 ${barAtTop ? 'top-0' : 'bottom-0'} flex h-10 items-center justify-around bg-[#F7F7FA] text-[#0A84FF]`}>
        <span className="text-lg leading-none">‹</span>
        <span className="text-lg leading-none">›</span>
        <ShareIcon />
        <span className="h-3.5 w-4 rounded-sm border-2 border-current" />
        <span className="h-3.5 w-3.5 rounded-sm border-2 border-current" />
      </div>
      <div className="a75-demo-sheet absolute inset-x-2 bottom-0 h-[120px] rounded-t-2xl bg-white p-2 text-[11px] text-[#111]">
        <div className="rounded-lg px-2 py-1.5">Copy</div>
        <div className="a75-demo-row flex items-center justify-between rounded-lg px-2 py-1.5 font-semibold">
          {target} <span className="text-[13px]">⊞</span>
        </div>
        <div className="rounded-lg px-2 py-1.5">Add Bookmark</div>
        <div className="rounded-lg px-2 py-1.5">Find on Page</div>
      </div>
      <div className="a75-demo-confirm absolute inset-0 bg-white p-3 text-[11px] text-[#111]">
        <div className="flex justify-between font-semibold"><span>Cancel</span><span>{target}</span><b className="text-[#0A84FF]">Add</b></div>
        <div className="mt-4 flex items-center gap-2">
          <img src="/icons/icon-192.png" alt="" className="h-9 w-9 rounded-[22%]" />
          Attend75
        </div>
      </div>
      <span className="a75-demo-finger absolute z-10 h-6 w-6 rounded-full border-2 bg-[#FF916C]/60" style={{ borderColor: INK }} />
    </div>
  )
}

export default IOSInstallGuide
