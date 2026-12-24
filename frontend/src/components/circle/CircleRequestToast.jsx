import { useEffect, useState } from 'react'
import { AnimatePresence, MotionConfig, motion as Motion } from 'framer-motion'
import { X } from 'lucide-react'
import { isTourActive, subscribe } from '../../pwa/attentionQueue'
import { isWalkthroughDone } from '../../pwa/installCoordinator'

const INK = '#16131F'

// How long the banner stays before sliding away on its own.
export const REQUEST_TOAST_MS = 8000

const seenKey = (collegeId, rollNumber) =>
  `attend75.circle.requestBannerSeen.${collegeId || 'icfai'}.${String(rollNumber || '').toUpperCase()}`

function readSeen(key) {
  try { return Number(window.localStorage.getItem(key)) || 0 } catch { return 0 }
}

function writeSeen(key, value) {
  try { window.localStorage.setItem(key, String(value)) } catch { /* storage unavailable */ }
}

/** The tour (and its quiet gap) is over, so a banner won't talk over it. */
function useTourFinished() {
  const [finished, setFinished] = useState(() => isWalkthroughDone() && !isTourActive())
  useEffect(() => subscribe(() => setFinished(isWalkthroughDone() && !isTourActive())), [])
  return finished
}

/**
 * Top banner: "Asha wants to add you to their Friend Circle". Shown once
 * for each new request (newer than the last one shown on this device), then
 * slides away after a few seconds. Tap to open the Circle page, swipe up or
 * tap × to dismiss.
 */
export default function CircleRequestToast({ latestRequest, waiting, collegeId, rollNumber, onOpen }) {
  const tourFinished = useTourFinished()
  const key = seenKey(collegeId, rollNumber)
  const sentAt = latestRequest ? Date.parse(latestRequest.sentAt) || 0 : 0
  const [shown, setShown] = useState(null) // { name, others, sentAt } while visible
  const [handledSentAt, setHandledSentAt] = useState(0)

  // A newer request arrived: decide once whether to show it (React's
  // "adjust state when props change" pattern, no effect needed).
  if (sentAt && rollNumber && tourFinished && sentAt !== handledSentAt) {
    setHandledSentAt(sentAt)
    if (sentAt > readSeen(key)) {
      setShown({ name: latestRequest.name || 'A classmate', others: Math.max(0, (waiting || 1) - 1), sentAt })
    }
  }

  // Remember it on this device, so each request shows once even if the app
  // closes while the banner is up.
  useEffect(() => {
    if (shown) writeSeen(key, shown.sentAt)
  }, [key, shown])

  useEffect(() => {
    if (!shown) return undefined
    const id = window.setTimeout(() => setShown(null), REQUEST_TOAST_MS)
    return () => window.clearTimeout(id)
  }, [shown])

  const initial = (shown?.name || '?').trim().charAt(0).toUpperCase()
  const who = shown?.others
    ? `${shown.name} and ${shown.others} other${shown.others === 1 ? '' : 's'} want`
    : `${shown?.name} wants`

  return (
    <MotionConfig reducedMotion="user">
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+12px)] z-[110] flex justify-center px-3 md:top-[96px]"
      >
        <AnimatePresence>
          {shown ? (
            <Motion.div
              key="circle-request"
              className="pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-2xl border-2 bg-white py-2.5 pl-2.5 pr-2"
              style={{ borderColor: INK, color: INK, boxShadow: `4px 4px 0 ${INK}` }}
              initial={{ y: -120, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -120, opacity: 0, transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0.7, bottom: 0 }}
              onDragEnd={(_event, info) => { if (info.offset.y < -40 || info.velocity.y < -400) setShown(null) }}
            >
              <button
                type="button"
                onClick={() => { setShown(null); onOpen?.() }}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 bg-[#FF8A7A] font-['Space_Grotesk'] text-[16px] font-bold"
                  style={{ borderColor: INK }}
                >
                  {initial}
                </span>
                <span className="min-w-0">
                  <span className="block font-['Space_Grotesk'] text-[11px] font-bold uppercase tracking-[0.12em] opacity-60">Friend Circle</span>
                  <span className="block text-[13.5px] font-semibold leading-snug">{who} to add you to their Friend Circle</span>
                </span>
                <span
                  className="ml-auto shrink-0 rounded-full px-3 py-1.5 text-[12px] font-bold text-white"
                  style={{ background: INK }}
                >
                  View
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShown(null)}
                aria-label="Dismiss"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-black/5"
              >
                <X className="h-4 w-4" strokeWidth={2.4} />
              </button>
            </Motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </MotionConfig>
  )
}
