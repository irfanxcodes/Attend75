/**
 * Admin — Friend Circle.
 * Decide who gets paid access: match each payer name in PhonePe, watch for
 * reused transaction IDs, then approve or reject. Also shows income and usage.
 */
import { useCallback, useEffect, useState } from 'react'
import { decideCircleRequest, getCircleRequests, getCircleSummary, grantCircleAccess } from '../../services/adminApi'
import { timeAgo } from '../../utils/timeAgo'

const FILTERS = [
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: '', label: 'All' },
]

const STATUS_COLORS = {
  pending: 'bg-[#FFB23E]/15 text-[#FFB23E]',
  approved: 'bg-[#4EF0A0]/15 text-[#4EF0A0]',
  rejected: 'bg-[#FF7A7A]/15 text-[#FF7A7A]',
}

const REFRESH_MS = 30_000

function formatWhen(iso) {
  if (!iso) return '—'
  return new Date(`${iso}Z`).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

function Stat({ label, value, hint, tone = '' }) {
  return (
    <div className="rounded-xl bg-white/[0.06] p-3 ring-1 ring-white/10">
      <p className="text-[10px] uppercase tracking-wider text-[#D8D4E7]">{label}</p>
      <p className={`mt-0.5 text-[22px] font-bold text-[#F7F4FF] ${tone}`}>{value}</p>
      {hint && <p className="text-[10px] text-[#D8D4E7] opacity-70">{hint}</p>}
    </div>
  )
}

function GrantForm({ onGranted, collegeId }) {
  const [roll, setRoll] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState({ text: '', ok: true })

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setMessage({ text: '', ok: true })
    try {
      const result = await grantCircleAccess(roll.trim(), name.trim(), collegeId)
      setMessage({ text: `Access granted to ${result.rollNumber}.`, ok: true })
      setRoll('')
      setName('')
      onGranted()
    } catch (err) {
      setMessage({ text: err.message || 'Could not grant access', ok: false })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="rounded-xl bg-white/[0.06] p-3.5 ring-1 ring-white/10">
      <p className="text-[13px] font-bold text-[#F7F4FF]">Grant access directly</p>
      <p className="text-[11px] text-[#D8D4E7]">
        For someone who paid and messaged you on Instagram instead of using the form. They must have logged in to Attend75 once.
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <input value={roll} onChange={(e) => setRoll(e.target.value)} placeholder="Roll number" required maxLength={32}
          className="min-w-[140px] flex-1 rounded-lg bg-black/25 px-3 py-2 text-[13px] text-[#F7F4FF] outline-none ring-1 ring-white/10 placeholder:text-[#D8D4E7]/50" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name on payment (optional)" maxLength={80}
          className="min-w-[160px] flex-1 rounded-lg bg-black/25 px-3 py-2 text-[13px] text-[#F7F4FF] outline-none ring-1 ring-white/10 placeholder:text-[#D8D4E7]/50" />
        <button type="submit" disabled={busy || !roll.trim()}
          className="rounded-lg bg-[#4EF0A0] px-4 py-2 text-[12px] font-bold text-[#16131F] disabled:opacity-50">
          {busy ? 'Granting…' : 'Grant access'}
        </button>
      </div>
      {message.text && (
        <p className={`mt-2 text-[12px] ${message.ok ? 'text-[#4EF0A0]' : 'text-[#FF9C9C]'}`}>{message.text}</p>
      )}
    </form>
  )
}

export default function CircleAccessPage() {
  const [collegeId, setCollegeId] = useState('icfai')
  const [filter, setFilter] = useState('pending')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState([])
  const [summary, setSummary] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [busyRoll, setBusyRoll] = useState(null)
  const [error, setError] = useState('')

  // Search waits for a pause in typing so it does not hit the server on every key.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])

  const loadSummary = useCallback(() => {
    getCircleSummary(collegeId).then(setSummary).catch(() => {})
  }, [collegeId])

  const load = useCallback(() => {
    setIsLoading(true)
    setError('')
    getCircleRequests(filter, query, collegeId)
      .then((data) => setRows(data.requests || []))
      .catch((err) => setError(err.message || 'Could not load requests'))
      .finally(() => setIsLoading(false))
    loadSummary()
  }, [collegeId, filter, query, loadSummary])

  useEffect(load, [load])

  // New "I have paid" requests appear on their own while this page is open.
  useEffect(() => {
    const timer = setInterval(() => {
      getCircleRequests(filter, query, collegeId).then((data) => setRows(data.requests || [])).catch(() => {})
      loadSummary()
    }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [collegeId, filter, query, loadSummary])

  const decide = async (rollNumber, status) => {
    setBusyRoll(rollNumber)
    setError('')
    try {
      await decideCircleRequest(rollNumber, status, collegeId)
      load()
    } catch (err) {
      setError(err.message || 'Could not update')
    } finally {
      setBusyRoll(null)
    }
  }

  const copy = (text) => navigator.clipboard?.writeText(text || '')

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-[#F7F4FF]">Friend Circle</h2>
          <select
            value={collegeId}
            onChange={(event) => setCollegeId(event.target.value)}
            className="rounded-lg bg-black/25 px-3 py-1.5 text-[12px] font-semibold text-[#F7F4FF] ring-1 ring-white/10"
            aria-label="College"
          >
            <option value="icfai">ICFAI / IBS</option>
            <option value="cmr">CMR Engineering College</option>
          </select>
        </div>
        <p className="text-[12px] text-[#D8D4E7]">
          A request appears here when a student presses &quot;I have made the payment&quot; and enters their name. Match the name in
          PhonePe (or on Instagram), then approve. This page refreshes every 30 seconds.
        </p>
      </div>

      {summary && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Stat label="Waiting for you" value={summary.pending} tone={summary.pending ? 'text-[#FFB23E]' : ''} hint={`${summary.newRequests24h} new in 24 h`} />
          <Stat label="Paid students" value={summary.approved} hint={`${summary.approvedLast7d} approved this week`} />
          <Stat label="Estimated income" value={`₹${summary.estimatedRevenueInr}`} hint={`${summary.approved} × ₹${summary.priceInr}. Check PhonePe for the real total`} />
          <Stat label="Rejected" value={summary.rejected} />
          <Stat label="Friend pairs" value={summary.friendPairs} hint={`${summary.studentsInACircle} students in a circle`} />
          <Stat label="Requests waiting" value={summary.friendRequestsWaiting} hint="Friend requests not answered yet" />
          <Stat label="Declined" value={summary.friendRequestsDeclined} hint="Friend requests turned down" />
        </div>
      )}

      <GrantForm onGranted={load} collegeId={collegeId} />

      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button key={f.label} type="button" onClick={() => setFilter(f.id)}
            className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold ${filter === f.id ? 'bg-[#FF916C] text-[#16131F]' : 'bg-white/10 text-[#F7F4FF]'}`}>
            {f.label}
          </button>
        ))}
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, roll number or UTR"
          className="ml-auto min-w-[260px] rounded-lg bg-black/25 px-3 py-1.5 text-[12px] text-[#F7F4FF] outline-none ring-1 ring-white/10 placeholder:text-[#D8D4E7]/50" />
      </div>

      {error && <p className="rounded-lg bg-[#FF7A7A]/15 px-3 py-2 text-[12px] text-[#FF9C9C]">{error}</p>}

      {isLoading && rows.length === 0 ? (
        <div className="flex h-32 items-center justify-center">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#FF916C] border-t-transparent" />
        </div>
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-[13px] text-[#D8D4E7]">
          {query ? 'No one matches that search.' : `No ${filter || ''} requests.`.replace('  ', ' ')}
        </p>
      ) : (
        <div className="space-y-2.5">
          {rows.map((r) => (
            <div key={r.rollNumber} className="rounded-xl bg-white/[0.06] p-3.5 ring-1 ring-white/10">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] uppercase tracking-wider text-[#D8D4E7]">Payer name in PhonePe</p>
                  <p className="flex items-center gap-2 text-[16px] font-bold text-[#F7F4FF]">
                    {r.payerName || '—'}
                    {r.payerName && (
                      <button type="button" onClick={() => copy(r.payerName)}
                        className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#D8D4E7]">Copy</button>
                    )}
                  </p>
                </div>
                <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${STATUS_COLORS[r.status] || ''}`}>{r.status}</span>
              </div>

              {r.utrAlsoUsedBy?.length > 0 && (
                <p className="mt-2 rounded-lg bg-[#FFB23E]/15 px-2.5 py-1.5 text-[12px] font-semibold text-[#FFB23E]">
                  Same transaction ID also used by {r.utrAlsoUsedBy.join(', ')}. Check PhonePe before approving.
                </p>
              )}

              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] text-[#D8D4E7] sm:grid-cols-4">
                <div><dt className="opacity-60">Student</dt><dd className="text-[#F7F4FF]">{r.studentName}</dd></div>
                <div><dt className="opacity-60">Roll number</dt><dd className="font-mono text-[#F7F4FF]">{r.rollNumber}</dd></div>
                <div><dt className="opacity-60">Class</dt><dd className="text-[#F7F4FF]">{[r.program, r.semester].filter(Boolean).join(' · ') || '—'}</dd></div>
                <div>
                  <dt className="opacity-60">UTR</dt>
                  <dd className="font-mono text-[#F7F4FF]">
                    {r.utrReference || '—'}
                    {r.utrReference && (
                      <button type="button" onClick={() => copy(r.utrReference)} className="ml-1.5 rounded bg-white/10 px-1 text-[9px] font-semibold">Copy</button>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="opacity-60">Requested</dt>
                  <dd className="text-[#F7F4FF]">{formatWhen(r.requestedAt)} <span className="opacity-60">({timeAgo(r.requestedAt)})</span></dd>
                </div>
                <div>
                  <dt className="opacity-60">{r.status === 'pending' ? 'Decided' : 'Decided on'}</dt>
                  <dd className="text-[#F7F4FF]">{r.decidedAt ? formatWhen(r.decidedAt) : '—'}</dd>
                </div>
                <div>
                  <dt className="opacity-60">Last on the app</dt>
                  <dd className="text-[#F7F4FF]">{timeAgo(r.lastSeenAt) || '—'}</dd>
                </div>
                <div>
                  <dt className="opacity-60">Circle activity</dt>
                  <dd className="text-[#F7F4FF]">{r.friends} friend{r.friends === 1 ? '' : 's'} · {r.requestsSent} sent · {r.requestsReceived} received</dd>
                </div>
              </dl>

              <div className="mt-3 flex gap-2">
                {r.status !== 'approved' && (
                  <button type="button" disabled={busyRoll === r.rollNumber} onClick={() => decide(r.rollNumber, 'approved')}
                    className="rounded-lg bg-[#4EF0A0] px-3.5 py-1.5 text-[12px] font-bold text-[#16131F] disabled:opacity-50">
                    Approve
                  </button>
                )}
                {r.status !== 'rejected' && (
                  <button type="button" disabled={busyRoll === r.rollNumber} onClick={() => decide(r.rollNumber, 'rejected')}
                    className="rounded-lg bg-white/10 px-3.5 py-1.5 text-[12px] font-semibold text-[#FF9C9C] disabled:opacity-50">
                    {r.status === 'approved' ? 'Revoke' : 'Reject'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
