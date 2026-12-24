/**
 * The forms behind cards 2 and 3 of the contribution slot. A club event or a
 * message goes to the Attend75 team through the feedback inbox (POST
 * /feedback), tagged so the team can tell them apart. Nothing is shown to
 * other students. An anonymous message is sent without a name.
 */
import { useState } from 'react'
import useAppStore from '../../hooks/useAppStore'
import { submitFeedback } from '../../services/attendanceApi'
import StickerSheet, { SheetButton, SheetEmoji, SheetTitle } from '../common/StickerSheet'
import { INK } from '../common/stickerTokens'
import { POST_LIMITS, buildEventPost, buildMessagePost, cleanLine, senderOf } from './contributionSlotData'

const LIMITS = POST_LIMITS
const EMPTY_EVENT = { club: '', title: '', when: '', where: '', details: '' }
const EMPTY_MESSAGE = { text: '', anonymous: false }

const INPUT_CLASS = 'mt-1 w-full rounded-xl border-2 bg-white px-3 py-2.5 text-[16px] text-[#16131F] placeholder:text-[#16131F]/40 outline-none focus:shadow-[3px_3px_0_#16131F]'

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

function EventForm({ value, onChange, onSubmit, onCancel, sending, error, name }) {
  const set = (key) => (event) => onChange({ ...value, [key]: event.target.value })
  return (
    <>
      <SheetEmoji>📣</SheetEmoji>
      <SheetTitle id="slot-post-title">Add your club event</SheetTitle>
      <p className="mt-1 text-[13px] leading-relaxed opacity-75">It goes to the Attend75 team, sent as {name}.</p>
      <form onSubmit={onSubmit} className="mt-4 space-y-3" noValidate>
        <Field label="Club">
          <input type="text" value={value.club} onChange={set('club')} maxLength={LIMITS.club} placeholder="e.g. E-Cell" autoComplete="off" enterKeyHint="next" className={INPUT_CLASS} style={{ borderColor: INK }} />
        </Field>
        <Field label="Event">
          <input type="text" value={value.title} onChange={set('title')} maxLength={LIMITS.title} placeholder="e.g. Pitch Night" autoComplete="off" enterKeyHint="next" className={INPUT_CLASS} style={{ borderColor: INK }} />
        </Field>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="When">
            <input type="text" value={value.when} onChange={set('when')} maxLength={LIMITS.when} placeholder="Fri 26 Dec, 5 PM" autoComplete="off" enterKeyHint="next" className={INPUT_CLASS} style={{ borderColor: INK }} />
          </Field>
          <Field label="Where" hint="optional">
            <input type="text" value={value.where} onChange={set('where')} maxLength={LIMITS.where} placeholder="Seminar Hall" autoComplete="off" enterKeyHint="next" className={INPUT_CLASS} style={{ borderColor: INK }} />
          </Field>
        </div>
        <Field label="Details" hint="optional">
          <textarea value={value.details} onChange={set('details')} maxLength={LIMITS.details} rows={2} placeholder="Who it's for, how to join, a link" className={`${INPUT_CLASS} resize-none`} style={{ borderColor: INK }} />
        </Field>
        <ErrorNote>{error}</ErrorNote>
        <SheetButton type="submit" variant="ink" disabled={sending}>{sending ? 'Sending…' : 'Send event'}</SheetButton>
        <SheetButton variant="plain" onClick={onCancel}>Not now</SheetButton>
      </form>
    </>
  )
}

function MessageForm({ value, onChange, onSubmit, onCancel, sending, error, name }) {
  const choose = (anonymous) => onChange({ ...value, anonymous })
  const options = [
    { anonymous: false, label: 'With my name' },
    { anonymous: true, label: 'Anonymous' },
  ]
  return (
    <>
      <SheetEmoji>{value.anonymous ? '🎭' : '💬'}</SheetEmoji>
      <SheetTitle id="slot-post-title">Write a message</SheetTitle>
      <p className="mt-1 text-[13px] leading-relaxed opacity-75">It goes to the Attend75 team. Sign it, or leave your name off.</p>
      <form onSubmit={onSubmit} className="mt-4 space-y-3" noValidate>
        <fieldset className="flex gap-1 rounded-xl border-2 bg-white p-1" style={{ borderColor: INK }}>
          <legend className="sr-only">Send as</legend>
          {options.map((option) => {
            const on = value.anonymous === option.anonymous
            return (
              <label
                key={option.label}
                className="flex-1 cursor-pointer rounded-lg py-2 text-center text-[13px] font-bold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#16131F] has-[:focus-visible]:ring-offset-1"
                style={on ? { background: INK, color: '#FFFFFF' } : { color: INK }}
              >
                <input type="radio" name="slot-send-as" className="sr-only" checked={on} onChange={() => choose(option.anonymous)} />
                {option.label}
              </label>
            )
          })}
        </fieldset>
        <Field label="Message" hint={`${value.text.length}/${LIMITS.message}`}>
          <textarea value={value.text} onChange={(event) => onChange({ ...value, text: event.target.value })} maxLength={LIMITS.message} rows={4} placeholder="Say what's on your mind" className={`${INPUT_CLASS} resize-none`} style={{ borderColor: INK }} />
        </Field>
        <p className="text-[12px] font-semibold opacity-70">
          {value.anonymous ? 'Your name is not sent with this message.' : `Sent as ${name}.`}
        </p>
        <ErrorNote>{error}</ErrorNote>
        <SheetButton type="submit" variant="ink" disabled={sending}>{sending ? 'Sending…' : 'Send message'}</SheetButton>
        <SheetButton variant="plain" onClick={onCancel}>Not now</SheetButton>
      </form>
    </>
  )
}

function SentNote({ kind, onDone }) {
  return (
    <>
      <SheetEmoji>{kind === 'event' ? '🎉' : '💌'}</SheetEmoji>
      <SheetTitle id="slot-post-title">Sent. Thank you!</SheetTitle>
      <p className="mt-1 text-[13px] leading-relaxed opacity-75">The Attend75 team will read it.</p>
      <SheetButton variant="ink" className="mt-5" onClick={onDone}>Done</SheetButton>
    </>
  )
}

/** `kind` is "event", "message" or null (closed). */
export default function SlotPostSheet({ kind, onClose }) {
  const { state: { user, session } } = useAppStore()
  const [event, setEvent] = useState(EMPTY_EVENT)
  const [message, setMessage] = useState(EMPTY_MESSAGE)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(null)
  const [error, setError] = useState('')

  const open = kind === 'event' || kind === 'message'
  const isDemo = user?.authProvider === 'demo'
  const { name, roll } = senderOf(user)

  const close = () => {
    if (sending) return
    setError('')
    setSent(null)
    onClose?.()
  }

  const send = async (text, userName) => {
    setSending(true)
    setError('')
    try {
      await submitFeedback(text, userName, isDemo ? null : session?.token || null)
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
    if (!cleanLine(event.club, LIMITS.club) || !cleanLine(event.title, LIMITS.title) || !cleanLine(event.when, LIMITS.when)) {
      setError('Add the club, the event and when it is.')
      return
    }
    send(buildEventPost(event, isDemo ? '' : roll), name)
  }

  const submitMessage = (formEvent) => {
    formEvent.preventDefault()
    if (sending) return
    if (!message.text.trim()) {
      setError('Write something first.')
      return
    }
    send(buildMessagePost(message), message.anonymous ? null : name)
  }

  const tone = sent ? 'mint' : kind === 'message' ? 'lilac' : 'butter'
  return (
    <StickerSheet open={open} onClose={close} tone={tone} labelledBy="slot-post-title" zIndex={130}>
      {sent ? <SentNote kind={sent} onDone={close} /> : null}
      {!sent && kind === 'event' ? (
        <EventForm value={event} onChange={(next) => { setEvent(next); setError('') }} onSubmit={submitEvent} onCancel={close} sending={sending} error={error} name={name} />
      ) : null}
      {!sent && kind === 'message' ? (
        <MessageForm value={message} onChange={(next) => { setMessage(next); setError('') }} onSubmit={submitMessage} onCancel={close} sending={sending} error={error} name={name} />
      ) : null}
    </StickerSheet>
  )
}
