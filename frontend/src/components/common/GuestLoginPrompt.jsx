import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import StickerSheet, { SheetButton, SheetEmoji, SheetTitle } from './StickerSheet'

/**
 * A modal prompt that shows when a guest tries to use a feature that requires login.
 * Shows a friendly message and Login/Cancel buttons.
 */
function GuestLoginPrompt({ isOpen, onClose, featureName = 'use this feature' }) {
  const navigate = useNavigate()
  return (
    <StickerSheet open={isOpen} onClose={onClose} tone="blue" labelledBy="guest-login-title" describedBy="guest-login-desc">
      <SheetEmoji>🔐</SheetEmoji>
      <SheetTitle id="guest-login-title">Log in to {featureName}</SheetTitle>
      <p id="guest-login-desc" className="mt-1 text-[13px] leading-relaxed opacity-75">
        You&apos;re exploring demo data. Use your college portal login to see your real classes.
      </p>
      <div className="mt-5 flex gap-3">
        <SheetButton onClick={onClose}>Keep exploring</SheetButton>
        <SheetButton variant="ink" onClick={() => navigate('/login')} style={{ boxShadow: '4px 4px 0 #FFFFFF' }}>Log in</SheetButton>
      </div>
    </StickerSheet>
  )
}
export default GuestLoginPrompt

/**
 * Hook for managing guest login prompt state.
 */
export function useGuestPrompt() {
  const [isOpen, setIsOpen] = useState(false)
  const [feature, setFeature] = useState('')

  const showPrompt = (featureName = 'use this feature') => {
    setFeature(featureName)
    setIsOpen(true)
  }

  const closePrompt = () => setIsOpen(false)

  return { isOpen, feature, showPrompt, closePrompt }
}
