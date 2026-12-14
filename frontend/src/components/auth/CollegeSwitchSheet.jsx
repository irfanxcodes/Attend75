import { useEffect, useId, useRef } from 'react'
import { AnimatePresence, MotionConfig, motion as Motion } from 'framer-motion'

const SHEET_SPRING = { type: 'spring', stiffness: 380, damping: 34 }
const DISMISS_DRAG = 90

function Check() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[15px] w-[15px]">
      <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// "Not at ICFAI / IBS? Switch college" — sits under the sign-in card, in thumb reach.
export function CollegeSwitchLink({ collegeName, onOpen, disabled, buttonRef }) {
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-1.5 text-xs text-[#CFC5E8]">
      <Motion.span key={collegeName} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
        Not at <span className="font-bold text-[#F7F4FF]">{collegeName}</span>?
      </Motion.span>
      <button
        ref={buttonRef}
        type="button"
        onClick={onOpen}
        disabled={disabled}
        aria-haspopup="dialog"
        className="group relative rounded-md px-0.5 py-1 font-extrabold text-[#F59B74] outline-none transition-colors hover:text-[#FFB592] focus-visible:ring-2 focus-visible:ring-[#F59B74]/60 disabled:opacity-50"
      >
        Switch college
        <Motion.span
          aria-hidden="true"
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.45, delay: 0.35, ease: [0.25, 1, 0.4, 1] }}
          className="absolute inset-x-0.5 bottom-0.5 h-[1.5px] origin-left rounded-full bg-current"
        />
      </button>
    </p>
  )
}

export default function CollegeSwitchSheet({ open, colleges, currentCollegeId, onSelect, onClose }) {
  const titleId = useId()
  const currentRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const raf = window.requestAnimationFrame(() => currentRef.current?.focus())
    return () => {
      window.removeEventListener('keydown', onKey)
      window.cancelAnimationFrame(raf)
    }
  }, [open, onClose])

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {open ? (
          <div className="fixed inset-0 z-50 flex items-end justify-center">
            <Motion.div
              aria-hidden="true"
              className="absolute inset-0 bg-[#140F2C]/60 backdrop-blur-[3px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              onClick={onClose}
            />
            <Motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              className="relative w-full max-w-md rounded-t-[28px] border-t border-white/[0.14] bg-[#3A3660] px-5 pb-[calc(1.75rem+env(safe-area-inset-bottom))] pt-2.5 shadow-[0_-20px_50px_rgba(0,0,0,0.4)]"
              initial={{ y: '105%' }}
              animate={{ y: 0 }}
              exit={{ y: '105%', transition: { duration: 0.25, ease: [0.4, 0, 1, 1] } }}
              transition={SHEET_SPRING}
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.6 }}
              onDragEnd={(_, info) => { if (info.offset.y > DISMISS_DRAG || info.velocity.y > 600) onClose() }}
            >
              <div aria-hidden="true" className="mx-auto mb-4 h-[5px] w-10 rounded-full bg-white/[0.22]" />
              <h2 id={titleId} className="text-[17px] font-bold text-[#F5F5F5]">Switch college</h2>
              <p className="mb-4 mt-0.5 text-xs text-[#CFC5E8]">Pick the portal you sign in with.</p>
              <div className="space-y-2.5">
                {colleges.map((college, index) => {
                  const selected = college.id === currentCollegeId
                  return (
                    <Motion.button
                      key={college.id}
                      ref={selected ? currentRef : undefined}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => (selected ? onClose() : onSelect(college.id))}
                      initial={{ opacity: 0, y: 14 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.08 + index * 0.06, duration: 0.3, ease: [0.25, 1, 0.4, 1] }}
                      whileTap={{ scale: 0.98 }}
                      className={`flex w-full items-center gap-3 rounded-[18px] border px-3.5 py-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#F59B74]/60 ${
                        selected ? 'border-[#F59B74]/60 bg-[#F59B74]/[0.12]' : 'border-white/[0.14] bg-white/[0.07] hover:bg-white/[0.11]'
                      }`}
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2D2845]/80 font-['Space_Grotesk'] text-[13px] font-extrabold text-[#FF916C] ring-1 ring-white/10">
                        {college.partnerLabel}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-[#F7F4FF]">{college.displayName}</span>
                        <span className="mt-0.5 block text-[11px] text-[#B7AECF]">Sign in with your {college.loginLabel.toLowerCase()}</span>
                      </span>
                      <span className="relative grid h-[26px] w-[26px] shrink-0 place-items-center" aria-hidden="true">
                        <span className="absolute inset-0 rounded-full border-[1.5px] border-white/[0.22]" />
                        <AnimatePresence>
                          {selected ? (
                            <Motion.span
                              className="absolute inset-0 grid place-items-center rounded-full bg-[#F59B74] text-[#1D183E]"
                              initial={{ scale: 0.3, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              exit={{ scale: 0.3, opacity: 0 }}
                              transition={{ type: 'spring', stiffness: 500, damping: 22 }}
                            >
                              <Check />
                            </Motion.span>
                          ) : null}
                        </AnimatePresence>
                      </span>
                    </Motion.button>
                  )
                })}
              </div>
            </Motion.div>
          </div>
        ) : null}
      </AnimatePresence>
    </MotionConfig>
  )
}
