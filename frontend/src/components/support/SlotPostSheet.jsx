/**
 * The sheet behind cards 2 and 3 of the contribution slot.
 * - form: send a club event or a message. It waits for the Attend75 team,
 *   and shows on every student's dashboard once approved.
 * - detail: the approved post in full, with a button to send your own.
 * Guests (demo mode) are asked to log in instead.
 */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import useAppStore from '../../hooks/useAppStore'
import { sendDashboardPost } from '../../services/dashboardPostsApi'
import StickerSheet, { SheetButton, SheetEmoji, SheetTitle } from '../common/StickerSheet'
import { INK } from '../common/stickerTokens'
import {
  POST_LIMITS,
  cleanLine,
  eventEndValue,
  eventProblem,
  eventShowUntil,
  formatEventDate,
  formatMoment,
  formatTimeSlot,
  lastEventDay,
  localDateValue,
  localMomentValue,
  senderOf,
} from './contributionSlotData'

const LIMITS = POST_LIMITS
const EMPTY_EVENT = { club: '', title: '', date: '', startTime: '', endTime: '', where: '', details: '', untilMode: 'end', until: '' }
const EMPTY_MESSAGE = { text: '', anonymous: false }
const INPUT_CLASS = 'mt-1 w-full min-w-0 rounded-xl border-2 bg-white px-3 py-2.5 text-[16px] text-[#16131F] placeholder:text-[#16131F]/40 outline-none focus:shadow-[3px_3px_0_#16131F]'

function Field({ label, hint, children }) {
  return (
    <label className="block min-w-0">
      <span className="flex items-baseline justify-between gap-2 font-mono text-[11px] font-bold uppercase tracking-wider opacity-70">
        <span>{label}</span>
        {hint ? <span className="normal-case tracking-normal">{hint}</span> : null}
      </span>
      {children}
    </label>
  )
}

function ErrorNote({ children }) {
  if (!children) return null
  return <p role="alert" className="rounded-lg border-2 bg-[#FF8A8A] px-3 py-2 text-xs font-bold" style={{ borderColor: INK }}>{children}</p>
}

/** Two-way switch drawn like the other sticker controls. */
function Choice({ name, legend, options, value, onChange }) {
  return (
    <fieldset className="flex gap-1 rounded-xl border-2 bg-white p-1" style={{ borderColor: INK }}>
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => {
        const on = value === option.value
        return (
          <label
            key={option.label}
            className="flex-1 cursor-pointer rounded-lg py-2 text-center text-[13px] font-bold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#16131F] has-[:focus-visible]:ring-offset-1"
            style={on ? { background: INK, color: '#FFFFFF' } : { color: INK }}
          >
            <input type="radio" name={name} className="sr-only" checked={on} onChange={() => onChange(option.value)} />
            {option.label}
          </label>
        )
      })}
    </fieldset>
  )
}

function EventForm({ value, onChange, onSubmit, onCancel, sending, error, name }) {
  const set = (key) => (event) => onChange({ ...value, [key]: event.target.value })
  const now = new Date()
  const until = eventShowUntil(value)
  const untilMs = until ? new Date(until).getTime() : NaN
  const preview = !Number.isNaN(untilMs) && untilMs > now.getTime()
    ? `Shows until ${formatMoment(new Date(untilMs).toISOString())} once approved.`
    : 'Pick the date and time first.'
  const chooseUntil = (mode) => onChange({
    ...value,
    untilMode: mode,
    until: mode === 'pick' && !value.until ? eventEndValue(value.date, value.endTime) : value.until,
  })
  return (
    <>
      <SheetEmoji>📣</SheetEmoji>
      <SheetTitle id="slot-post-title">Add your club event</SheetTitle>
      <p className="mt-1 text-[13px] leading-relaxed opacity-75">The Attend75 team checks it first. Once approved, it shows on every student&apos;s dashboard.</p>
      <form onSubmit={onSubmit} className="mt-4 space-y-3" noValidate>
        <Field label="Club">
          <input type="text" value={value.club} onChange={set('club')} maxLength={LIMITS.club} placeholder="Your Club" autoComplete="off" enterKeyHint="next" className={INPUT_CLASS} style={{ borderColor: INK }} />
        </Field>
        <Field label="Event">
          <input type="text" value={value.title} onChange={set('title')} maxLength={LIMITS.title} placeholder="e.g. Pitch Night" autoComplete="off" enterKeyHint="next" className={INPUT_CLASS} style={{ borderColor: INK }} />
        </Field>
        <Field label="Date">
          <input type="date" value={value.date} onChange={set('date')} min={localDateValue(now)} max={lastEventDay(now.getTime())} className={INPUT_CLASS} style={{ borderColor: INK }} />
        </Field>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="From">
            <input type="time" value={value.startTime} onChange={set('startTime')} className={INPUT_CLASS} style={{ borderColor: INK }} />
          </Field>
          <Field label="To" hint="optional">
            <input type="time" value={value.endTime} onChange={set('endTime')} className={INPUT_CLASS} style={{ borderColor: INK }} />
          </Field>
        </div>
        <Field label="Where" hint="optional">
          <input type="text" value={value.where} onChange={set('where')} maxLength={LIMITS.where} placeholder="e.g. Seminar Hall" autoComplete="off" enterKeyHint="next" className={INPUT_CLASS} style={{ borderColor: INK }} />
        </Field>
        <Field label="Details" hint="optional">
          <textarea value={value.details} onChange={set('details')} maxLength={LIMITS.details} rows={2} placeholder="Who it's for, how to join, a link" className={`${INPUT_CLASS} resize-none`} style={{ borderColor: INK }} />
        </Field>
        <div className="space-y-2">
          <span className="block font-mono text-[11px] font-bold uppercase tracking-wider opacity-70">Show it until</span>
          <Choice
            name="slot-show-until"
            legend="Show it until"
            value={value.untilMode}
            onChange={chooseUntil}
            options={[{ value: 'end', label: 'The event ends' }, { value: 'pick', label: 'Pick a time' }]}
          />
          {value.untilMode === 'pick' ? (
            <input
              type="datetime-local"
              aria-label="Show it until"
              value={value.until}
              onChange={set('until')}
              min={localMomentValue(now)}
              max={`${lastEventDay(now.getTime())}T23:59`}
              className={INPUT_CLASS}
              style={{ borderColor: INK }}
            />
          ) : null}
          <p className="text-[12px] font-semibold opacity-70">{preview}</p>
        </div>
        <p className="text-[12px] font-semibold opacity-70">Sent as {name}, so the team can reach you.</p>
        <ErrorNote>{error}</ErrorNote>
        <SheetButton type="submit" variant="ink" disabled={sending}>{sending ? 'Sending…' : 'Send for approval'}</SheetButton>
        <SheetButton variant="plain" onClick={onCancel}>Not now</SheetButton>
      </form>
    </>
  )
}

function MessageForm({ value, onChange, onSubmit, onCancel, sending, error, name }) {
  return (
    <>
      <SheetEmoji>{value.anonymous ? '🎭' : '💬'}</SheetEmoji>
      <SheetTitle id="slot-post-title">Write a message</SheetTitle>
      <p className="mt-1 text-[13px] leading-relaxed opacity-75">The Attend75 team checks it first. Once approved, it shows on every student&apos;s dashboard.</p>
      <form onSubmit={onSubmit} className="mt-4 space-y-3" noValidate>
        <Choice
          name="slot-send-as"
          legend="Send as"
          value={value.anonymous}
          onChange={(anonymous) => onChange({ ...value, anonymous })}
          options={[{ value: false, label: 'With my name' }, { value: true, label: 'Anonymous' }]}
        />
        <Field label="Message" hint={`${value.text.length}/${LIMITS.message}`}>
          <textarea value={value.text} onChange={(event) => onChange({ ...value, text: event.target.value })} maxLength={LIMITS.message} rows={4} placeholder="Say what's on your mind" className={`${INPUT_CLASS} resize-none`} style={{ borderColor: INK }} />
        </Field>
        <p className="text-[12px] font-semibold opacity-70">
          {value.anonymous ? "Your name won't be shown or saved with this message." : `Shown as ${name}.`}
        </p>
        <ErrorNote>{error}</ErrorNote>
        <SheetButton type="submit" variant="ink" disabled={sending}>{sending ? 'Sending…' : 'Send for approval'}</SheetButton>
        <SheetButton variant="plain" onClick={onCancel}>Not now</SheetButton>
      </form>
    </>
  )
}

function DetailRow({ label, children }) {
  return (
    <div className="flex gap-3">
      <dt className="w-14 shrink-0 font-mono text-[11px] font-bold uppercase leading-6 tracking-wider opacity-70">{label}</dt>
      <dd className="min-w-0 text-[15px] font-semibold leading-6">{children}</dd>
    </div>
  )
}

function EventDetail({ post, onWrite, onClose }) {
  return (
    <>
      <SheetEmoji>📣</SheetEmoji>
      <p className="font-mono text-[11px] font-bold uppercase tracking-wider opacity-70">{post.club}</p>
      <SheetTitle id="slot-post-title" className="mt-0.5">{post.title}</SheetTitle>
      <dl className="mt-4 space-y-1.5">
        <DetailRow label="Date">{formatEventDate(post.date)}</DetailRow>
        <DetailRow label="Time">{formatTimeSlot(post.startTime, post.endTime)}</DetailRow>
        {post.place ? <DetailRow label="Where">{post.place}</DetailRow> : null}
      </dl>
      {post.details ? (
        <p className="mt-3 whitespace-pre-line break-words rounded-xl border-2 bg-white px-3 py-2.5 text-[14px] leading-relaxed" style={{ borderColor: INK }}>{post.details}</p>
      ) : null}
      <SheetButton variant="ink" className="mt-5" onClick={() => onWrite('event')}>+ Add your club event</SheetButton>
      <SheetButton variant="plain" className="mt-1" onClick={onClose}>Close</SheetButton>
    </>
  )
}

function MessageDetail({ post, onWrite, onClose }) {
  const name = post.anonymous ? null : post.name
  return (
    <>
      <SheetEmoji>{name ? '💬' : '🎭'}</SheetEmoji>
      <SheetTitle id="slot-post-title">{name ? `A note from ${name}` : 'Anonymous note'}</SheetTitle>
      <blockquote className="mt-3 whitespace-pre-line break-words rounded-xl border-2 bg-white px-4 py-3 text-[16px] font-semibold leading-relaxed" style={{ borderColor: INK }}>
        “{post.text}”
      </blockquote>
      <SheetButton variant="ink" className="mt-5" onClick={() => onWrite('message')}>Write a message</SheetButton>
      <SheetButton variant="plain" className="mt-1" onClick={onClose}>Close</SheetButton>
    </>
  )
}

function GuestNote({ kind, onClose }) {
  const navigate = useNavigate()
  return (
    <>
      <SheetEmoji>🔒</SheetEmoji>
      <SheetTitle id="slot-post-title">Log in to {kind === 'event' ? 'add your club event' : 'write a message'}</SheetTitle>
      <p className="mt-1 text-[13px] leading-relaxed opacity-75">Guest mode shows sample data. Log in with your college account to post on the dashboard.</p>
      <SheetButton variant="ink" className="mt-5" onClick={() => navigate('/login')}>Log in</SheetButton>
      <SheetButton variant="plain" className="mt-1" onClick={onClose}>Not now</SheetButton>
    </>
  )
}

function SentNote({ kind, onDone }) {
  return (
    <>
      <SheetEmoji>{kind === 'event' ? '🎉' : '💌'}</SheetEmoji>
      <SheetTitle id="slot-post-title">Sent for approval</SheetTitle>
      <p className="mt-1 text-[13px] leading-relaxed opacity-75">The Attend75 team will check it. Once approved, it shows on everyone&apos;s dashboard.</p>
      <SheetButton variant="ink" className="mt-5" onClick={onDone}>Done</SheetButton>
    </>
  )
}

/**
 * `kind` is "event", "message" or null (closed). `mode` is "form" or
 * "detail"; `post` is the approved post shown in "detail".
 */
export default function SlotPostSheet({ kind, mode = 'form', post = null, onClose, onWrite }) {
  const { state: { user, session } } = useAppStore()
  const [event, setEvent] = useState(EMPTY_EVENT)
  const [message, setMessage] = useState(EMPTY_MESSAGE)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(null)
  const [error, setError] = useState('')

  const open = kind === 'event' || kind === 'message'
  const isDemo = user?.authProvider === 'demo'
  const { name } = senderOf(user)

  const close = () => {
    if (sending) return
    setError('')
    setSent(null)
    onClose?.()
  }

  const send = async (fields) => {
    setSending(true)
    setError('')
    try {
      await sendDashboardPost(session?.token, kind, fields)
      setSent(kind)
      if (kind === 'event') setEvent(EMPTY_EVENT)
      else setMessage(EMPTY_MESSAGE)
    } catch (err) {
      setError(err?.message || 'Could not send. Check your connection and try again.')
    } finally {
      setSending(false)
    }
  }

  const submitEvent = (formEvent) => {
    formEvent.preventDefault()
    if (sending) return
    const problem = eventProblem(event)
    if (problem) {
      setError(problem)
      return
    }
    send({
      club: cleanLine(event.club, LIMITS.club),
      title: cleanLine(event.title, LIMITS.title),
      date: event.date,
      startTime: event.startTime,
      endTime: event.endTime || null,
      place: cleanLine(event.where, LIMITS.where) || null,
      details: cleanLine(event.details, LIMITS.details) || null,
      showUntil: new Date(eventShowUntil(event)).toISOString(),
    })
  }

  const submitMessage = (formEvent) => {
    formEvent.preventDefault()
    if (sending) return
    if (!message.text.trim()) {
      setError('Write something first.')
      return
    }
    send({ text: message.text.trim().slice(0, LIMITS.message), anonymous: message.anonymous })
  }

  const showDetail = mode === 'detail' && post
  let body = null
  if (sent) body = <SentNote kind={sent} onDone={close} />
  else if (showDetail && kind === 'event') body = <EventDetail post={post} onWrite={onWrite} onClose={close} />
  else if (showDetail && kind === 'message') body = <MessageDetail post={post} onWrite={onWrite} onClose={close} />
  else if (open && isDemo) body = <GuestNote kind={kind} onClose={close} />
  else if (kind === 'event') {
    body = <EventForm value={event} onChange={(next) => { setEvent(next); setError('') }} onSubmit={submitEvent} onCancel={close} sending={sending} error={error} name={name} />
  } else if (kind === 'message') {
    body = <MessageForm value={message} onChange={(next) => { setMessage(next); setError('') }} onSubmit={submitMessage} onCancel={close} sending={sending} error={error} name={name} />
  }

  const tone = sent ? 'mint' : kind === 'message' ? 'lilac' : 'butter'
  return (
    <StickerSheet open={open} onClose={close} tone={tone} labelledBy="slot-post-title" zIndex={130}>
      {body}
    </StickerSheet>
  )
}
