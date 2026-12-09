import { useState } from 'react'
import { useInstallPrompt } from '../../pwa/useInstallPrompt'
import useQueuedPopup from '../../pwa/useQueuedPopup'
import { INK } from './stickerTokens'
import StickerSheet, { SheetButton, SheetTitle } from './StickerSheet'

const DISMISS_KEY = 'attend75.installBanner.dismissed'

/**
 * Smart install banner for Android/Desktop (Chrome, Edge, Firefox).
 * Shows benefits + one-tap install button.
 * Dismissed per session only — reappears on every new app open.
 */
function InstallBanner() {
  const { canInstall, isInstalled, promptInstall } = useInstallPrompt()
  const [dismissed] = useState(() => {
    try { return Boolean(window.sessionStorage.getItem(DISMISS_KEY)) } catch { return false }
  })
  // Waits for the attention queue: after the tour, one popup at a time.
  const [show, close] = useQueuedPopup('install', {
    enabled: canInstall && !isInstalled && !dismissed,
    priority: 3,
    delayMs: 9000,
  })
  const handleInstall = async () => {
    const accepted = await promptInstall()
    if (accepted) close()
    // If user cancelled the browser dialog, keep our banner visible.
    // They might want to try again. Don't set any cooldown.
  }

  const handleDismiss = () => {
    close()
    try { window.sessionStorage.setItem(DISMISS_KEY, '1') } catch { /* */ }
  }

  const isTouch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

  return (
    <StickerSheet open={show} onClose={handleDismiss} tone="lilac" zIndex={130} labelledBy="install-title" describedBy="install-desc">
      <SheetTitle id="install-title">{isTouch ? 'Put Attend75 on your home screen' : 'Install Attend75 as an app'}</SheetTitle>
      <p id="install-desc" className="mt-1 text-[13px] leading-relaxed opacity-75">
        Check attendance in one tap. Class reminders, instant launch, works offline.
      </p>
      <HomeScreenPreview />
      <div className="flex gap-3">
        <SheetButton variant="plain" onClick={handleDismiss}>Later</SheetButton>
        <SheetButton style={{ background: '#FF916C' }} onClick={handleInstall}>Install</SheetButton>
      </div>
    </StickerSheet>
  )
}

/** A mini home screen; the Attend75 icon drops into the empty slot. */
function HomeScreenPreview() {
  return (
    <div
      aria-hidden="true"
      className="my-4 grid grid-cols-4 gap-3 rounded-2xl border-2 p-4"
      style={{ borderColor: INK, background: 'linear-gradient(160deg, #6E5BD8, #C46BB8)' }}
    >
      {Array.from({ length: 8 }, (_, index) => (
        index === 5 ? (
          <span key={index} className="a75-icon-drop flex flex-col items-center gap-1">
            <img src="/icons/icon-192.png" alt="" className="aspect-square w-full rounded-[22%] border-2" style={{ borderColor: INK }} />
            <span className="text-[10px] font-bold text-white">Attend75</span>
          </span>
        ) : (
          <span key={index} className="flex flex-col items-center gap-1">
            <span className="aspect-square w-full rounded-[22%] bg-white/30" />
            <span className="h-1.5 w-3/4 rounded-full bg-white/25" />
          </span>
        )
      ))}
    </div>
  )
}

export default InstallBanner
