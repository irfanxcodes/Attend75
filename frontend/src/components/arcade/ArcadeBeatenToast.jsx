import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, MotionConfig, motion as Motion } from 'framer-motion'
import { X } from 'lucide-react'
import useAppStore from '../../hooks/useAppStore'
import useTourFinished from '../../hooks/useTourFinished'
import { collegeSupports } from '../../colleges/registry'
import { useTopBannerSlot } from '../../pwa/topBannerSlot'
import { getBeatenScores } from '../../services/arcadeApi'
import { GAME_TITLES } from './gameTitles'

const INK = '#16131F'

// How long the banner stays before sliding away on its own.
export const BEATEN_TOAST_MS = 8000
// How often to look again while the app stays open.
const REFRESH_MS = 5 * 60_000

const seenKey = (collegeId, rollNumber) =>
  `attend75.arcade.beatenSeen.${collegeId || 'icfai'}.${String(rollNumber || '').toUpperCase()}`

function readSeen(key) {
  try { return Number(window.localStorage.getItem(key)) || 0 } catch { return 0 }
}

function writeSeen(key, value) {
  try { window.localStorage.setItem(key, String(value)) } catch { /* storage unavailable */ }
}

/** Arcade news newer than what this device last showed. Loads on open, on return to the app and every few minutes. */
function useBeatenScores(token, key, enabled) {
  const [events, setEvents] = useState([])
  useEffect(() => {
    if (!token || !enabled) return undefined
    let live = true
    const load = () => {
      getBeatenScores(token, readSeen(key) || null)
        .then((list) => { if (live) setEvents(list.filter((event) => GAME_TITLES[event.game])) })
        .catch(() => {}) // news is optional; never disturb the page
    }
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    load()
    const timer = setInterval(load, REFRESH_MS)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      live = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [token, key, enabled])
  return events
}

function alsoLine(otherGames) {
  if (!otherGames.length) return ''
  if (otherGames.length === 1) return `Also passed in ${otherGames[0]}`
  return `Also passed in ${otherGames.length} more games`
}

/**
 * Top banner: "Bilal beat your Flappy Bird best". Shown once for each new
 * pass on this device, then slides away. Tap Play to go try again, swipe up
 * or tap × to dismiss. Not mounted during a game (see AppLayout).
 */
export default function ArcadeBeatenToast() {
  const { state: { session, user } } = useAppStore()
  const navigate = useNavigate()
  const token = session?.token
  const rollNumber = user?.rollNumber
  const enabled = Boolean(token) && user?.authProvider !== 'demo' && collegeSupports(session?.capabilities, 'arcade')
  const key = seenKey(session?.collegeId, rollNumber)
  const events = useBeatenScores(token, key, enabled)
  const tourFinished = useTourFinished()
  const [shown, setShown] = useState(null) // { lead, otherGames, newestAt } while visible
  const [handledAt, setHandledAt] = useState(0)

  const newestAt = events.reduce((max, event) => Math.max(max, Date.parse(event.at) || 0), 0)
  // New news arrived: decide once whether to show it (React's "adjust state
  // when props change" pattern, no effect needed).
  if (enabled && newestAt && rollNumber && tourFinished && newestAt !== handledAt) {
    setHandledAt(newestAt)
    if (newestAt > readSeen(key)) {
      const [lead, ...rest] = events
      setShown({ lead, otherGames: rest.map((event) => GAME_TITLES[event.game]), newestAt })
    }
  }

  // A Friend Circle banner may hold the top of the screen; wait for it.
  const visible = useTopBannerSlot('arcade-beaten', Boolean(shown))

  useEffect(() => {
    if (shown && visible) writeSeen(key, shown.newestAt)
  }, [key, shown, visible])

  useEffect(() => {
    if (!shown || !visible) return undefined
    const id = window.setTimeout(() => setShown(null), BEATEN_TOAST_MS)
    return () => window.clearTimeout(id)
  }, [shown, visible])

  const lead = shown?.lead
  const title = lead ? GAME_TITLES[lead.game] : ''
  const name = lead?.by_name || 'Someone'
  const who = lead?.others ? `${name} and ${lead.others} other${lead.others === 1 ? '' : 's'}` : name
  const also = shown ? alsoLine(shown.otherGames) : ''

  return (
    <MotionConfig reducedMotion="user">
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+12px)] z-[110] flex justify-center px-3 md:top-[96px]"
      >
        <AnimatePresence>
          {shown && visible ? (
            <Motion.div
              key="arcade-beaten"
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
                onClick={() => { setShown(null); navigate(`/app/arcade/${lead.game}`) }}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 bg-[#FFD84D] font-['Space_Grotesk'] text-[16px] font-bold"
                  style={{ borderColor: INK }}
                >
                  {name.trim().charAt(0).toUpperCase() || '?'}
                </span>
                <span className="min-w-0">
                  <span className="block font-['Space_Grotesk'] text-[11px] font-bold uppercase tracking-[0.12em] opacity-60">Arcade</span>
                  <span className="block text-[13.5px] font-semibold leading-snug">{who} beat your {title} best</span>
                  <span className="block text-[11.5px] leading-snug opacity-70">
                    {lead.by_score} vs your {lead.your_best} · <span className="whitespace-nowrap">You&apos;re #{lead.your_rank} now</span>
                  </span>
                  {also ? <span className="block text-[11px] leading-snug opacity-60">{also}</span> : null}
                </span>
                <span
                  className="ml-auto shrink-0 rounded-full px-3 py-1.5 text-[12px] font-bold text-white"
                  style={{ background: INK }}
                >
                  Play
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
