import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, Copy, Lock, Search, UserPlus, Users, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { INK, SectionTitle } from '../components/profile/ProfileStickers'
import useAppStore from '../hooks/useAppStore'
import {
  discoverClassmates,
  getCircle,
  getCircleStatus,
  removeFriend,
  requestCircleAccess,
  respondToRequest,
  sendFriendRequest,
  setCircleSharing,
} from '../services/circleApi'

const UPI_ID = '7780615656@ybl'
const TABS = [
  { id: 'circle', label: 'My circle' },
  { id: 'discover', label: 'Discover' },
]

function attendanceTone(percent) {
  if (percent == null) return { bg: '#3A3550', fg: '#CFC5E8' }
  if (percent >= 75) return { bg: '#4EF0A0', fg: INK }
  if (percent >= 65) return { bg: '#FFB23E', fg: INK }
  return { bg: '#FF7A7A', fg: INK }
}

function Spinner() {
  return (
    <div className="flex min-h-[40dvh] items-center justify-center">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#FF916C] border-t-transparent" />
    </div>
  )
}

function Avatar({ name }) {
  const letter = (String(name || '?').match(/[A-Za-z]/) || ['?'])[0].toUpperCase()
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 font-['Space_Grotesk'] text-[16px] font-bold"
      style={{ background: '#C9B8FF', borderColor: INK, color: INK }}>
      {letter}
    </span>
  )
}

function SharingSwitch({ enabled, busy, onToggle }) {
  return (
    <button type="button" onClick={onToggle} disabled={busy}
      className="a75-sticker flex w-full items-center gap-3 rounded-xl bg-[#C9B8FF] px-3.5 py-3 text-left disabled:opacity-60"
      style={{ color: INK }} aria-pressed={enabled}>
      <span className="min-w-0 flex-1">
        <span className="block font-['Space_Grotesk'] text-[14px] font-bold">Share my attendance</span>
        <span className="block text-[11px] opacity-70">
          {enabled ? 'Classmates can find you and send requests. Only friends you accept see your %.'
            : 'Off: nobody can find you or see your attendance.'}
        </span>
      </span>
      <span className="rounded-md px-2 py-1 font-mono text-[10px] font-bold" style={{ background: INK, color: enabled ? '#4EF0A0' : '#CFC5E8' }}>
        {enabled ? 'ON' : 'OFF'}
      </span>
    </button>
  )
}

/** Shown before the student has paid: the pitch, the QR, and the "I've paid" form. */
function Paywall({ status, token, onChanged }) {
  const [name, setName] = useState('')
  const [utr, setUtr] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const pending = status.access === 'pending'
  const rejected = status.access === 'rejected'

  const copyUpi = () => {
    navigator.clipboard?.writeText(UPI_ID).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await requestCircleAccess({ token, payerName: name, utrReference: utr })
      onChanged()
    } catch (err) {
      setError(err.message || 'Could not send. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (pending) {
    return (
      <div className="a75-sticker rounded-2xl bg-[#FFE27A] p-5 text-center" style={{ color: INK }}>
        <p className="text-[34px]">⏳</p>
        <h2 className="mt-1 font-['Space_Grotesk'] text-[20px] font-bold">Waiting for approval</h2>
        <p className="mt-1 text-[13px] opacity-75">
          We check the payment in PhonePe and unlock your circle by hand. This usually takes a little while. Check back soon.
        </p>
        <button type="button" onClick={onChanged}
          className="a75-sticker mt-4 w-full rounded-lg py-2.5 text-[13px] font-bold text-white" style={{ background: INK }}>
          Check again
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="a75-sticker rounded-2xl bg-[#C9B8FF] p-4" style={{ color: INK }}>
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4" strokeWidth={2.4} />
          <span className="font-mono text-[10px] font-bold tracking-[0.14em]">PREMIUM</span>
        </div>
        <h2 className="mt-1 font-['Space_Grotesk'] text-[22px] font-bold leading-tight">Attendance Circle</h2>
        <ul className="mt-2 space-y-1.5 text-[13px]">
          <li>• Find classmates from your own class</li>
          <li>• Build a friend circle and see each other&apos;s attendance</li>
          <li>• Friends only see you if you say yes</li>
        </ul>
        <p className="mt-3 font-['Space_Grotesk'] text-[26px] font-bold">₹{status.priceInr}</p>
      </div>

      {rejected && (
        <p className="rounded-lg bg-[#FF7A7A]/15 px-3 py-2 text-[12px] text-[#FF9C9C]">
          We could not find your payment. Check the name and try again.
        </p>
      )}

      <div className="a75-sticker rounded-2xl bg-white p-4" style={{ color: INK }}>
        <p className="font-mono text-[10px] font-bold tracking-[0.14em]">STEP 1 · PAY</p>
        <div className="mt-2 flex items-center gap-4">
          <div className="shrink-0 overflow-hidden rounded-xl bg-white" style={{ width: 120, height: 120, padding: 4, border: `2px solid ${INK}` }}>
            <img src="/phonepe-qr.jpeg" alt="Scan to pay via UPI" className="h-full w-full object-cover" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] opacity-70">Scan the QR with any UPI app, or pay to</p>
            <p className="mt-0.5 break-all font-mono text-[13px] font-bold">{UPI_ID}</p>
            <button type="button" onClick={copyUpi}
              className="a75-sticker mt-2 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-bold text-white" style={{ background: INK }}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy UPI ID'}
            </button>
          </div>
        </div>

        <form onSubmit={submit} className="mt-4 space-y-2.5">
          <p className="font-mono text-[10px] font-bold tracking-[0.14em]">STEP 2 · TELL US</p>
          <label className="block">
            <span className="text-[12px] font-semibold">Name shown in your PhonePe payment</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80}
              placeholder="e.g. Asha Rao" autoComplete="name"
              className="mt-1 w-full rounded-lg border-2 bg-white px-3 py-2 text-[14px] outline-none" style={{ borderColor: INK }} />
          </label>
          <label className="block">
            <span className="text-[12px] font-semibold">UTR / transaction ID <span className="opacity-60">(optional, speeds things up)</span></span>
            <input value={utr} onChange={(e) => setUtr(e.target.value)} maxLength={100}
              className="mt-1 w-full rounded-lg border-2 bg-white px-3 py-2 text-[14px] outline-none" style={{ borderColor: INK }} />
          </label>
          {error && <p className="text-[12px] font-semibold text-[#C0392B]">{error}</p>}
          <button type="submit" disabled={busy || name.trim().length < 2}
            className="a75-sticker w-full rounded-lg bg-[#4EF0A0] py-2.5 text-[14px] font-bold disabled:opacity-50" style={{ color: INK }}>
            {busy ? 'Sending…' : 'Yeah, I have made the payment'}
          </button>
        </form>
      </div>
    </div>
  )
}

function FriendRow({ friend, onRemove }) {
  const tone = attendanceTone(friend.attendancePercent)
  return (
    <div className="a75-sticker flex items-center gap-3 rounded-xl bg-[#F7F4FF] px-3 py-2.5" style={{ color: INK }}>
      <Avatar name={friend.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-['Space_Grotesk'] text-[14px] font-bold">{friend.name}</p>
        <p className="text-[11px] opacity-60">{friend.sharing ? 'Overall attendance' : 'Stopped sharing'}</p>
      </div>
      <span className="rounded-lg border-2 px-2 py-1 font-['Space_Grotesk'] text-[15px] font-bold"
        style={{ background: tone.bg, color: tone.fg, borderColor: INK }}>
        {friend.attendancePercent == null ? '—' : `${friend.attendancePercent.toFixed(1)}%`}
      </span>
      <button type="button" onClick={() => onRemove(friend)} aria-label={`Remove ${friend.name}`}
        className="flex h-7 w-7 items-center justify-center rounded-full bg-black/10">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

function RequestRow({ person, onAccept, onDecline }) {
  return (
    <div className="a75-sticker flex items-center gap-3 rounded-xl bg-[#FFE27A] px-3 py-2.5" style={{ color: INK }}>
      <Avatar name={person.name} />
      <p className="min-w-0 flex-1 truncate font-['Space_Grotesk'] text-[14px] font-bold">{person.name}</p>
      <button type="button" onClick={() => onAccept(person)} aria-label={`Accept ${person.name}`}
        className="a75-sticker flex h-8 w-8 items-center justify-center rounded-full bg-[#4EF0A0]"><Check className="h-4 w-4" /></button>
      <button type="button" onClick={() => onDecline(person)} aria-label={`Decline ${person.name}`}
        className="a75-sticker flex h-8 w-8 items-center justify-center rounded-full bg-white"><X className="h-4 w-4" /></button>
    </div>
  )
}

function CircleTab({ token, data, reload, setError }) {
  const act = async (fn, args) => {
    try {
      await fn({ token, ...args })
      await reload()
    } catch (err) {
      setError(err.message)
    }
  }
  return (
    <div className="space-y-3">
      {data.incoming.length > 0 && (
        <>
          <SectionTitle>REQUESTS</SectionTitle>
          {data.incoming.map((p) => (
            <RequestRow key={p.rollNumber} person={p}
              onAccept={() => act(respondToRequest, { rollNumber: p.rollNumber, accept: true })}
              onDecline={() => act(respondToRequest, { rollNumber: p.rollNumber, accept: false })} />
          ))}
        </>
      )}
      <SectionTitle>FRIENDS · {data.friends.length}</SectionTitle>
      {data.friends.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed border-white/20 p-5 text-center">
          <Users className="mx-auto h-6 w-6 text-[#CFC5E8]" />
          <p className="mt-2 text-[13px] text-[#CFC5E8]">Your circle is empty. Open Discover to add classmates.</p>
        </div>
      ) : (
        data.friends.map((f) => (
          <FriendRow key={f.rollNumber} friend={f} onRemove={() => act(removeFriend, { rollNumber: f.rollNumber })} />
        ))
      )}
      {data.outgoing.length > 0 && (
        <p className="px-1 text-[11px] text-[#CFC5E8]">
          Waiting on: {data.outgoing.map((p) => p.name).join(', ')}
        </p>
      )}
    </div>
  )
}

function DiscoverTab({ token, sharing, setError, reloadCircle }) {
  const [query, setQuery] = useState('')
  const [people, setPeople] = useState(null)
  const timer = useRef(null)

  const load = useCallback(async (q) => {
    try {
      setPeople(await discoverClassmates({ token, q }))
    } catch (err) {
      setError(err.message)
      setPeople([])
    }
  }, [token, setError])

  useEffect(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => load(query), query ? 300 : 0)
    return () => clearTimeout(timer.current)
  }, [query, load])

  const add = async (person) => {
    try {
      await sendFriendRequest({ token, rollNumber: person.rollNumber })
      await load(query)
      reloadCircle()
    } catch (err) {
      setError(err.message)
    }
  }

  const label = { friends: 'Friends', requested: 'Requested', incoming: 'Asked you' }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-xl border-2 border-white/15 bg-white/[0.06] px-3 py-2">
        <Search className="h-4 w-4 text-[#CFC5E8]" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search classmates by name"
          className="min-w-0 flex-1 bg-transparent text-[14px] text-[#F7F4FF] outline-none placeholder:text-[#CFC5E8]/60" />
      </div>
      {!sharing && (
        <p className="rounded-lg bg-[#FFB23E]/15 px-3 py-2 text-[12px] text-[#FFB23E]">
          Turn on &quot;Share my attendance&quot; so classmates can find you too.
        </p>
      )}
      <SectionTitle>CLASSMATES WHO SHARE</SectionTitle>
      {people === null ? <Spinner /> : people.length === 0 ? (
        <p className="px-1 text-[13px] text-[#CFC5E8]">
          {query ? 'No classmates match that search.' : 'No classmates have turned on sharing yet. Ask them to open Attendance Circle and switch it on.'}
        </p>
      ) : people.map((p) => (
        <div key={p.rollNumber} className="a75-sticker flex items-center gap-3 rounded-xl bg-[#F7F4FF] px-3 py-2.5" style={{ color: INK }}>
          <Avatar name={p.name} />
          <p className="min-w-0 flex-1 truncate font-['Space_Grotesk'] text-[14px] font-bold">{p.name}</p>
          {p.relation === 'none' || p.relation === 'incoming' ? (
            <button type="button" onClick={() => add(p)}
              className="a75-sticker flex items-center gap-1 rounded-lg bg-[#4EF0A0] px-2.5 py-1.5 text-[12px] font-bold">
              <UserPlus className="h-3.5 w-3.5" />{p.relation === 'incoming' ? 'Accept' : 'Add'}
            </button>
          ) : (
            <span className="rounded-md bg-black/10 px-2 py-1 font-mono text-[10px] font-bold">{label[p.relation]}</span>
          )}
        </div>
      ))}
    </div>
  )
}

export default function Circle() {
  const { state: { session } } = useAppStore()
  const token = session.token
  const navigate = useNavigate()
  const [status, setStatus] = useState(null)
  const [circle, setCircle] = useState(null)
  const [tab, setTab] = useState('circle')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await getCircleStatus({ token }))
    } catch (err) {
      setError(err.message)
    }
  }, [token])

  const loadCircle = useCallback(async () => {
    try {
      setCircle(await getCircle({ token }))
    } catch (err) {
      setError(err.message)
    }
  }, [token])

  useEffect(() => {
    if (token) loadStatus()
  }, [token, loadStatus])

  useEffect(() => {
    if (status?.access === 'approved') loadCircle()
  }, [status?.access, loadCircle])

  const toggleSharing = async () => {
    setBusy(true)
    try {
      setStatus(await setCircleSharing({ token, enabled: !status.shareAttendance }))
      if (status.access === 'approved') loadCircle()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-3 pb-24">
      <header className="flex items-center gap-3 px-1 pb-1">
        <button type="button" onClick={() => navigate(-1)} aria-label="Back"
          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10">
          <ChevronLeft className="h-4 w-4 text-[#F7F4FF]" />
        </button>
        <h1 className="font-['Space_Grotesk'] text-[26px] font-bold leading-none tracking-[-0.02em] text-[#F7F4FF]">Attendance Circle</h1>
      </header>

      {error && (
        <button type="button" onClick={() => setError('')}
          className="w-full rounded-lg bg-[#FF7A7A]/15 px-3 py-2 text-left text-[12px] text-[#FF9C9C]">
          {error} <span className="opacity-60">(tap to dismiss)</span>
        </button>
      )}

      {!status ? <Spinner /> : status.access !== 'approved' ? (
        <>
          <Paywall status={status} token={token} onChanged={loadStatus} />
          <SharingSwitch enabled={status.shareAttendance} busy={busy} onToggle={toggleSharing} />
        </>
      ) : (
        <>
          <SharingSwitch enabled={status.shareAttendance} busy={busy} onToggle={toggleSharing} />
          <div className="flex gap-2">
            {TABS.map((t) => (
              <button key={t.id} type="button" onClick={() => setTab(t.id)}
                className={`a75-sticker rounded-full px-4 py-1.5 text-[13px] font-bold ${tab === t.id ? 'bg-[#FFE27A]' : 'bg-white/10 text-[#F7F4FF]'}`}
                style={tab === t.id ? { color: INK } : undefined}>
                {t.label}
                {t.id === 'circle' && circle?.incoming.length > 0 && (
                  <span className="ml-1.5 rounded-full bg-[#FF4FA3] px-1.5 text-[10px] text-white">{circle.incoming.length}</span>
                )}
              </button>
            ))}
          </div>
          {tab === 'circle' ? (
            circle ? <CircleTab token={token} data={circle} reload={loadCircle} setError={setError} /> : <Spinner />
          ) : (
            <DiscoverTab token={token} sharing={status.shareAttendance} setError={setError} reloadCircle={loadCircle} />
          )}
        </>
      )}
    </section>
  )
}
