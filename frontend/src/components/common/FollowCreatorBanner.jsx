import { useState } from 'react'
import useQueuedPopup from '../../pwa/useQueuedPopup'

const DISMISSED_KEY = 'attend75.followCreator.dismissed'

const INSTAGRAM_URL = 'https://www.instagram.com/attend.75/'

const INK = '#16131F'

function InstagramGlyph({ className = 'h-5 w-5' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" ry="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1.2" fill="currentColor" />
    </svg>
  )
}

/**
 * Inline "Follow @attend.75" card for the mobile Dashboard feed.
 * Not a popup: it sits between cards, so it never overlaps install or
 * notification prompts. "Hide" removes it for good on this device.
 */
function FollowCreatorCard() {
  const [hidden, setHidden] = useState(() => {
    try { return Boolean(localStorage.getItem(DISMISSED_KEY)) } catch { return false }
  })

  // Peels in only when nothing else is on screen: never during the tour,
  // and not at the same moment as the install or notification prompts.
  const [visible] = useQueuedPopup('instagram', { enabled: !hidden, priority: 1, delayMs: 2500, holds: false, counts: false })

  if (hidden || !visible) return null

  const handleHide = () => {
    setHidden(true)
    try { localStorage.setItem(DISMISSED_KEY, '1') } catch { /* */ }
  }

  return (
    <div>
      <div className="a75-peel relative overflow-hidden rounded-2xl border-2 bg-[#FFE08A] p-3" style={{ color: INK, borderColor: INK, boxShadow: `4px 4px 0 ${INK}` }}>
        {/* Peeled corner */}
        <span
          aria-hidden="true"
          className="absolute right-0 top-0 h-8 w-8 rounded-bl-[10px] border-b-2 border-l-2"
          style={{ borderColor: INK, background: 'linear-gradient(225deg, #1D183E 50%, #E8C565 50%)' }}
        />
        <div className="flex items-center gap-3 pr-6">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 text-white"
            style={{ borderColor: INK, background: 'linear-gradient(45deg,#FEDA75,#FA7E1E,#D62976,#962FBF,#4F5BD5)' }}
          >
            <InstagramGlyph />
          </span>
          <div className="min-w-0">
            <p className="font-['Space_Grotesk'] text-sm font-bold">Like Attend75?</p>
            <p className="text-xs opacity-70">Follow @attend.75 to hear about new features first</p>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button type="button" onClick={handleHide} className="a75-btn rounded-xl px-3 py-2 text-xs font-bold opacity-70 hover:opacity-100">
            Hide
          </button>
          <a
            href={INSTAGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="a75-sticker flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white py-2 text-xs font-bold"
          >
            Open Instagram <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>
    </div>
  )
}

/**
 * Static "Follow the creator" section for desktop dashboard and Profile page.
 */
function FollowCreatorSection({ className = '' }) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <span className="text-[11px] font-medium text-[#9F9AB5]">Follow the creator</span>
      <a
        href={INSTAGRAM_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#3D3660] border border-white/10 text-[#D8D4E7] transition hover:border-[#E1306C]/40 hover:text-[#E1306C]"
        aria-label="Instagram"
      >
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="5" ry="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1.2" />
        </svg>
      </a>
    </div>
  )
}

export { FollowCreatorCard, FollowCreatorSection, INSTAGRAM_URL }
export default FollowCreatorCard
