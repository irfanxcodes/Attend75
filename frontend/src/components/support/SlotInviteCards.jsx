/**
 * Cards 2 and 3 of the dashboard contribution slot: club events and messages.
 * Each shows the approved post when there is one, or an invite to post one.
 * Both cards take the same look, one of three, and the look changes daily.
 */

import { SLOT_LOOKS, eventDateParts, eventWhen, formatTimeSlot } from './contributionSlotData'

const COPY = {
  event: {
    ticket: { label: 'Admit one club event', title: 'Running a club event?', text: 'Free to post. Seen by all.', action: '+ Add club event', ring: 'ADD YOUR EVENT · ADD YOUR EVENT · ' },
    space: { tag: 'FREE', label: 'Calling every club', title: ['Got a club', 'event?'], text: 'Post it here. Free for every club.', action: 'Add your event' },
    sticker: { label: 'Club events', title: 'Running a club event? Pin it here.', text: 'Free for every club', stamp: ['EVENT'] },
  },
  message: {
    ticket: { label: 'Admit one message', title: 'Got something to say?', text: 'Signed or anonymous.', action: '+ Write a message', ring: 'WRITE A NOTE · NAME OPTIONAL · ' },
    space: { tag: 'OPEN MIC', label: 'Open to everyone', title: ['Got something', 'to say?'], text: 'Sign it, or stay anonymous.', action: 'Write a message' },
    sticker: { label: 'Messages', title: 'Got something to say? Name optional.', text: 'Signed or anonymous', stamp: ['ANON', 'OK'] },
  },
}

const LIVE_RING = { event: 'CLUB EVENT · SAVE THE DATE · ', message: 'CAMPUS NOTE · CAMPUS NOTE · ' }
const NOTE_COLOR = { event: '#ff9dc4', message: '#8fd3ff' }

// Same size and type as the donation card's "Copy UPI ID" button.
const ACTION_CLASS = 'inline-block whitespace-nowrap rounded-xl px-3 py-1.5 text-[11px] font-bold'
const TICKET_ACTION = { event: { background: '#2a0f06', color: '#fff3e8' }, message: { background: '#1f1240', color: '#f3eeff' } }

function author(post) {
  return post.anonymous || !post.name ? null : post.name
}

function eventMeta(post) {
  return [eventWhen(post), post.place].filter(Boolean).join(' · ')
}

function Ring({ kind, text }) {
  const ringId = `cs-ring-${kind}`
  return (
    <svg className="cs-ring" viewBox="0 0 150 150">
      <defs><path id={ringId} d="M75,75 m-62,0 a62,62 0 1,1 124,0 a62,62 0 1,1 -124,0" /></defs>
      <text fontSize="11" fontWeight="800" letterSpacing="2" fill="currentColor">
        <textPath href={`#${ringId}`} textLength="380" lengthAdjust="spacing">{text}</textPath>
      </text>
    </svg>
  )
}

// ── Look 1: ticket family ───────────────────────────────────────────────────

function TicketCard({ kind, copy, post }) {
  const isEvent = kind === 'event'
  const date = isEvent && post ? eventDateParts(post.date) : null
  let left
  if (!post) {
    left = (
      <>
        <span className="cs-tix-lab font-black uppercase tracking-[.16em] opacity-70">{copy.label}</span>
        <span className="cs-tix-title mb-1 mt-1 block font-bold leading-[1.2]" style={{ fontFamily: 'Georgia, serif' }}>{copy.title}</span>
        <span className="mb-2.5 block text-[10px] opacity-80">{copy.text}</span>
      </>
    )
  } else if (isEvent) {
    left = (
      <>
        <span className="cs-tix-lab cs-clamp-1 font-black uppercase tracking-[.16em] opacity-70">{post.club}</span>
        <span className="cs-tix-title cs-clamp-2 mb-1 mt-1 font-bold leading-[1.2]" style={{ fontFamily: 'Georgia, serif' }}>{post.title}</span>
        <span className="cs-clamp-1 mb-2.5 text-[10px] font-semibold opacity-80">{[formatTimeSlot(post.startTime, post.endTime), post.place].filter(Boolean).join(' · ')}</span>
      </>
    )
  } else {
    left = (
      <>
        <span className="cs-tix-lab cs-clamp-1 font-black uppercase tracking-[.16em] opacity-70">{author(post) ? `A note from ${author(post)}` : 'Anonymous note'}</span>
        <span className="cs-tix-quote cs-clamp-3 mb-2.5 mt-1" style={{ fontFamily: 'Georgia, serif' }}>“{post.text}”</span>
      </>
    )
  }
  return (
    <>
      <span className="cs-tix-left">
        {left}
        <span className={ACTION_CLASS} style={TICKET_ACTION[kind]}>{post ? (isEvent ? 'Details →' : 'Open →') : copy.action}</span>
      </span>
      <span className="cs-tix-dash" aria-hidden="true"><i /></span>
      <span className="cs-tix-right" aria-hidden="true">
        <Ring kind={kind} text={post ? LIVE_RING[kind] : copy.ring} />
        {date ? (
          <span className="cs-badge cs-badge-date">
            <small>{date.weekday.toUpperCase()}</small>
            <b>{date.day}</b>
            <small>{date.month.toUpperCase()}</small>
          </span>
        ) : (
          <span className="cs-badge">
            {isEvent ? <b className="cs-badge-plus">+</b> : <span className="cs-badge-emoji">{post && author(post) ? '💬' : '🎭'}</span>}
            <small>{isEvent ? 'EVENT' : post ? (author(post) ? 'NOTE' : 'ANON') : 'ANON OK'}</small>
          </span>
        )}
      </span>
    </>
  )
}

// ── Look 2: this space is yours ─────────────────────────────────────────────

function SpaceCard({ kind, copy, post }) {
  if (!post) {
    return (
      <span className="cs-space-in">
        <span className="cs-space-tag" aria-hidden="true">{copy.tag}</span>
        <span className="cs-lab">{copy.label}</span>
        <span className="cs-space-title">{copy.title[0]}<br />{copy.title[1]}</span>
        <span className="cs-space-text cs-sys">{copy.text}</span>
        <span className={`${ACTION_CLASS} cs-space-btn`}>{copy.action} <i aria-hidden="true">→</i></span>
      </span>
    )
  }
  const isEvent = kind === 'event'
  return (
    <span className="cs-space-in">
      <span className="cs-space-tag cs-space-tag-live" aria-hidden="true">{isEvent ? 'LIVE' : 'OPEN MIC'}</span>
      <span className="cs-lab cs-clamp-1">{isEvent ? post.club : author(post) ? `From ${author(post)}` : 'Anonymous'}</span>
      {isEvent ? (
        <>
          <span className="cs-space-title cs-space-title-live cs-clamp-2">{post.title}</span>
          <span className="cs-space-text cs-sys cs-clamp-1">{eventMeta(post)}</span>
        </>
      ) : (
        <span className="cs-space-quote cs-sys cs-clamp-3">“{post.text}”</span>
      )}
      <span className={`${ACTION_CLASS} cs-space-btn`}>{isEvent ? 'Details' : 'Open'} <i aria-hidden="true">→</i></span>
    </span>
  )
}

// ── Look 3: sticker notice board ────────────────────────────────────────────

function StickerCard({ kind, copy, post }) {
  const isEvent = kind === 'event'
  const color = NOTE_COLOR[kind]
  const date = isEvent && post ? eventDateParts(post.date) : null
  let note
  let stamp = copy.stamp
  if (!post) {
    note = (
      <>
        <span className="cs-lab">{copy.label}</span>
        <span className="cs-note-title">{copy.title}</span>
        <span className="cs-note-text">{copy.text}</span>
      </>
    )
  } else if (isEvent) {
    note = (
      <>
        <span className="cs-lab cs-clamp-1">Club event · {post.club}</span>
        <span className="cs-note-title cs-clamp-2">{post.title}</span>
        <span className="cs-note-text cs-clamp-1">{eventMeta(post)}</span>
      </>
    )
    stamp = date ? [String(date.day), date.month.toUpperCase()] : ['LIVE']
  } else {
    note = (
      <>
        <span className="cs-lab cs-clamp-1">{author(post) ? `Message · ${author(post)}` : 'Anonymous'}</span>
        <span className="cs-note-title cs-clamp-3">“{post.text}”</span>
      </>
    )
    stamp = author(post) ? ['NOTE'] : ['ANON']
  }
  return (
    <>
      <span className="cs-board-row">
        <span className="cs-note" style={{ '--note': color, '--r': isEvent ? '-1.5deg' : '1.2deg' }}>{note}</span>
        <span className={`cs-stamp${date ? ' cs-stamp-date' : ''}`} style={{ '--c': color }} aria-hidden="true">
          {stamp.map((line) => <span key={line}>{line}</span>)}
        </span>
      </span>
      <span className={`${ACTION_CLASS} cs-board-btn`}>
        {post ? (isEvent ? 'Details →' : 'Open →') : isEvent ? '+ Add your event' : '+ Write a message'}
      </span>
    </>
  )
}

const LOOK_CLASS = {
  ticket: { event: 'cs-tix cs-tix-coral', message: 'cs-tix cs-tix-lilac' },
  space: { event: 'cs-space cs-space-yellow', message: 'cs-space cs-space-pink' },
  sticker: { event: 'cs-board', message: 'cs-board' },
}

function labelOf(kind, post) {
  if (!post) return kind === 'event' ? 'Add your club event' : 'Write a message, signed or anonymous'
  if (kind === 'event') return `Club event: ${post.title}, ${post.club}, ${eventWhen(post)}. See details`
  return `${author(post) ? `Message from ${author(post)}` : 'Anonymous message'}: ${post.text}`
}

/**
 * One card of the slot. `kind` is "event" or "message"; `look` is one of
 * SLOT_LOOKS; `post` is the approved post, or null for the invite.
 */
export function SlotInviteCard({ kind, look, post = null, onOpen }) {
  const safeLook = LOOK_CLASS[look] ? look : SLOT_LOOKS[0]
  const copy = COPY[kind][safeLook]
  const Card = safeLook === 'ticket' ? TicketCard : safeLook === 'space' ? SpaceCard : StickerCard
  return (
    <button
      type="button"
      className={`cs-card ${LOOK_CLASS[safeLook][kind]}`}
      data-look={safeLook}
      data-live={post ? '' : undefined}
      aria-label={labelOf(kind, post)}
      onClick={() => onOpen?.(kind)}
    >
      <Card kind={kind} copy={copy} post={post} />
    </button>
  )
}
