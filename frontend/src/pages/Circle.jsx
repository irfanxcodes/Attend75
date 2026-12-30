import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, Copy, Lock, Search, UserPlus, Users, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { INSTAGRAM_URL } from '../components/common/FollowCreatorBanner'
import { INK, SectionTitle } from '../components/profile/ProfileStickers'
import useAppStore from '../hooks/useAppStore'
import { isStale, timeAgo } from '../utils/timeAgo'
import {
  discoverPeople,
  getCircle,
  getCircleStatus,
  markCircleAccessSeen,
  removeFriend,
  requestCircleAccess,
  respondToRequest,
  sendFriendRequest,
} from '../services/circleApi'

const UPI_ID = '7780615656@ybl'

// Someone from search carries an opaque id; someone from the requests list a
// roll number (as did search results before ids).
const personRef = (person) => (person.id ? { personId: person.id } : { rollNumber: person.rollNumber })

// How a search result is related to you: "section" is your exact section,
// "batch" the same program and year in another section. ("class" came from
// an older server.) Older servers still only sent `classmate`.
const GROUP_LABEL = { section: 'Your section', batch: 'Your batch', class: 'Your class' }
const groupLabel = (person) => GROUP_LABEL[person.group] || (person.group === undefined && person.classmate ? 'Your class' : null)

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

function InstagramHelp({ className = '' }) {
  return (
    <p className={`text-[12px] leading-snug opacity-80 ${className}`}>
      You can contact us through our{' '}
      <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="font-bold underline">Instagram</a>
      {' '}if you need a personal assistant.
    </p>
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

/** Shown before the student has paid: the pitch, the QR, and the "I've paid" form. */
function Paywall({ status, token, onChanged, reason, onClose }) {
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
        <InstagramHelp className="mt-3" />
        <button type="button" onClick={onChanged}
          className="a75-sticker mt-4 w-full rounded-lg py-2.5 text-[13px] font-bold text-white" style={{ background: INK }}>
          Check again
        </button>
        {onClose && (
          <button type="button" onClick={onClose} className="mt-2 w-full py-1.5 text-[12px] font-semibold underline opacity-70">Close</button>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="a75-sticker rounded-2xl bg-[#C9B8FF] p-4" style={{ color: INK }}>
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4" strokeWidth={2.4} />
          <span className="font-mono text-[10px] font-bold tracking-[0.14em]">PREMIUM</span>
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Close" className="ml-auto flex h-6 w-6 items-center justify-center rounded-full bg-black/10">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {reason && <p className="mt-2 rounded-lg bg-white/60 px-2.5 py-1.5 text-[13px] font-semibold">{reason}</p>}
        <h2 className="mt-1 font-['Space_Grotesk'] text-[22px] font-bold leading-tight">Friend Circle</h2>
        <ul className="mt-2 space-y-1.5 text-[13px]">
          <li>• Send friend requests to anyone at your college</li>
          <li>• See your friends&apos; attendance side by side</li>
          <li>• Friends only join when they accept</li>
        </ul>
        <p className="mt-3 font-['Space_Grotesk'] text-[26px] font-bold">₹{status.priceInr}</p>
      </div>

      {rejected && (
        <div className="space-y-1 rounded-lg bg-[#FF7A7A]/15 px-3 py-2 text-[12px] text-[#FF9C9C]">
          <p>We could not find your payment. Check the name and try again.</p>
          <p>
            If you did make the payment, reach out to us on{' '}
            <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="font-bold text-white underline">Instagram</a>
            {' '}and we will sort it out together, even if it was a technical glitch.
          </p>
        </div>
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
        <InstagramHelp className="mt-3" />
      </div>
    </div>
  )
}

function FriendRow({ friend, onRemove }) {
  const tone = attendanceTone(friend.attendancePercent)
  const noNumber = friend.attendancePercent == null
  const stale = noNumber || isStale(friend.updatedAt)
  const freshness = noNumber ? 'No attendance saved yet'
    : friend.updatedAt ? `Updated ${timeAgo(friend.updatedAt)}` : 'Saved a while ago'
  return (
    <div className="a75-sticker flex items-center gap-3 rounded-xl bg-[#F7F4FF] px-3 py-2.5" style={{ color: INK }}>
      <Avatar name={friend.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-['Space_Grotesk'] text-[14px] font-bold">{friend.name}</p>
        <p className={`text-[11px] ${stale ? 'font-semibold text-[#B45309]' : 'opacity-60'}`}>
          {freshness}{stale ? ' · refreshes when they open the app' : ''}
        </p>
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

function CircleTab({ token, data, status, onChanged, setError }) {
  const remove = async (friend) => {
    try {
      await removeFriend({ token, rollNumber: friend.rollNumber })
      await onChanged()
    } catch (err) {
      setError(err.message)
    }
  }

  if (data.locked) {
    const n = data.friendCount
    return (
      <Paywall status={status} token={token} onChanged={onChanged}
        reason={n > 0 ? `${n} friend${n === 1 ? ' is' : 's are'} in your circle. Unlock it to see their attendance.` : 'Unlock it to see your friends\' attendance.'} />
    )
  }
  return (
    <div className="space-y-3">
      <SectionTitle>FRIENDS · {data.friends.length}</SectionTitle>
      {data.friends.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed border-white/20 p-5 text-center">
          <Users className="mx-auto h-6 w-6 text-[#CFC5E8]" />
          <p className="mt-2 text-[13px] text-[#CFC5E8]">Your circle is empty. Search anyone in Discover and send a request.</p>
        </div>
      ) : (
        data.friends.map((f) => <FriendRow key={f.rollNumber} friend={f} onRemove={() => remove(f)} />)
      )}
      {data.outgoing.length > 0 && (
        <p className="px-1 text-[11px] text-[#CFC5E8]">Waiting on: {data.outgoing.map((p) => p.name).join(', ')}</p>
      )}
    </div>
  )
}

const INTRO_KEY = 'attend75.circleIntroSeen'
const introKey = (collegeId) => collegeId === 'cmr' ? `${INTRO_KEY}:cmr` : INTRO_KEY

function Intro({ onDismiss }) {
  const steps = [
    ['1', 'Search', 'Type anyone\'s name'],
    ['2', 'Send a request', 'Premium. They get a notification'],
    ['3', 'Compare', 'You see their attendance once they accept'],
  ]
  return (
    <div className="a75-sticker rounded-2xl bg-[#FFE27A] p-3.5" style={{ color: INK }}>
      <div className="flex items-start justify-between gap-2">
        <p className="font-['Space_Grotesk'] text-[16px] font-bold">New: Friend Circle</p>
        <button type="button" onClick={onDismiss} aria-label="Hide" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-black/10">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <ol className="mt-2 space-y-1.5">
        {steps.map(([n, title, desc]) => (
          <li key={n} className="flex items-center gap-2.5 text-[12px]">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-bold text-white" style={{ background: INK }}>{n}</span>
            <span><b>{title}</b> <span className="opacity-70">· {desc}</span></span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-[11px] opacity-70">Nobody sees your attendance unless you accept their request. Accepting is free.</p>
    </div>
  )
}

function DiscoverTab({ token, collegeId, canSend, setError, onChanged, onAccept, onNeedPay }) {
  const [query, setQuery] = useState('')
  const [people, setPeople] = useState(null)
  const [showIntro, setShowIntro] = useState(() => {
    try { return !window.localStorage.getItem(introKey(collegeId)) } catch { return true }
  })
  const timer = useRef(null)
  const ready = query.trim().length >= 2

  const load = useCallback(async (q) => {
    try {
      setPeople(await discoverPeople({ token, q }))
    } catch (err) {
      setError(err.message)
      setPeople([])
    }
  }, [token, setError])

  useEffect(() => {
    clearTimeout(timer.current)
    if (!ready) return undefined
    timer.current = setTimeout(() => load(query.trim()), 300)
    return () => clearTimeout(timer.current)
  }, [query, ready, load])

  const dismissIntro = () => {
    setShowIntro(false)
    try { window.localStorage.setItem(introKey(collegeId), '1') } catch { /* private mode */ }
  }

  const add = async (person) => {
    if (!canSend) {
      onNeedPay(person)
      return
    }
    try {
      await sendFriendRequest({ token, ...personRef(person) })
      await load(query.trim())
      onChanged()
    } catch (err) {
      if (err.status === 403) onNeedPay(person)
      else setError(err.message)
    }
  }

  const label = { friends: 'Friends', requested: 'Requested' }

  return (
    <div className="space-y-3">
      {showIntro && <Intro onDismiss={dismissIntro} />}
      <div className="flex items-center gap-2 rounded-xl border-2 border-white/15 bg-white/[0.06] px-3 py-2">
        <Search className="h-4 w-4 text-[#CFC5E8]" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search anyone by name"
          className="min-w-0 flex-1 bg-transparent text-[14px] text-[#F7F4FF] outline-none placeholder:text-[#CFC5E8]/60" />
      </div>
      {!ready ? (
        <p className="px-1 text-[12px] text-[#CFC5E8]">Type at least 2 letters to search everyone at your college.</p>
      ) : people === null ? <Spinner /> : people.length === 0 ? (
        <p className="px-1 text-[13px] text-[#CFC5E8]">Nobody with that name has used Attend75 yet.</p>
      ) : (
        <>
          <SectionTitle>PEOPLE</SectionTitle>
          {people.map((p) => (
            <div key={p.id || p.rollNumber} className="a75-sticker flex items-center gap-3 rounded-xl bg-[#F7F4FF] px-3 py-2.5" style={{ color: INK }}>
              <Avatar name={p.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-['Space_Grotesk'] text-[14px] font-bold">{p.name}</p>
                {groupLabel(p) ? (
                  <p className={`text-[11px] ${p.group === 'section' ? 'font-bold opacity-80' : 'font-semibold opacity-60'}`}>{groupLabel(p)}</p>
                ) : null}
              </div>
              {p.relation === 'none' ? (
                <button type="button" onClick={() => add(p)}
                  className="a75-sticker flex items-center gap-1 rounded-lg bg-[#4EF0A0] px-2.5 py-1.5 text-[12px] font-bold">
                  <UserPlus className="h-3.5 w-3.5" />Add
                </button>
              ) : p.relation === 'incoming' ? (
                <button type="button" onClick={() => onAccept(p)}
                  className="a75-sticker flex items-center gap-1 rounded-lg bg-[#4EF0A0] px-2.5 py-1.5 text-[12px] font-bold">
                  <Check className="h-3.5 w-3.5" />Accept
                </button>
              ) : (
                <span className="rounded-md bg-black/10 px-2 py-1 font-mono text-[10px] font-bold">{label[p.relation]}</span>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  )
}

export default function Circle() {
  const { state: { session } } = useAppStore()
  const token = session.token
  const navigate = useNavigate()
  const [status, setStatus] = useState(null)
  const [circle, setCircle] = useState(null)
  const [tab, setTab] = useState('discover')
  const [error, setError] = useState('')
  const [unlockFor, setUnlockFor] = useState(null)

  const reload = useCallback(async () => {
    try {
      const [nextStatus, nextCircle] = await Promise.all([getCircleStatus({ token }), getCircle({ token })])
      setStatus(nextStatus)
      setCircle(nextCircle)
      if (nextStatus.access === 'approved') setUnlockFor(null)
    } catch (err) {
      setError(err.message)
    }
  }, [token])

  // The page unlocking is the news itself, so the app-wide "Friend Circle
  // unlocked" notice (CircleAccessNotice) isn't shown again afterwards.
  useEffect(() => {
    if (token && status?.accessGranted) markCircleAccessSeen({ token }).catch(() => {})
  }, [token, status?.accessGranted])

  useEffect(() => {
    if (!token) return undefined
    let live = true
    Promise.all([getCircleStatus({ token }), getCircle({ token })])
      .then(([nextStatus, nextCircle]) => {
        if (!live) return
        setStatus(nextStatus)
        setCircle(nextCircle)
      })
      .catch((err) => { if (live) setError(err.message) })
    return () => { live = false }
  }, [token])

  // Accepting is free. Only sending a request needs paid access.
  const accept = async (person) => {
    try {
      await respondToRequest({ token, ...personRef(person), accept: true })
      await reload()
    } catch (err) {
      setError(err.message)
    }
  }

  const needPay = (person) => {
    setUnlockFor(person)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const decline = async (person) => {
    try {
      await respondToRequest({ token, ...personRef(person), accept: false })
      await reload()
    } catch (err) {
      setError(err.message)
    }
  }

  const incoming = circle?.incoming || []

  return (
    <section className="space-y-3 pb-24">
      <header className="flex items-center gap-3 px-1 pb-1">
        <button type="button" onClick={() => navigate(-1)} aria-label="Back"
          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10">
          <ChevronLeft className="h-4 w-4 text-[#F7F4FF]" />
        </button>
        <h1 className="font-['Space_Grotesk'] text-[26px] font-bold leading-none tracking-[-0.02em] text-[#F7F4FF]">Friend Circle</h1>
      </header>

      {error && (
        <button type="button" onClick={() => setError('')}
          className="w-full rounded-lg bg-[#FF7A7A]/15 px-3 py-2 text-left text-[12px] text-[#FF9C9C]">
          {error} <span className="opacity-60">(tap to dismiss)</span>
        </button>
      )}

      {!status || !circle ? <Spinner /> : (
        <>
          {unlockFor && (
            <Paywall status={status} token={token} onChanged={reload} onClose={() => setUnlockFor(null)}
              reason={`Unlock Friend Circle to send ${unlockFor.name} a request.`} />
          )}

          {incoming.length > 0 && (
            <>
              <SectionTitle>REQUESTS · {incoming.length}</SectionTitle>
              <p className="px-1 text-[11px] text-[#CFC5E8]">If you accept, that person can see your attendance. Accepting is free.</p>
              {incoming.map((p) => (
                <RequestRow key={p.rollNumber} person={p} onAccept={accept} onDecline={decline} />
              ))}
            </>
          )}

          <div className="flex gap-2">
            {[['discover', 'Discover'], ['circle', 'My circle']].map(([id, text]) => (
              <button key={id} type="button" onClick={() => setTab(id)}
                className={`a75-sticker rounded-full px-4 py-1.5 text-[13px] font-bold ${tab === id ? 'bg-[#FFE27A]' : 'bg-white/10 text-[#F7F4FF]'}`}
                style={tab === id ? { color: INK } : undefined}>
                {text}
                {id === 'circle' && circle.friendCount > 0 && (
                  <span className="ml-1.5 rounded-full bg-black/20 px-1.5 text-[10px]">{circle.friendCount}</span>
                )}
              </button>
            ))}
          </div>

          {tab === 'discover' ? (
            <DiscoverTab token={token} collegeId={session.collegeId} canSend={status.access === 'approved'} setError={setError} onChanged={reload} onAccept={accept} onNeedPay={needPay} />
          ) : (
            <CircleTab token={token} data={circle} status={status} onChanged={reload} setError={setError} />
          )}
        </>
      )}
    </section>
  )
}
