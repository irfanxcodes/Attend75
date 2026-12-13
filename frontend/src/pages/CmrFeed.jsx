import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Bell,
  FileText,
  RefreshCw,
  Search,
  Share2,
  X,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import useAppStore from '../hooks/useAppStore'
import {
  fetchCmrFeed,
  getCmrFeedDocumentUrl,
  isSessionExpired,
} from '../services/noticesApi'

const PAGE_SIZE = 12
const INK = '#16131F'
const PAPER = '#FFF4E8'
const URL_PATTERN = /(https?:\/\/[^\s]+)/g
const GRAPH_PAPER = {
  backgroundImage:
    'linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)',
  backgroundSize: '16px 16px',
}
const CATEGORY_COLORS = {
  Notification: '#FFE14D',
  Circular: '#8EC5FF',
  Achievements: '#7CF0B8',
  Events: '#FF9D7A',
  'Campus News': '#C4B0FF',
  'Class Notes': '#83E1D0',
  'Question Papers': '#FF9CA8',
  General: '#E2DCF2',
}
const TILTS = [-1.5, 1.4, -0.8, 1.8, -1.2, 1]

function categoryColor(category) {
  return CATEGORY_COLORS[category] || CATEGORY_COLORS.General
}

function postTitle(post) {
  const body = String(post?.body || '').replace(/\s+/g, ' ').trim()
  if (!body) return post?.category || 'CMR update'
  if (body.length <= 96) return body
  const firstSentence = body.match(/^(.{20,108}?[.!?])(?:\s|$)/)?.[1]
  return firstSentence || `${body.slice(0, 93).trimEnd()}…`
}

function postSummary(post, title) {
  const body = String(post?.body || '').replace(/\s+/g, ' ').trim()
  if (!body || body === title) return ''
  return body.length > 190 ? `${body.slice(0, 187).trimEnd()}…` : body
}

function attachmentCount(post) {
  return (post.images?.length || 0) + (post.documents?.length || 0) + (post.media?.length || 0)
}

function TextWithLinks({ text }) {
  return String(text || '').split(URL_PATTERN).map((chunk, index) => {
    if (!/^https?:\/\//i.test(chunk)) return <span key={`${chunk}-${index}`}>{chunk}</span>
    const cleanUrl = chunk.replace(/[),.;]+$/, '')
    const suffix = chunk.slice(cleanUrl.length)
    return (
      <span key={`${chunk}-${index}`}>
        <a
          href={cleanUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="font-bold text-[#5947A6] underline decoration-[#5947A6]/35 underline-offset-2"
        >
          {cleanUrl}
        </a>
        {suffix}
      </span>
    )
  })
}

function StickerSkeleton() {
  return (
    <div className="mt-4" aria-label="Loading CMR feed" role="status">
      <div className="h-40 rounded-xl border-2 border-white/15 bg-white/[0.06] motion-safe:animate-pulse" />
      <div className="mt-4 grid grid-cols-2 gap-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="h-28 rounded-xl border-2 border-white/15 bg-white/[0.06] motion-safe:animate-pulse" />
        ))}
      </div>
    </div>
  )
}

function CmrStickerCard({ post, hero = false, tilt = 0, onOpen }) {
  const color = categoryColor(post.category)
  const title = postTitle(post)
  const summary = postSummary(post, title)
  const attachments = attachmentCount(post)

  return (
    <div style={{ transform: `rotate(${tilt}deg)` }} className={hero ? '' : 'h-full'}>
      <article
        role="button"
        tabIndex={0}
        onClick={() => onOpen(post)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onOpen(post)
          }
        }}
        className={`a75-sticker relative h-full cursor-pointer rounded-xl px-3 pb-2.5 text-left ${hero ? 'pt-4' : 'pt-3.5'}`}
        style={{ background: color, color: INK }}
        aria-label={title}
      >
        <span aria-hidden="true" className="absolute -top-1.5 left-1/2 h-3 w-9 -translate-x-1/2 -rotate-3 bg-white/55 shadow-sm" />
        <div className="flex items-start justify-between gap-2">
          <span className="text-[9px] font-extrabold uppercase tracking-[0.14em]">{post.category}</span>
          <span className="shrink-0 font-mono text-[9px] font-medium opacity-65">{post.timeLabel}</span>
        </div>
        <h2 className={`mt-1.5 font-['Space_Grotesk'] font-bold leading-[1.15] tracking-[-0.02em] ${hero ? 'text-[17px]' : 'line-clamp-3 text-[12.5px]'}`}>
          {title}
        </h2>
        {hero && summary ? <p className="mt-1.5 line-clamp-3 text-[11px] font-medium leading-snug opacity-80">{summary}</p> : null}
        <div className="mt-2 flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[9px] font-extrabold uppercase tracking-wide opacity-65">{post.author}</p>
            {attachments ? <p className="mt-0.5 font-mono text-[9px] font-bold opacity-70">{attachments} attachment{attachments === 1 ? '' : 's'}</p> : null}
          </div>
          <span className="whitespace-nowrap rounded-md border-[1.5px] bg-white px-2 py-1 text-[10px] font-extrabold" style={{ borderColor: INK }}>
            Open ›
          </span>
        </div>
      </article>
    </div>
  )
}

function CmrFeedDetail({ post, token, onClose }) {
  const title = postTitle(post)
  const color = categoryColor(post.category)
  const images = Array.isArray(post.images) ? post.images : []
  const documents = Array.isArray(post.documents) ? post.documents : []
  const media = Array.isArray(post.media) ? post.media : []

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])

  const handleShare = async () => {
    const shareData = { title, text: `${title} · Attend75`, url: `${window.location.origin}/app/notices` }
    try {
      if (navigator.share) await navigator.share(shareData)
      else await navigator.clipboard?.writeText(`${shareData.text} ${shareData.url}`)
    } catch { /* sharing was cancelled */ }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-6" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="cmr-feed-detail-title"
        className="a75-rise flex max-h-[calc(100dvh-max(12px,env(safe-area-inset-top)))] w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] border-2 border-b-0 sm:max-h-[88dvh] sm:rounded-[28px] sm:border-b-2"
        style={{ background: PAPER, borderColor: INK, color: INK }}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="shrink-0 px-4 pb-3">
          <span aria-hidden="true" className="mx-auto mb-2 mt-2.5 block h-1.5 w-12 rounded-full bg-[#16131F]/25" />
          <div className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              <span className="inline-flex rounded-full border-2 px-2 py-0.5 font-mono text-[10px] font-bold" style={{ borderColor: INK, background: color }}>
                ● {String(post.category || 'General').toUpperCase()}
              </span>
              <span className="inline-flex rounded-full border-2 bg-white px-2 py-0.5 font-mono text-[10px] font-bold" style={{ borderColor: INK }}>
                {post.timeLabel}
              </span>
            </div>
            <button type="button" onClick={onClose} aria-label="Close CMR update" className="a75-sticker flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <h2 id="cmr-feed-detail-title" className="mt-2.5 font-['Space_Grotesk'] text-[22px] font-bold leading-tight">{title}</h2>
          <p className="mt-1 text-[11px] font-bold uppercase tracking-wide opacity-55">Posted by {post.author}</p>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain border-t-2 px-4 py-4" style={{ borderColor: INK }}>
          <div className="a75-sticker rounded-2xl bg-white p-4">
            <p className="font-mono text-[10px] font-bold tracking-[0.14em] opacity-55">UPDATE</p>
            <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed"><TextWithLinks text={post.body} /></p>
          </div>

          {images.length ? (
            <div>
              <p className="mb-2 font-mono text-[10px] font-bold tracking-[0.14em] opacity-55">PHOTOS</p>
              <div className={`grid gap-2 ${images.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                {images.map((image, index) => (
                  <a
                    key={image.url}
                    href={image.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`a75-sticker block overflow-hidden rounded-xl bg-white p-1.5 ${images.length === 3 && index === 0 ? 'col-span-2' : ''}`}
                  >
                    <img src={image.url} alt={image.name || 'CMR feed attachment'} loading="lazy" referrerPolicy="no-referrer" className="max-h-[420px] w-full rounded-lg object-contain" />
                  </a>
                ))}
              </div>
            </div>
          ) : null}

          {media.length ? (
            <div className="space-y-2">
              <p className="font-mono text-[10px] font-bold tracking-[0.14em] opacity-55">MEDIA</p>
              {media.map((item) => (
                item.type === 'video'
                  ? <video key={item.url} controls preload="metadata" className="a75-sticker w-full rounded-xl bg-black" src={item.url} />
                  : <audio key={item.url} controls preload="metadata" className="w-full" src={item.url} />
              ))}
            </div>
          ) : null}

          {documents.length ? (
            <div className="space-y-2">
              <p className="font-mono text-[10px] font-bold tracking-[0.14em] opacity-55">ATTACHMENTS</p>
              {documents.map((document) => (
                <a
                  key={document.hash}
                  href={getCmrFeedDocumentUrl({ token, documentHash: document.hash })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="a75-sticker flex items-center gap-2.5 rounded-xl bg-white px-3 py-2.5 text-xs font-bold"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 bg-[#8EC5FF]" style={{ borderColor: INK }}>
                    <FileText className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{document.name}</span>
                  <span className="shrink-0 text-[10px] font-extrabold">Open ↗</span>
                </a>
              ))}
            </div>
          ) : null}
        </div>

        <footer className="flex shrink-0 gap-2 border-t-2 px-4 pb-[calc(14px+env(safe-area-inset-bottom))] pt-3" style={{ borderColor: INK }}>
          <button type="button" onClick={handleShare} aria-label="Share CMR update" className="a75-sticker flex h-11 w-12 items-center justify-center rounded-xl bg-white">
            <Share2 className="h-4 w-4" />
          </button>
          <button type="button" onClick={onClose} className="a75-sticker flex flex-1 items-center justify-center rounded-xl bg-[#16131F] px-3 py-2.5 text-sm font-bold text-white" style={{ boxShadow: '3px 3px 0 #FF916C' }}>
            Done
          </button>
        </footer>
      </section>
    </div>
  )
}

function CmrFeed() {
  const navigate = useNavigate()
  const { state: { session }, actions } = useAppStore()
  const token = session.token
  const [posts, setPosts] = useState([])
  const [categories, setCategories] = useState([])
  const [activeCategory, setActiveCategory] = useState('All')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [selectedPost, setSelectedPost] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [syncedAt, setSyncedAt] = useState(null)

  const loadFeed = useCallback(async (forceRefresh = false) => {
    if (!token) {
      setIsLoading(false)
      return
    }
    forceRefresh ? setIsRefreshing(true) : setIsLoading(true)
    setError('')
    try {
      const data = await fetchCmrFeed({ token, forceRefresh })
      setPosts(Array.isArray(data.posts) ? data.posts : [])
      setCategories(Array.isArray(data.categories) ? data.categories : [])
      setVisibleCount(PAGE_SIZE)
      setSyncedAt(new Date())
    } catch (loadError) {
      if (isSessionExpired(loadError)) {
        actions.logout()
        navigate('/login', { replace: true })
        return
      }
      setError(loadError?.message || 'Unable to load the CMR feed right now.')
    } finally {
      setIsLoading(false)
      setIsRefreshing(false)
    }
  }, [actions, navigate, token])

  useEffect(() => { void loadFeed(false) }, [loadFeed])

  const categoryCounts = useMemo(() => posts.reduce((counts, post) => {
    counts[post.category] = (counts[post.category] || 0) + 1
    return counts
  }, {}), [posts])

  const chips = useMemo(() => {
    const allCategories = [...new Set([...categories, ...posts.map((post) => post.category)])]
    return [
      { id: 'All', label: 'All', count: posts.length },
      ...allCategories.filter(Boolean).map((category) => ({ id: category, label: category, count: categoryCounts[category] || 0 })),
    ].filter((chip) => chip.id === 'All' || chip.count > 0)
  }, [categories, categoryCounts, posts])

  const filteredPosts = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    return posts.filter((post) => {
      if (activeCategory !== 'All' && post.category !== activeCategory) return false
      if (!normalizedQuery) return true
      return `${postTitle(post)} ${post.author} ${post.category} ${post.body}`.toLowerCase().includes(normalizedQuery)
    })
  }, [activeCategory, posts, query])

  const visiblePosts = filteredPosts.slice(0, visibleCount)
  const hero = visiblePosts[0] || null
  const gridPosts = visiblePosts.slice(1)

  return (
    <section className="pb-4">
      <header className="flex items-end justify-between px-1">
        <div>
          <h1 className="font-['Space_Grotesk'] text-[26px] font-bold leading-none tracking-[-0.02em] text-[#F7F4FF]">Notices</h1>
          <p className="mt-1 text-[11px] text-[#CFC5E8]">
            {syncedAt ? `CMR feed · Synced ${syncedAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : 'CMR college notice board'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => { setSearchOpen((open) => !open); setQuery(''); setVisibleCount(PAGE_SIZE) }}
            aria-label={searchOpen ? 'Close feed search' : 'Search CMR feed'}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.16] bg-white/10 text-[#F7F4FF] transition hover:bg-white/15"
          >
            {searchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => loadFeed(true)}
            disabled={isRefreshing}
            aria-label="Refresh CMR feed"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.16] bg-white/10 text-[#F7F4FF] transition hover:bg-white/15 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {searchOpen ? (
        <input
          autoFocus
          value={query}
          onChange={(event) => { setQuery(event.target.value); setVisibleCount(PAGE_SIZE) }}
          placeholder="Search updates, people or categories…"
          aria-label="Search CMR updates"
          className="mt-3 w-full rounded-xl border border-white/[0.16] bg-white/[0.08] px-3 py-2 text-[13px] text-[#F7F4FF] placeholder-[#9F9AB5] outline-none focus:border-[#FF916C]/60"
        />
      ) : null}

      <div className="mt-3 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-none">
        {chips.map((chip) => {
          const active = activeCategory === chip.id
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => { setActiveCategory(active && chip.id !== 'All' ? 'All' : chip.id); setVisibleCount(PAGE_SIZE) }}
              aria-pressed={active}
              className={`flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold transition ${active ? 'a75-sticker !shadow-[2px_2px_0_#16131F]' : 'border border-white/[0.14] bg-white/[0.07] text-[#F7F4FF]'}`}
              style={active ? { background: chip.id === 'All' ? '#FFE14D' : categoryColor(chip.id), color: INK } : undefined}
            >
              {chip.label}
              <span className={`font-mono text-[9px] ${active ? 'opacity-70' : 'text-[#9F9AB5]'}`}>{chip.count}</span>
            </button>
          )
        })}
      </div>

      {error ? (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-[#FF5B5B]/35 bg-[#FF5B5B]/10 px-3 py-2 text-xs text-[#FFD4D4]">
          <span>{error}</span>
          <button type="button" onClick={() => loadFeed(true)} className="shrink-0 font-bold text-white underline">Retry</button>
        </div>
      ) : null}

      {isLoading ? <StickerSkeleton /> : null}

      {!isLoading && visiblePosts.length ? (
        <div className="a75-rise -mx-2 mt-2 px-2 pb-2 pt-1" style={GRAPH_PAPER}>
          <CmrStickerCard post={hero} hero tilt={-1.2} onOpen={setSelectedPost} />
          {gridPosts.length ? (
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {gridPosts.map((post, index) => <CmrStickerCard key={post.id} post={post} tilt={TILTS[index % TILTS.length]} onOpen={setSelectedPost} />)}
            </div>
          ) : null}
          {visibleCount < filteredPosts.length ? (
            <div className="mt-5 flex justify-center">
              <button type="button" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)} className="a75-sticker rounded-xl bg-[#E2DCF2] px-5 py-2.5 text-[12px] font-extrabold text-[#16131F]">
                Load more ({visiblePosts.length}/{filteredPosts.length})
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {!isLoading && visiblePosts.length === 0 ? (
        <div className="mt-6 flex flex-col items-center gap-3 py-16 text-center">
          <div className="a75-sticker flex flex-col items-center gap-2 rounded-xl bg-[#E2DCF2] px-8 py-6 text-[#16131F]">
            {query || activeCategory !== 'All' ? <Search className="h-8 w-8" /> : <Bell className="h-8 w-8" />}
            <p className="text-[14px] font-extrabold">{query || activeCategory !== 'All' ? 'Nothing matches this filter' : 'No notices yet'}</p>
            <p className="text-[11px] font-medium opacity-70">{query || activeCategory !== 'All' ? 'Try another search or category.' : 'Tap refresh to check the CMR portal'}</p>
          </div>
        </div>
      ) : null}

      {selectedPost ? <CmrFeedDetail post={selectedPost} token={token} onClose={() => setSelectedPost(null)} /> : null}
    </section>
  )
}

export default CmrFeed
