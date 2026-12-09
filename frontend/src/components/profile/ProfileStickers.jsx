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
/**
 * On/off sticker. `disabled` blocks taps while saving. `locked` means the
 * switch can't be used yet (for example, notifications are off): it looks
 * dimmed but a tap calls `onLockedTap` so the page can explain why or fix it.
 */
export function FlipSticker({ label, desc, icon: StickerIcon, color, on, onToggle, disabled = false, locked = false, onLockedTap, tilt = 0, children }) {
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
          aria-disabled={locked || undefined}
          onClick={() => (locked ? onLockedTap?.() : onToggle(!on))}
          initial={{ rotateX: -90, opacity: 0.6 }}
          animate={{ rotateX: 0, opacity: 1 }}
          exit={{ rotateX: 90, opacity: 0.6 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          whileTap={{ scale: 0.97 }}
          className={`a75-sticker flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left disabled:opacity-60 ${locked ? 'opacity-60' : ''}`}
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

const FEEDBACK_TOPICS = [
  { key: 'Idea', label: '💡 Idea' },
  { key: 'Bug', label: '🐞 Bug' },
  { key: 'Wrong data', label: '📉 Wrong data' },
]
const FEEDBACK_MAX = 500

/** Feedback as a lilac sticker: pick a topic, write, send. Shows a stamp when sent. */
export function FeedbackSticker({ value, onChange, topic, onTopic, onSubmit, busy, sent, error }) {
  const empty = !value.trim()
  return (
    <form onSubmit={onSubmit} className="a75-sticker relative overflow-hidden rounded-xl bg-[#C4B0FF] p-3.5" style={{ color: INK }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-['Space_Grotesk'] text-[15px] font-bold leading-tight">Tell us what to build next</p>
          <p className="text-[11px] opacity-70">We read every message.</p>
        </div>
        <span aria-hidden="true" className="text-xl">💬</span>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Feedback topic">
        {FEEDBACK_TOPICS.map((t) => {
          const picked = topic === t.key
          return (
            <button
              key={t.key}
              type="button"
              role="radio"
              aria-checked={picked}
              onClick={() => onTopic(t.key)}
              className="rounded-full border-2 px-2.5 py-1 text-[11px] font-bold transition-colors"
              style={{ borderColor: INK, background: picked ? INK : 'rgba(255,255,255,0.55)', color: picked ? '#C4B0FF' : INK }}
            >
              {t.label}
            </button>
          )
        })}
      </div>

      <div className="relative mt-2.5">
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value.slice(0, FEEDBACK_MAX))}
          placeholder={topic === 'Bug' ? 'What went wrong, and on which page?' : topic === 'Wrong data' ? 'Which subject or date looks wrong?' : 'A feature, a page, anything…'}
          rows={3}
          aria-label="Feedback message"
          className="w-full resize-none rounded-lg border-2 bg-white px-3 pb-5 pt-2 text-[13px] text-[#16131F] outline-none placeholder:text-[#16131F]/45 focus:ring-2 focus:ring-[#16131F]/20"
          style={{ borderColor: INK }}
        />
        <span className="pointer-events-none absolute bottom-2 right-3 font-mono text-[9px] font-bold opacity-45">{value.length}/{FEEDBACK_MAX}</span>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-3">
        <span className="min-w-0 text-[11px] font-semibold">
          {error ? <span className="text-[#8A1C1C]">{error}</span> : null}
        </span>
        <button
          type="submit"
          disabled={busy || empty}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-4 py-2 text-[12px] font-bold text-[#C4B0FF] transition active:translate-y-px disabled:opacity-50"
          style={{ background: INK }}
        >
          {busy ? 'Sending…' : 'Send'}
          {!busy ? <span aria-hidden="true">→</span> : null}
        </button>
      </div>

      <AnimatePresence>
        {sent ? (
          <Motion.div
            key="sent"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex flex-col items-center justify-center bg-[#C4B0FF]/95"
            role="status"
          >
            <Motion.span
              initial={{ scale: 2.2, rotate: -25, opacity: 0 }}
              animate={{ scale: 1, rotate: -8, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 14 }}
              className="rounded-xl border-[3px] px-4 py-1.5 font-['Space_Grotesk'] text-lg font-bold"
              style={{ borderColor: INK }}
            >
              SENT ✓
            </Motion.span>
            <p className="mt-2 text-[12px] font-semibold opacity-75">Thank you! We’ll take a look.</p>
          </Motion.div>
        ) : null}
      </AnimatePresence>
    </form>
  )
}

const InstagramGlyph = (props) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" {...props}>
    <rect x="3" y="3" width="18" height="18" rx="5" ry="5" />
    <circle cx="12" cy="12" r="4" />
    <circle cx="17.5" cy="6.5" r="1.2" fill="currentColor" />
  </svg>
)

/** "Need help?" sticker that opens our Instagram DMs. */
export function HelpSticker({ href, handle = '@attend.75' }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="a75-sticker flex items-center gap-3 rounded-xl px-3.5 py-3"
      style={{ background: 'linear-gradient(120deg,#FFB45E,#FF8A8A 55%,#FF9FD0)', color: INK, transform: 'rotate(-0.5deg)' }}
    >
      <span className="a75-sticker flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white">
        <InstagramGlyph className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-['Space_Grotesk'] text-[14px] font-bold leading-tight">Need help? Message us</span>
        <span className="block text-[11px] opacity-75">Questions or problems, DM us on Instagram {handle}</span>
      </span>
      <span className="shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FF9FD0]" style={{ background: INK }}>DM →</span>
    </a>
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
