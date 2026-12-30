import { useCallback, useEffect, useState } from 'react'
import { MotionConfig, motion as Motion } from 'framer-motion'
import { getLeaderboard } from '../../services/arcadeApi'

// Chunky "sticker" look shared with City Clash: flat colour, ink outline, hard shadow.
const STICKER = 'border-[2.5px] border-[#16131F] shadow-[3px_3px_0_#16131F]'
const STICKER_SM = 'border-[2.5px] border-[#16131F] shadow-[2px_2px_0_#16131F]'
const SPRING = { type: 'spring', stiffness: 420, damping: 24 }

const PODIUM = {
  1: { bg: 'bg-[#FFD84D]', height: 104, delay: 0.05 },
  2: { bg: 'bg-[#E6E2F5]', height: 78, delay: 0.18 },
  3: { bg: 'bg-[#F2B98C]', height: 60, delay: 0.3 },
}

const formatScore = (value) => Number(value || 0).toLocaleString('en-IN')
const firstName = (name) => String(name || 'Anonymous').trim().split(/\s+/)[0]
const initial = (name) => (String(name || 'A').trim()[0] || 'A').toUpperCase()

/** Points needed to pass the player ranked just above. A tie keeps the earlier player, so one more point is needed. */
function pointsToPass(me, above) {
  if (!me || !above) return null
  return Math.max(1, above.score - me.score + 1)
}

/**
 * Leaderboard for an arcade game.
 *
 * Shows the top three on a podium and the rest as a list. The signed-in
 * player is the only coral row; if they rank below the list, a coral bar is
 * pinned to the bottom so they never have to scroll to find themselves.
 *
 * Props:
 *   gameSlug  - Game identifier (e.g. "flappy")
 *   token     - Session token (string or null)
 *   onClose   - Optional callback for modal dismiss
 */
function Leaderboard({ gameSlug, token, onClose }) {
  const [entries, setEntries] = useState([])
  const [userEntry, setUserEntry] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const fetchLeaderboard = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getLeaderboard(gameSlug, token)
      setEntries(data?.entries || [])
      setUserEntry(data?.user_entry || null)
    } catch (err) {
      setError(err.message || 'Unable to load leaderboard.')
    } finally {
      setLoading(false)
    }
  }, [gameSlug, token])

  useEffect(() => {
    fetchLeaderboard()
  }, [fetchLeaderboard])

  const isMe = (entry) => userEntry != null && entry.user_id === userEntry.user_id
  const userVisibleInList = userEntry != null && entries.some(isMe)
  const showPodium = entries.length >= 3
  const podium = showPodium ? entries.slice(0, 3) : []
  const rest = showPodium ? entries.slice(3) : entries
  const ready = !loading && !error && entries.length > 0

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative flex flex-col" data-testid="leaderboard">
        {onClose && (
          <div className="flex items-center justify-between pb-3">
            <h2 className="text-lg font-extrabold text-[#F7F4FF]">Leaderboard</h2>
            <button
              type="button"
              onClick={onClose}
              className={`flex h-9 w-9 items-center justify-center rounded-full bg-[#FFF8EC] text-[#16131F] ${STICKER_SM}`}
              aria-label="Close leaderboard"
            >
              ✕
            </button>
          </div>
        )}

        {loading && <LoadingState />}
        {error && <ErrorState message={error} onRetry={fetchLeaderboard} />}
        {!loading && !error && entries.length === 0 && <EmptyState />}

        {ready && showPodium && <Podium entries={podium} isMe={isMe} />}

        {ready && (
          <ol className="space-y-2 px-0.5 pt-3" aria-label="Leaderboard">
            {rest.map((entry, index) => {
              const mine = isMe(entry)
              const above = entries[entry.rank - 2]
              const gap = mine ? pointsToPass(entry, above) : null
              return (
                <li key={entry.rank}>
                  <Row entry={entry} mine={mine} index={index} />
                  {mine && gap ? <GapChip gap={gap} rank={above.rank} /> : null}
                </li>
              )
            })}
          </ol>
        )}

        {ready && userEntry && !userVisibleInList && (
          <PinnedYou entry={userEntry} above={entries[userEntry.rank - 2]} />
        )}
      </div>
    </MotionConfig>
  )
}

function Crown() {
  return (
    <Motion.svg
      width="34"
      height="26"
      viewBox="0 0 24 18"
      className="absolute -top-8"
      aria-hidden="true"
      animate={{ y: [0, -4, 0], rotate: [0, -4, 0] }}
      transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
    >
      <path d="M2 16 L3.5 5 L8.5 10 L12 2.5 L15.5 10 L20.5 5 L22 16 Z" fill="#FFD84D" stroke="#16131F" strokeWidth="1.6" strokeLinejoin="round" />
    </Motion.svg>
  )
}

function Podium({ entries, isMe }) {
  const [first, second, third] = entries
  return (
    <div className="flex items-end justify-center gap-2.5 px-1 pt-10" role="group" aria-label="Top three players">
      {[second, first, third].map((entry) => {
        const spec = PODIUM[entry.rank]
        const mine = isMe(entry)
        const leader = entry.rank === 1
        return (
          <div key={entry.rank} className="relative flex min-w-0 flex-1 flex-col items-center">
            {leader ? <Crown /> : null}
            <Motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ ...SPRING, delay: spec.delay + 0.15 }}
              className={`mb-1.5 flex items-center justify-center rounded-full font-extrabold text-[#16131F] ${STICKER_SM} ${spec.bg} ${leader ? 'h-14 w-14 text-[22px]' : 'h-11 w-11 text-[18px]'} ${mine ? 'ring-4 ring-[#FF916C]' : ''}`}
              aria-hidden="true"
            >
              {initial(entry.username)}
            </Motion.div>
            <span className="max-w-full truncate text-[12.5px] font-bold text-[#F7F4FF]">
              {firstName(entry.username)}
              {mine ? <span className="ml-1 rounded bg-[#16131F] px-1 py-px text-[8.5px] font-extrabold tracking-wider text-[#FFD84D]">YOU</span> : null}
            </span>
            <Motion.div
              initial={{ scaleY: 0 }}
              animate={{ scaleY: 1 }}
              transition={{ ...SPRING, delay: spec.delay }}
              style={{ height: spec.height, transformOrigin: 'bottom' }}
              className={`mt-1.5 flex w-full flex-col items-center rounded-t-xl border-b-0 pt-2 text-[#16131F] ${STICKER} ${spec.bg}`}
            >
              <span className="text-[30px] font-extrabold leading-none">{entry.rank}</span>
              <span className="mt-1 text-[13px] font-extrabold">{formatScore(entry.score)}</span>
            </Motion.div>
          </div>
        )
      })}
    </div>
  )
}

function Row({ entry, mine, index }) {
  const delay = Math.min(0.45 + index * 0.05, 1)
  return (
    <Motion.div
      initial={{ opacity: 0, y: 14, scale: 0.96 }}
      animate={mine ? { opacity: 1, y: 0, scale: 1, rotate: [0, -1.2, 1, -0.4, 0] } : { opacity: 1, y: 0, scale: 1 }}
      transition={mine ? { ...SPRING, delay, rotate: { delay: delay + 0.6, duration: 0.6 } } : { ...SPRING, delay }}
      className={[
        'flex items-center gap-2.5 rounded-[14px] pl-2 pr-3',
        STICKER,
        mine ? 'h-[54px] bg-[#FF916C] text-[#16131F]' : 'h-[46px] bg-[#3B3566] text-[#F7F4FF]',
      ].join(' ')}
      aria-current={mine ? 'true' : undefined}
    >
      <span
        className={[
          'flex shrink-0 items-center justify-center rounded-full border-2 border-[#16131F] font-extrabold',
          mine ? 'h-8 w-8 bg-[#FFF8EC] text-[15px] text-[#16131F]' : 'h-7 w-7 bg-[#463F78] text-[13px]',
        ].join(' ')}
      >
        {entry.rank}
      </span>
      <span className={`min-w-0 flex-1 truncate font-bold ${mine ? 'text-[15.5px]' : 'text-[14px]'}`}>
        {entry.username || 'Anonymous'}
        {mine ? <span className="ml-1.5 rounded bg-[#16131F] px-1.5 py-0.5 align-[2px] text-[9px] font-extrabold tracking-wider text-[#FFD84D]">YOU</span> : null}
      </span>
      <span className={`font-extrabold ${mine ? 'text-[18px] text-[#16131F]' : 'text-[16px] text-[#4EF0A0]'}`}>
        {formatScore(entry.score)}
      </span>
    </Motion.div>
  )
}

function GapChip({ gap, rank }) {
  return (
    <Motion.span
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...SPRING, delay: 1 }}
      className={`relative ml-10 mt-2 inline-block rounded-lg bg-[#FFD84D] px-2.5 py-[3px] text-[11px] font-extrabold text-[#16131F] ${STICKER_SM}`}
    >
      {formatScore(gap)} to pass #{rank}
    </Motion.span>
  )
}

/** The player's own row when they rank below the visible list. */
function PinnedYou({ entry, above }) {
  const gap = pointsToPass(entry, above)
  return (
    <Motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...SPRING, delay: 0.3 }}
      className={`sticky bottom-3 z-10 mt-4 flex h-[60px] items-center gap-2.5 rounded-2xl bg-[#FF916C] pl-2.5 pr-3.5 text-[#16131F] ${STICKER}`}
      aria-label={`Your rank: ${entry.rank}`}
    >
      <span className="flex h-[34px] min-w-[40px] items-center justify-center rounded-[10px] border-2 border-[#16131F] bg-[#FFF8EC] px-1.5 text-[16px] font-extrabold">
        #{entry.rank}
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <b className="block truncate text-[14px] font-extrabold">{entry.username || 'You'}</b>
        <small className="text-[11.5px] font-bold opacity-80">
          {gap ? `${formatScore(gap)} to pass #${above.rank}` : 'Beat your best to climb'}
        </small>
      </span>
      <span className="text-[19px] font-extrabold">{formatScore(entry.score)}</span>
    </Motion.div>
  )
}

function LoadingState() {
  return (
    <div className="space-y-2 py-2" aria-label="Loading leaderboard">
      {Array.from({ length: 7 }).map((_, i) => (
        <div key={i} className="flex h-[46px] animate-pulse items-center gap-2.5 rounded-[14px] border-[2.5px] border-[#16131F] bg-[#3B3566] pl-2 pr-3 shadow-[3px_3px_0_#16131F]">
          <div className="h-7 w-7 rounded-full bg-white/10" />
          <div className="h-3.5 flex-1 rounded bg-white/10" />
          <div className="h-3.5 w-12 rounded bg-white/10" />
        </div>
      ))}
    </div>
  )
}

function ErrorState({ message, onRetry }) {
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <p className="text-sm text-[#B9B2DC]">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className={`rounded-full bg-[#FFD84D] px-5 py-2 text-sm font-extrabold text-[#16131F] ${STICKER_SM}`}
      >
        Retry
      </button>
    </div>
  )
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-center">
      <p className="text-base font-extrabold text-[#F7F4FF]">No scores yet</p>
      <p className="text-sm text-[#B9B2DC]">Be the first on the board.</p>
    </div>
  )
}

export default Leaderboard
