import '@fontsource/space-grotesk/700.css'
import '@fontsource/jetbrains-mono/500.css'
import { AnimatePresence, motion as Motion } from 'framer-motion'
import { LogOut } from 'lucide-react'

export const INK = '#16131F'

export function SectionTitle({ children, right }) {
  return (
    <div className="flex items-center justify-between px-1 pt-1">
      <h2 className="font-mono text-[11px] font-bold tracking-[0.14em] text-[#CFC5E8]">{children}</h2>
      {right}
    </div>
  )
}

/** Small "✓ Saved" pill; pass a new `tick` each time something saves. */
export function SavedPill({ tick, error = false }) {
  return (
    <AnimatePresence>
      {tick ? (
        <Motion.span
          key={tick}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className={`rounded-full bg-[#16131F] px-2 py-0.5 text-[10px] font-bold ${error ? 'text-[#FF8A8A]' : 'text-[#4EF0A0]'}`}
        >
          {error ? 'Couldn’t save' : '✓ Saved'}
        </Motion.span>
      ) : null}
    </AnimatePresence>
  )
}

/** The taped ID sticker at the top of the page. */
export function IdSticker({ initials, icon: FallbackIcon, name, roll, program, semester }) {
  const Fallback = FallbackIcon
  return (
    <Motion.div
      initial={{ opacity: 0, y: -10, rotate: -4 }}
      animate={{ opacity: 1, y: 0, rotate: -1.2 }}
      transition={{ type: 'spring', stiffness: 320, damping: 20 }}
      className="px-1"
    >
      <div className="a75-sticker relative rounded-2xl bg-[#FFB45E] px-4 pb-4 pt-5" style={{ color: INK }}>
        <span aria-hidden="true" className="absolute -top-1.5 left-1/2 h-3 w-12 -translate-x-1/2 -rotate-3 bg-white/55 shadow-sm" />
        <div className="flex items-center gap-3.5">
          <span className="a75-sticker flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white font-['Space_Grotesk'] text-xl font-bold">
            {initials || <Fallback className="h-7 w-7" strokeWidth={2} />}
          </span>
          <div className="min-w-0">
            <p className="truncate font-mono text-[10px] font-bold tracking-[0.14em] opacity-70">STUDENT{semester ? ` · ${semester.toUpperCase()}` : ''}</p>
            <p className="truncate font-['Space_Grotesk'] text-xl font-bold leading-tight">{name}</p>
            <p className="truncate font-mono text-[11px] font-bold opacity-70">{roll}{program ? ` · ${program}` : ''}</p>
          </div>
        </div>
      </div>
    </Motion.div>
  )
}

/**
 * A setting as a sticker. Tapping flips it over (like turning a card) and the
 * other face shows the new state: colour + ON, or grey + OFF.
 */
export function FlipSticker({ label, desc, icon: StickerIcon, color, on, onToggle, disabled = false, tilt = 0, children }) {
  const Icon = StickerIcon
  return (
    <div style={{ perspective: 800, transform: `rotate(${tilt}deg)` }}>
      <AnimatePresence mode="wait" initial={false}>
        <Motion.button
          key={on ? 'on' : 'off'}
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={label}
          disabled={disabled}
          onClick={() => onToggle(!on)}
          initial={{ rotateX: -90, opacity: 0.6 }}
          animate={{ rotateX: 0, opacity: 1 }}
          exit={{ rotateX: 90, opacity: 0.6 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          whileTap={{ scale: 0.97 }}
          className="a75-sticker flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left disabled:opacity-60"
          style={{ background: on ? color : '#615B89', color: on ? INK : '#F7F4FF', transformOrigin: 'center' }}
        >
          <Icon className="h-4 w-4 shrink-0" strokeWidth={2.2} />
          <span className="min-w-0 flex-1">
            <span className="block font-['Space_Grotesk'] text-[14px] font-bold leading-tight">{label}</span>
            {desc ? <span className="block text-[11px] opacity-70">{desc}</span> : null}
          </span>
          <span
            className="rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold"
            style={{ background: on ? INK : 'rgba(255,255,255,0.14)', color: on ? color : '#CFC5E8' }}
          >
            {on ? 'ON' : 'OFF'}
          </span>
        </Motion.button>
      </AnimatePresence>
      {children}
    </div>
  )
}

export function LogoutSticker({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="a75-sticker mx-auto flex items-center gap-2 rounded-full bg-[#FF8A8A] px-5 py-2.5 font-['Space_Grotesk'] text-sm font-bold"
      style={{ color: INK }}
    >
      <LogOut className="h-4 w-4" /> Log out
    </button>
  )
}

/** Confirmation before logging out (Marks sticker-sheet style). */
export function ConfirmLogoutSheet({ open, busy = false, onCancel, onConfirm }) {
  return (
    <AnimatePresence>
      {open ? (
        <Motion.div
          className="fixed inset-0 z-[110] flex items-end justify-center bg-black/55 sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onCancel}
        >
          <Motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="logout-title"
            className="w-full max-w-md rounded-t-3xl border-2 border-b-0 bg-[#FF8A8A] px-5 pb-[calc(24px+env(safe-area-inset-bottom))] pt-3 text-center sm:rounded-3xl sm:border-b-2"
            style={{ borderColor: INK, color: INK }}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
          >
            <span className="mx-auto block h-1.5 w-12 rounded-full bg-[#16131F]/30" aria-hidden="true" />
            <p id="logout-title" className="mt-4 font-['Space_Grotesk'] text-xl font-bold">Log out of Attend75?</p>
            <p className="mt-1 text-[13px] opacity-75">You’ll need your portal password to log back in on this phone.</p>
            <div className="mt-5 flex gap-3">
              <button type="button" onClick={onCancel} autoFocus className="a75-sticker flex-1 rounded-xl bg-white py-3 text-sm font-bold">Stay</button>
              <button type="button" onClick={onConfirm} disabled={busy} className="a75-sticker flex-1 rounded-xl py-3 text-sm font-bold text-[#FF8A8A] disabled:opacity-70" style={{ background: INK }}>
                {busy ? 'Logging out…' : 'Log out'}
              </button>
            </div>
          </Motion.div>
        </Motion.div>
      ) : null}
    </AnimatePresence>
  )
}
