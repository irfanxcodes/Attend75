/**
 * Admin — Friend Circle access.
 * Match each payer name against PhonePe, then approve or reject.
 */
import { useCallback, useEffect, useState } from 'react'
import { decideCircleRequest, getCircleRequests } from '../../services/adminApi'

const FILTERS = [
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
]

const STATUS_COLORS = {
  pending: 'bg-[#FFB23E]/15 text-[#FFB23E]',
  approved: 'bg-[#4EF0A0]/15 text-[#4EF0A0]',
  rejected: 'bg-[#FF7A7A]/15 text-[#FF7A7A]',
}

function waitingFor(iso) {
  if (!iso) return ''
  const minutes = Math.max(0, Math.round((Date.now() - new Date(`${iso}Z`).getTime()) / 60000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`
  return `${Math.floor(minutes / 1440)} d ago`
}

function formatWhen(iso) {
  if (!iso) return '—'
  const date = new Date(`${iso}Z`)
  return date.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

export default function CircleAccessPage() {
  const [filter, setFilter] = useState('pending')
  const [rows, setRows] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [busyRoll, setBusyRoll] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    setIsLoading(true)
    setError('')
    getCircleRequests(filter)
      .then((data) => setRows(data.requests || []))
      .catch((err) => setError(err.message || 'Could not load requests'))
      .finally(() => setIsLoading(false))
  }, [filter])

  useEffect(load, [load])

  // New "I have paid" requests appear on their own while this page is open.
  useEffect(() => {
    if (filter !== 'pending') return undefined
    const timer = setInterval(() => {
      getCircleRequests('pending').then((data) => setRows(data.requests || [])).catch(() => {})
    }, 30_000)
    return () => clearInterval(timer)
  }, [filter])

  const copyName = (name) => navigator.clipboard?.writeText(name || '')

  const decide = async (rollNumber, status) => {
    setBusyRoll(rollNumber)
    setError('')
    try {
      await decideCircleRequest(rollNumber, status)
      setRows((prev) => prev.filter((r) => r.rollNumber !== rollNumber))
    } catch (err) {
      setError(err.message || 'Could not update')
    } finally {
      setBusyRoll(null)
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-[#F7F4FF]">Friend Circle access</h2>
        <p className="text-[12px] text-[#D8D4E7]">
          A request appears here when a student presses \"I have made the payment\" and enters their name. Match the name in PhonePe (or on Instagram), then approve. This page refreshes every 30 seconds.
        </p>
      </div>

      <div className="flex gap-2">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" onClick={() => setFilter(f.id)}
            className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold ${filter === f.id ? 'bg-[#FF916C] text-[#16131F]' : 'bg-white/10 text-[#F7F4FF]'}`}>
            {f.label}
          </button>
        ))}
      </div>

      {error && <p className="rounded-lg bg-[#FF7A7A]/15 px-3 py-2 text-[12px] text-[#FF9C9C]">{error}</p>}

      {isLoading ? (
        <div className="flex h-32 items-center justify-center">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#FF916C] border-t-transparent" />
        </div>
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-[13px] text-[#D8D4E7]">No {filter} requests.</p>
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
                      <button type="button" onClick={() => copyName(r.payerName)}
                        className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#D8D4E7]">Copy</button>
                    )}
                  </p>
                </div>
                <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${STATUS_COLORS[r.status] || ''}`}>{r.status}</span>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] text-[#D8D4E7] sm:grid-cols-4">
                <div><dt className="opacity-60">Student</dt><dd className="text-[#F7F4FF]">{r.studentName}</dd></div>
                <div><dt className="opacity-60">Roll number</dt><dd className="font-mono text-[#F7F4FF]">{r.rollNumber}</dd></div>
                <div><dt className="opacity-60">Class</dt><dd className="text-[#F7F4FF]">{[r.program, r.semester].filter(Boolean).join(' · ') || '—'}</dd></div>
                <div><dt className="opacity-60">UTR</dt><dd className="font-mono text-[#F7F4FF]">{r.utrReference || '—'}</dd></div>
                <div><dt className="opacity-60">Requested</dt><dd className="text-[#F7F4FF]">{formatWhen(r.requestedAt)} <span className="opacity-60">({waitingFor(r.requestedAt)})</span></dd></div>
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
