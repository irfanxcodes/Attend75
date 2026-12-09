import '@fontsource/space-grotesk/700.css'
import { useEffect, useRef } from 'react'
import { AnimatePresence, MotionConfig, motion as Motion, useDragControls } from 'framer-motion'

import { INK, SHEET_TONES } from './stickerTokens'

/**
 * Shared modal shell in the sticker style: a bottom sheet on phones and a
 * centred card from `sm:` up. Ink outline, solid tone fill, spring entrance.
 *
 * Every way of closing (backdrop tap, Esc, swipe down on the handle, the
 * caller's own button) goes through `onClose`, so they all mean the same thing.
 */
function StickerSheet({
  open,
  onClose,
  tone = 'blue',
  labelledBy,
  describedBy,
  role = 'dialog',
  zIndex = 120,
  className = '',
  children,
}) {
  const panelRef = useRef(null)
  const dragControls = useDragControls()
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose }, [onClose])

  // Esc closes; focus moves into the sheet and returns to the opener on close.
  useEffect(() => {
    if (!open) return undefined
    const previous = document.activeElement
    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current
      if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true })
    })
    const handleKey = (event) => {
      if (event.key === 'Escape') onCloseRef.current?.()
    }
    window.addEventListener('keydown', handleKey)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', handleKey)
      if (previous && typeof previous.focus === 'function') previous.focus({ preventScroll: true })
    }
  }, [open])

  const handleDragEnd = (_event, info) => {
    if (info.offset.y > 100 || info.velocity.y > 500) onClose?.()
  }

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {open ? (
          <Motion.div
            className="fixed inset-0 flex items-end justify-center bg-black/55 sm:items-center sm:p-6"
            style={{ zIndex }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.18 } }}
            onClick={onClose}
          >
            <Motion.div
              ref={panelRef}
              role={role}
              aria-modal="true"
              aria-labelledby={labelledBy}
              aria-describedby={describedBy}
              tabIndex={-1}
              className={`max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border-2 border-b-0 px-5 pb-[calc(24px+env(safe-area-inset-bottom))] pt-3 outline-none sm:rounded-3xl sm:border-b-2 sm:pb-6 ${className}`}
              style={{ borderColor: INK, color: INK, background: SHEET_TONES[tone] || tone }}
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%', transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }}
              transition={{ type: 'spring', stiffness: 380, damping: 34 }}
              drag="y"
              dragControls={dragControls}
              dragListener={false}
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.6 }}
              onDragEnd={handleDragEnd}
              onClick={(event) => event.stopPropagation()}
            >
              <div
                className="-mx-5 -mt-3 flex cursor-grab touch-none justify-center pb-2 pt-3 active:cursor-grabbing"
                onPointerDown={(event) => dragControls.start(event)}
                aria-hidden="true"
              >
                <span className="block h-1.5 w-12 rounded-full bg-[#16131F]/30" />
              </div>
              <div className="a75-rise">{children}</div>
            </Motion.div>
          </Motion.div>
        ) : null}
      </AnimatePresence>
    </MotionConfig>
  )
}

/** Title in the sheet's display font. */
export function SheetTitle({ id, children, className = '' }) {
  return <h2 id={id} className={`font-['Space_Grotesk'] text-xl font-bold leading-tight ${className}`}>{children}</h2>
}

/** Ink-outlined sticker button. `variant` is "light", "ink" or "plain". */
export function SheetButton({ variant = 'light', className = '', style, children, ...props }) {
  if (variant === 'plain') {
    return (
      <button type="button" className={`a75-btn w-full rounded-xl py-2.5 text-sm font-bold opacity-70 hover:opacity-100 ${className}`} {...props}>
        {children}
      </button>
    )
  }
  const inkStyle = variant === 'ink' ? { background: INK, color: '#FFFFFF' } : { background: '#FFFFFF' }
  return (
    <button type="button" className={`a75-sticker w-full rounded-xl py-3 text-sm font-bold disabled:opacity-70 ${className}`} style={{ ...inkStyle, ...style }} {...props}>
      {children}
    </button>
  )
}

/** Square emoji badge shown above a sheet title. */
export function SheetEmoji({ children }) {
  return (
    <span aria-hidden="true" className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border-2 bg-white text-[28px]" style={{ borderColor: INK }}>
      {children}
    </span>
  )
}

export default StickerSheet
