/**
 * Dashboard posts, at the top of the admin Feedback page. Students send club
 * events and messages from the dashboard slot; nothing shows until it is
 * approved here. One post per card is live at a time: approving a new one
 * replaces it, and "Remove" brings back the invite card.
 */
import { useCallback, useEffect, useState } from 'react'
import { decideAdminDashboardPost, fetchAdminDashboardPosts, parseAdminSession } from '../../services/adminApi'
import { formatEventDate, formatMoment, formatTimeSlot } from '../support/contributionSlotData'
import { timeAgo } from '../../utils/timeAgo'

const EMPTY = { pending: [], live: [], past: [] }
const CARD_NAME = { event: 'Club event card', message: 'Message card' }
const STATUS_STYLE = {
  removed: 'bg-white/10 text-[#c9c3dc]',
  rejected: 'bg-[#FF5B5B]/15 text-[#FF8A8A]',
  ended: 'bg-[#6CB4FF]/15 text-[#6CB4FF]',
  expired: 'bg-[#FFB23E]/15 text-[#FFB23E]',
}
// "expired": its show-until time passed before anyone approved it.
const STATUS_NAME = { removed: 'Removed', rejected: 'Rejected', ended: 'Ended', expired: 'Expired, not checked' }

function KindChip({ post }) {
  if (post.kind === 'event') return <span className="rounded-full bg-[#FF916C]/15 px-2 py-0.5 font-bold text-[#FF916C]">Club event</span>
  if (post.anonymous) return <span className="rounded-full bg-white/10 px-2 py-0.5 font-bold text-[#e6e0ff]">Anonymous message</span>
  return <span className="rounded-full bg-[#A78BFA]/20 px-2 py-0.5 font-bold text-[#C9B8FF]">Message</span>
}

function sender(post) {
  if (post.anonymous) return 'Name not saved'
  return [post.author_name, post.author_roll].filter(Boolean).join(' · ')
}

function shortText(post) {
  const text = post.kind === 'event' ? post.title : post.text
  return text && text.length > 48 ? `${text.slice(0, 47)}…` : text
}

function EventFacts({ post }) {
  const rows = [
    ['Date', formatEventDate(post.date)],
    ['Time', formatTimeSlot(post.start_time, post.end_time)],
    ['Where', post.place],
    ['Shows until', formatMoment(post.show_until)],
  ].filter(([, value]) => value)
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-[#7a6f94]">{label}</dt>
          <dd className="font-semibold text-[#f0ece4]">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function PostBody({ post }) {
  if (post.kind === 'event') {
    return (
      <>
        <p className="mt-2 break-words text-[14px] font-bold text-[#f0ece4]">{post.title}</p>
        <p className="break-words text-[12px] text-[#9F9AB5]">{post.club}</p>
        <EventFacts post={post} />
        {post.details ? <p className="mt-2 whitespace-pre-line break-words rounded-lg bg-black/20 px-3 py-2 text-[12px] text-[#c9c3dc]">{post.details}</p> : null}
      </>
    )
  }
  return <p className="mt-2 whitespace-pre-line break-words text-[13px] leading-relaxed text-[#f0ece4]">“{post.text}”</p>
}

function LiveCard({ kind, post, busy, onRemove }) {
  return (
    <div className={`rounded-xl border p-3 ${post ? 'border-[#4EF0A0]/30 bg-[#4EF0A0]/[0.06]' : 'border-white/[0.06] bg-white/[0.03]'}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#7a6f94]">{CARD_NAME[kind]}</p>
        {post ? <span className="flex items-center gap-1 text-[10px] font-bold text-[#4EF0A0]"><span className="h-1.5 w-1.5 rounded-full bg-[#4EF0A0]" />Live</span> : null}
      </div>
      {post ? (
        <>
          <PostBody post={post} />
          <p className="mt-2 text-[10px] text-[#7a6f94]">{sender(post)} · approved {timeAgo(post.decided_at)}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => onRemove(post)}
            className="mt-3 rounded-lg border border-[#FF5B5B]/40 px-3 py-1.5 text-[11px] font-semibold text-[#FF5B5B] transition hover:bg-[#FF5B5B]/10 disabled:opacity-50"
          >
            {busy ? 'Removing…' : 'Remove'}
          </button>
        </>
      ) : (
        <p className="mt-2 text-[12px] text-[#9F9AB5]">Showing the invite card.</p>
      )}
    </div>
  )
}

function WaitingPost({ post, liveNow, busy, onDecide }) {
  return (
    <li className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px]">
        <KindChip post={post} />
        <span className="text-[#7a6f94]">{timeAgo(post.created_at)}</span>
        <span className="text-[#9F9AB5]">{sender(post)}</span>
      </div>
      <PostBody post={post} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => onDecide(post, 'approve')}
          className="rounded-lg bg-[#4EF0A0] px-3 py-1.5 text-[11px] font-bold text-[#16131F] transition hover:brightness-110 disabled:opacity-50"
        >
          {busy === 'approve' ? 'Approving…' : 'Approve and show'}
        </button>
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => onDecide(post, 'reject')}
          className="rounded-lg border border-[#FF5B5B]/40 px-3 py-1.5 text-[11px] font-semibold text-[#FF5B5B] transition hover:bg-[#FF5B5B]/10 disabled:opacity-50"
        >
          {busy === 'reject' ? 'Rejecting…' : 'Reject'}
        </button>
        {liveNow ? <span className="text-[10px] text-[#FFB23E]">Replaces “{shortText(liveNow)}”, live now</span> : null}
      </div>
    </li>
  )
}

export default function DashboardPostsPanel({ collegeId = 'icfai', onChange }) {
  const sessionToken = parseAdminSession()?.sessionToken
  const [board, setBoard] = useState(EMPTY)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)
  const [showPast, setShowPast] = useState(false)

  const load = useCallback(async () => {
    if (!sessionToken) return
    try {
      const data = await fetchAdminDashboardPosts(sessionToken, collegeId)
      setBoard({ pending: data.pending || [], live: data.live || [], past: data.past || [] })
      setError('')
    } catch (err) {
      setError(err?.message || 'Could not load dashboard posts.')
    } finally {
      setLoaded(true)
    }
  }, [sessionToken, collegeId])

  useEffect(() => { load() }, [load])

  const decide = async (post, action) => {
    setBusy({ id: post.id, action })
    try {
      await decideAdminDashboardPost(sessionToken, post.id, action, collegeId)
      await load()
      onChange?.()
    } catch (err) {
      setError(err?.message || 'That did not work. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  const liveOf = (kind) => board.live.find((post) => post.kind === kind) || null
  const busyFor = (post) => (busy && busy.id === post.id ? busy.action : null)

  return (
    <section aria-labelledby="dashboard-posts-title" className="rounded-2xl border border-[#FF916C]/25 bg-[#2a2440] p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="dashboard-posts-title" className="text-[15px] font-bold text-[#f0ece4]">
            Dashboard posts
            {board.pending.length ? <span className="ml-2 rounded-full bg-[#FF916C]/20 px-1.5 py-0.5 align-middle text-[10px] font-bold text-[#FF916C]">{board.pending.length} waiting</span> : null}
          </h2>
          <p className="mt-0.5 text-[11px] text-[#9F9AB5]">Club events and messages from the dashboard. Nothing shows to students until you approve it.</p>
        </div>
        <button type="button" onClick={load} className="shrink-0 rounded-lg border border-white/10 px-2.5 py-1.5 text-[10px] font-semibold text-[#9F9AB5] transition hover:bg-white/5">
          ↻ Refresh posts
        </button>
      </div>

      {error ? <p role="alert" className="mt-3 rounded-lg border border-[#FF5B5B]/40 bg-[#FF5B5B]/10 px-3 py-2 text-[11px] text-[#FF8A8A]">{error}</p> : null}

      <div className="mt-4 grid gap-2 md:grid-cols-2">
        {['event', 'message'].map((kind) => {
          const post = liveOf(kind)
          return <LiveCard key={kind} kind={kind} post={post} busy={Boolean(post && busyFor(post))} onRemove={(item) => decide(item, 'remove')} />
        })}
      </div>

      <h3 className="mt-5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#7a6f94]">Waiting for you · {board.pending.length}</h3>
      {board.pending.length ? (
        <ul className="mt-2 space-y-2">
          {board.pending.map((post) => (
            <WaitingPost key={post.id} post={post} liveNow={liveOf(post.kind)} busy={busyFor(post)} onDecide={decide} />
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-[12px] text-[#9F9AB5]">
          {!sessionToken ? 'Sign in again to load dashboard posts.' : loaded ? 'Nothing waiting. New club events and messages show up here.' : 'Loading…'}
        </p>
      )}

      {board.past.length ? (
        <div className="mt-4">
          <button type="button" onClick={() => setShowPast((open) => !open)} aria-expanded={showPast} className="text-[11px] font-semibold text-[#9F9AB5] hover:text-[#f0ece4]">
            {showPast ? '▾' : '▸'} Past posts ({board.past.length})
          </button>
          {showPast ? (
            <ul className="mt-2 space-y-1.5">
              {board.past.map((post) => (
                <li key={post.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-white/[0.03] px-3 py-2 text-[11px]">
                  <span className={`rounded-full px-2 py-0.5 font-bold ${STATUS_STYLE[post.status] || STATUS_STYLE.removed}`}>{STATUS_NAME[post.status] || post.status}</span>
                  <KindChip post={post} />
                  <span className="min-w-0 flex-1 truncate text-[#f0ece4]">{shortText(post)}</span>
                  <span className="text-[#7a6f94]">{sender(post)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
