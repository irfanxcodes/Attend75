import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bell, RefreshCw, Search, X } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import useAppStore from '../hooks/useAppStore'
import CmrFeed from './CmrFeed'
import StickerNoticeCard from '../components/notices/StickerNoticeCard'
import NoticeDetail from '../components/notices/NoticeDetail'
import {
  computeCounts,
  filterNotices,
  pickHeroNotice,
  stickerColor,
  tiltAt,
} from '../components/notices/stickerUtils'
import {
  bookmarkNotice,
  fetchNotices,
  fetchNoticeStats,
  isSessionExpired,
  refreshNotices,
} from '../services/noticesApi'
import { loadOfflineCopy, saveOfflineCopy } from '../services/offlineCache'

const LIMIT = 8
const GRAPH_PAPER = {
  backgroundImage:
    'linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)',
  backgroundSize: '16px 16px',
}

function StickerSkeleton() {
  return (
    <div className="mt-4" aria-hidden="true">
      <div className="h-40 rounded-xl border-2 border-white/15 bg-white/[0.06] motion-safe:animate-pulse" />
      <div className="mt-4 grid grid-cols-2 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 rounded-xl border-2 border-white/15 bg-white/[0.06] motion-safe:animate-pulse" />
        ))}
      </div>
    </div>
  )
}

// "3:10 pm" today, "21 Dec, 3:10 pm" for an older saved copy.
function formatSyncedAt(date) {
  const time = date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
  if (date.toDateString() === new Date().toDateString()) return time
  return `${date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${time}`
}

// The first page of notices last loaded online, shown instantly and with no
// internet. Notices are per student, not per semester.
const NOTICES_COPY = 'notices'

function IcfaiNotices() {
  const { state: { session, user } } = useAppStore()
  const token = session.token
  const [searchParams, setSearchParams] = useSearchParams()
  const copyOwner = { rollNumber: user.rollNumber, collegeId: session.collegeId }
  const [savedCopy] = useState(() => loadOfflineCopy(NOTICES_COPY, copyOwner))

  const [notices, setNotices] = useState(() => savedCopy?.data?.notices || [])
  const [total, setTotal] = useState(() => savedCopy?.data?.total || 0)
  const [offset, setOffset] = useState(() => savedCopy?.data?.notices?.length || 0)
  const [isLoading, setIsLoading] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [activeFilter, setActiveFilter] = useState('all')
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [expandedNotice, setExpandedNotice] = useState(null)
  const [stats, setStats] = useState(null)
  const [syncedAt, setSyncedAt] = useState(() => (savedCopy?.savedAt ? new Date(savedCopy.savedAt) : null))

  const loadNotices = useCallback(async (resetOffset = false) => {
    if (!token) return
    setIsLoading(true)
    try {
      const newOffset = resetOffset ? 0 : offset
      const data = await fetchNotices({ token, limit: LIMIT, offset: newOffset, includeDismissed: false })
      if (resetOffset) {
        setNotices(data.notices || [])
        setOffset(LIMIT)
        saveOfflineCopy(NOTICES_COPY, copyOwner, { notices: data.notices || [], total: data.total || 0 })
      } else {
        setNotices((prev) => [...prev, ...(data.notices || [])])
        setOffset(newOffset + LIMIT)
      }
      setTotal(data.total || 0)
      setSyncedAt(new Date())
    } catch (err) {
      if (isSessionExpired(err)) {
        setNotices([])
        setTotal(0)
      }
      // Any other failure keeps what is on screen, including the saved copy.
    } finally {
      setIsLoading(false)
    }
  }, [token, offset]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (token) {
      loadNotices(true)
      fetchNoticeStats({ token }).then(setStats).catch(() => {})
    }
  }, [token]) // eslint-disable-line react-hooks/exhaustive-deps

  // Handle deep link: ?open=noticeId
  useEffect(() => {
    const openId = searchParams.get('open')
    if (openId && token && notices.length > 0) {
      const notice = notices.find((n) => String(n.noticeId) === openId)
      setExpandedNotice(notice || { noticeId: Number(openId), title: 'Loading...', category: 'General' })
      setSearchParams({}, { replace: true })
    }
  }, [notices.length, searchParams, token]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleRefresh = async () => {
    if (!token || isRefreshing) return
    setIsRefreshing(true)
    try {
      await refreshNotices({ token })
      await loadNotices(true)
      const s = await fetchNoticeStats({ token })
      setStats(s)
    } catch { /* silent */ } finally {
      setIsRefreshing(false)
    }
  }

  const handleBookmark = async (noticeId) => {
    try {
      const result = await bookmarkNotice({ token, noticeId })
      setNotices((prev) => prev.map((n) => (n.noticeId === noticeId ? { ...n, bookmarked: result.bookmarked } : n)))
    } catch { /* silent */ }
  }

  const counts = useMemo(() => computeCounts(notices), [notices])
  const visible = useMemo(() => filterNotices(notices, activeFilter, query), [notices, activeFilter, query])
  const hero = useMemo(() => pickHeroNotice(visible), [visible])
  const gridNotices = useMemo(() => visible.filter((n) => n !== hero), [visible, hero])
  const unreadCount = stats?.unread ?? counts.unread
  const hasMore = notices.length < total

  const chips = useMemo(() => {
    const list = [
      { id: 'all', label: 'All', count: counts.all },
      { id: 'due', label: 'Due soon', count: counts.dueSoon },
      { id: 'saved', label: 'Saved', count: counts.saved },
    ]
    for (const [category, count] of Object.entries(counts.byCategory)) {
      list.push({ id: category, label: category, count })
    }
    return list.filter((c) => c.id === 'all' || c.count > 0)
  }, [counts])

  return (
    <section className="pb-4">
      {/* Header */}
      <header className="flex items-end justify-between px-1">
        <div>
          <h1 className="font-['Space_Grotesk'] text-[26px] font-bold leading-none tracking-[-0.02em] text-[#F7F4FF]">Notices</h1>
          <p className="mt-1 text-[11px] text-[#CFC5E8]">
            {unreadCount > 0 ? `${unreadCount} new · ` : ''}
            {syncedAt ? `Synced ${formatSyncedAt(syncedAt)}` : 'College notice board'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => { setSearchOpen((open) => !open); setQuery('') }}
            aria-label={searchOpen ? 'Close search' : 'Search notices'}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.16] bg-white/10 text-[#F7F4FF] transition hover:bg-white/15"
          >
            {searchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            aria-label="Check for new notices"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.16] bg-white/10 text-[#F7F4FF] transition hover:bg-white/15 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Search */}
      {searchOpen ? (
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search title or summary…"
          className="mt-3 w-full rounded-xl border border-white/[0.16] bg-white/[0.08] px-3 py-2 text-[13px] text-[#F7F4FF] placeholder-[#9F9AB5] outline-none focus:border-[#FF916C]/60"
        />
      ) : null}

      {/* Filter chips */}
      <div className="mt-3 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-none">
        {chips.map((chip) => {
          const isActive = activeFilter === chip.id
          const color = chip.id === 'all' || chip.id === 'due' || chip.id === 'saved' ? '#FFE14D' : stickerColor(chip.id)
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => setActiveFilter(isActive && chip.id !== 'all' ? 'all' : chip.id)}
              aria-pressed={isActive}
              className={`flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold transition ${
                isActive ? 'a75-sticker !shadow-[2px_2px_0_#16131F]' : 'border border-white/[0.14] bg-white/[0.07] text-[#F7F4FF]'
              }`}
              style={isActive ? { background: color, color: '#16131F' } : undefined}
            >
              {chip.label}
              <span className={`font-mono text-[9px] ${isActive ? 'opacity-70' : 'text-[#9F9AB5]'}`}>{chip.count}</span>
            </button>
          )
        })}
      </div>

      {/* Sticker board */}
      {notices.length > 0 ? (
        <div className="a75-rise -mx-2 mt-2 px-2 pb-2 pt-1" style={GRAPH_PAPER}>
          {/* The hero spans the full row on phones and a 2×2 tile from lg up */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {hero ? (
              <div className="col-span-2 sm:col-span-3 lg:col-span-2 lg:row-span-2">
                <StickerNoticeCard notice={hero} hero tilt={-1.2} onOpen={setExpandedNotice} onBookmark={handleBookmark} />
              </div>
            ) : null}
            {gridNotices.map((notice, index) => (
              <StickerNoticeCard
                key={notice.noticeId}
                notice={notice}
                tilt={tiltAt(index)}
                onOpen={setExpandedNotice}
                onBookmark={handleBookmark}
              />
            ))}
          </div>
          {visible.length === 0 ? (
            <p className="py-10 text-center text-[12px] text-[#CFC5E8]">Nothing matches this filter.</p>
          ) : null}
          {hasMore ? (
            <div className="mt-5 flex justify-center">
              <button
                type="button"
                onClick={() => loadNotices(false)}
                disabled={isLoading}
                className="a75-sticker rounded-xl bg-[#E2DCF2] px-5 py-2.5 text-[12px] font-extrabold text-[#16131F] disabled:opacity-60"
              >
                {isLoading ? 'Loading…' : `Load more (${notices.length}/${total})`}
              </button>
            </div>
          ) : null}
        </div>
      ) : isLoading ? (
        <StickerSkeleton />
      ) : (
        <div className="mt-6 flex flex-col items-center gap-3 py-16 text-center">
          <div className="a75-sticker flex flex-col items-center gap-2 rounded-xl bg-[#E2DCF2] px-8 py-6 text-[#16131F]">
            <Bell className="h-8 w-8" strokeWidth={2} />
            <p className="text-[14px] font-extrabold">No notices yet</p>
            <p className="text-[11px] font-medium opacity-70">Tap refresh to check the portal</p>
          </div>
        </div>
      )}

      {/* Detail modal */}
      {expandedNotice ? (
        <NoticeDetail notice={expandedNotice} token={token} onClose={() => setExpandedNotice(null)} onBookmark={handleBookmark} />
      ) : null}
    </section>
  )
}

function Notices() {
  const { state: { session } } = useAppStore()
  return session.collegeId === 'cmr' ? <CmrFeed /> : <IcfaiNotices />
}

export default Notices
