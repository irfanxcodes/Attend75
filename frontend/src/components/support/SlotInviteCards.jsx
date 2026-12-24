/**
 * Cards 2 and 3 of the dashboard contribution slot: an invite for club events
 * and an invite for messages (signed or anonymous). Both take the same look,
 * one of three, and the look changes every day.
 */

import { SLOT_LOOKS } from './contributionSlotData'

const COPY = {
  event: {
    ticket: { label: 'Admit one club event', title: 'Running a club event?', text: 'Free for every club.', action: '+ Add club event', ring: 'ADD YOUR EVENT · ADD YOUR EVENT · ' },
    space: { tag: 'FREE', label: 'Calling every club', title: ['Got a club', 'event?'], text: 'Tap to send it in. Free for every club.', action: 'Add your event' },
    sticker: { label: 'Club events', title: 'Running a club event? Tell us about it.', text: 'Free for every club', stamp: ['EVENT'] },
  },
  message: {
    ticket: { label: 'Admit one message', title: 'Got something to say?', text: 'Signed or anonymous.', action: '+ Write a message', ring: 'WRITE A NOTE · NAME OPTIONAL · ' },
    space: { tag: 'OPEN MIC', label: 'Open to everyone', title: ['Got something', 'to say?'], text: 'Sign it, or stay anonymous.', action: 'Write a message' },
    sticker: { label: 'Messages', title: 'Got something to say? Name optional.', text: 'Signed or anonymous', stamp: ['ANON', 'OK'] },
  },
}

// Same size and type as the donation card's "Copy UPI ID" button.
const ACTION_CLASS = 'inline-block whitespace-nowrap rounded-xl px-3 py-1.5 text-[11px] font-bold'

function TicketInvite({ kind, copy }) {
  const isEvent = kind === 'event'
  const ringId = `cs-ring-${kind}`
  return (
    <>
      <span className="cs-tix-left">
        <span className="cs-tix-lab font-black uppercase tracking-[.16em] opacity-70">{copy.label}</span>
        <span className="cs-tix-title mb-1 mt-1 block font-bold leading-[1.2]" style={{ fontFamily: 'Georgia, serif' }}>{copy.title}</span>
        <span className="mb-2.5 block text-[10px] opacity-80">{copy.text}</span>
        <span className={ACTION_CLASS} style={isEvent ? { background: '#2a0f06', color: '#fff3e8' } : { background: '#1f1240', color: '#f3eeff' }}>{copy.action}</span>
      </span>
      <span className="cs-tix-dash" aria-hidden="true"><i /></span>
      <span className="cs-tix-right" aria-hidden="true">
        <svg className="cs-ring" viewBox="0 0 150 150">
          <defs><path id={ringId} d="M75,75 m-62,0 a62,62 0 1,1 124,0 a62,62 0 1,1 -124,0" /></defs>
          <text fontSize="11" fontWeight="800" letterSpacing="2" fill="currentColor">
            <textPath href={`#${ringId}`} textLength="380" lengthAdjust="spacing">{copy.ring}</textPath>
          </text>
        </svg>
        <span className="cs-badge">
          {isEvent ? <b className="cs-badge-plus">+</b> : <span className="cs-badge-emoji">🎭</span>}
          <small>{isEvent ? 'EVENT' : 'ANON OK'}</small>
        </span>
      </span>
    </>
  )
}

function SpaceInvite({ copy }) {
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

function StickerInvite({ kind, copy }) {
  const isEvent = kind === 'event'
  const color = isEvent ? '#ff9dc4' : '#8fd3ff'
  return (
    <>
      <span className="cs-board-row">
        <span className="cs-note" style={{ '--note': color, '--r': isEvent ? '-1.5deg' : '1.2deg' }}>
          <span className="cs-lab">{copy.label}</span>
          <span className="cs-note-title">{copy.title}</span>
          <span className="cs-note-text">{copy.text}</span>
        </span>
        <span className="cs-stamp" style={{ '--c': color }} aria-hidden="true">
          {copy.stamp.map((line) => <span key={line}>{line}</span>)}
        </span>
      </span>
      <span className={`${ACTION_CLASS} cs-board-btn`}>{isEvent ? '+ Add your event' : '+ Write a message'}</span>
    </>
  )
}

const LOOK_CLASS = {
  ticket: { event: 'cs-tix cs-tix-coral', message: 'cs-tix cs-tix-lilac' },
  space: { event: 'cs-space cs-space-yellow', message: 'cs-space cs-space-pink' },
  sticker: { event: 'cs-board', message: 'cs-board' },
}

/** One invite card. `kind` is "event" or "message"; `look` is one of SLOT_LOOKS. */
export function SlotInviteCard({ kind, look, onOpen }) {
  const safeLook = LOOK_CLASS[look] ? look : SLOT_LOOKS[0]
  const copy = COPY[kind][safeLook]
  return (
    <button
      type="button"
      className={`cs-card ${LOOK_CLASS[safeLook][kind]}`}
      data-look={safeLook}
      aria-label={kind === 'event' ? 'Add your club event' : 'Write a message, signed or anonymous'}
      onClick={() => onOpen?.(kind)}
    >
      {safeLook === 'ticket' ? <TicketInvite kind={kind} copy={copy} /> : null}
      {safeLook === 'space' ? <SpaceInvite copy={copy} /> : null}
      {safeLook === 'sticker' ? <StickerInvite kind={kind} copy={copy} /> : null}
    </button>
  )
}
