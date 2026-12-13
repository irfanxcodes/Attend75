import { useCallback, useMemo, useState, useEffect } from 'react'
import {
  Bell,
  ChevronDown,
  ChevronUp,
  FileText,
  Image as ImageIcon,
  RefreshCw,
  Search,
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
const URL_PATTERN = /(https?:\/\/[^\s]+)/g
const CATEGORY_COLORS = {
  Notification: '#FFE073',
  Circular: '#8EC5FF',
  Achievements: '#7CF0B8',
  Events: '#FF9D7A',
  'Campus News': '#C4B0FF',
  'Class Notes': '#83E1D0',
  'Question Papers': '#FF9CA8',
  General: '#D8D4E7',
}

function initials(value) {
  const words = String(value || '').trim().split(/\s+/).filter(Boolean)
  if (!words.length) return 'CMR'
  return words.slice(0, 2).map((word) => word[0]).join('').toUpperCase()
}

function categoryColor(category) {
  return CATEGORY_COLORS[category] || CATEGORY_COLORS.General
}

function TextWithLinks({ text }) {
  const chunks = String(text || '').split(URL_PATTERN)
  return chunks.map((chunk, index) => {
    if (!/^https?:\/\//i.test(chunk)) return <span key={`${chunk}-${index}`}>{chunk}</span>
    const cleanUrl = chunk.replace(/[),.;]+$/, '')
    const suffix = chunk.slice(cleanUrl.length)
    return (
      <span key={`${chunk}-${index}`}>
        <a
          href={cleanUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-[#9EB2FF] underline decoration-[#9EB2FF]/40 underline-offset-2"
        >
          {cleanUrl}
        </a>
        {suffix}
      </span>
    )
  })
}

function FeedSkeleton() {
  return (
    <div className="space-y-3" aria-label="Loading CMR feed">
      {[0, 1, 2].map((item) => (
        <div key={item} className="rounded-2xl border border-white/[0.07] bg-white/[0.045] p-4">
          <div className="flex gap-3">
            <div className="h-10 w-10 animate-pulse rounded-full bg-white/10" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-32 animate-pulse rounded bg-white/10" />
              <div className="h-2.5 w-20 animate-pulse rounded bg-white/[0.07]" />
            </div>
          </div>
          <div className="mt-4 h-16 animate-pulse rounded-xl bg-white/[0.07]" />
        </div>
      ))}
    </div>
  )
}

function FeedPost({ post, token }) {
  const [expanded, setExpanded] = useState(false)
  const color = categoryColor(post.category)
  const canCollapse = post.body.length > 260
  const images = Array.isArray(post.images) ? post.images : []
  const documents = Array.isArray(post.documents) ? post.documents : []
  const media = Array.isArray(post.media) ? post.media : []

  return (
    <article className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#3A3555] shadow-[0_12px_30px_rgba(12,8,28,0.16)]">
      <div className="p-3.5 sm:p-4">
        <div className="flex items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-['Space_Grotesk'] text-[11px] font-bold text-[#211B35]"
            style={{ backgroundColor: color }}
            aria-hidden="true"
          >
            {initials(post.author)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2 className="truncate font-['Space_Grotesk'] text-sm font-bold text-white sm:text-base">{post.author}</h2>
              <span
                className="rounded-full px-2 py-0.5 text-[8px] font-extrabold uppercase tracking-[0.12em] text-[#211B35]"
                style={{ backgroundColor: color }}
              >
                {post.category}
              </span>
            </div>
            <p className="mt-0.5 text-[10px] text-[#9F9AB5]">{post.timeLabel}</p>
          </div>
        </div>

        <div className={`mt-3 whitespace-pre-wrap text-[12px] leading-5 text-[#E3DEED] sm:text-[13px] ${!expanded && canCollapse ? 'max-h-[100px] overflow-hidden' : ''}`}>
          <TextWithLinks text={post.body} />
        </div>
        {canCollapse ? (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-bold text-[#FFAA8D]"
          >
            {expanded ? <><ChevronUp className="h-3 w-3" /> Show less</> : <><ChevronDown className="h-3 w-3" /> Read more</>}
          </button>
        ) : null}
      </div>

      {images.length > 0 ? (
        <div className={`grid gap-1 border-y border-white/[0.07] bg-[#242039] p-1 ${images.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {images.map((image, index) => (
            <a
              key={image.url}
              href={image.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`block overflow-hidden rounded-lg bg-black/20 ${images.length === 3 && index === 0 ? 'col-span-2' : ''}`}
            >
              <img
                src={image.url}
                alt={image.name || 'CMR feed attachment'}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="max-h-[420px] w-full object-contain"
              />
            </a>
          ))}
        </div>
      ) : null}

      {media.map((item) => (
        item.type === 'video' ? (
          <video key={item.url} controls preload="metadata" className="w-full border-y border-white/[0.07] bg-black" src={item.url} />
        ) : (
          <audio key={item.url} controls preload="metadata" className="mx-3 mb-3 w-[calc(100%-24px)]" src={item.url} />
        )
      ))}

      {documents.length > 0 ? (
        <div className="space-y-2 border-t border-white/[0.07] px-3.5 py-3 sm:px-4">
          {documents.map((document) => (
            <a
              key={document.hash}
              href={getCmrFeedDocumentUrl({ token, documentHash: document.hash })}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.055] px-3 py-2.5 text-xs font-semibold text-[#E7E2F0] transition hover:border-[#8CA7FF]/40 hover:bg-white/[0.09]"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#8CA7FF]/15 text-[#AFC0FF]">
                <FileText className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 truncate">{document.name}</span>
              <span className="shrink-0 text-[9px] font-bold uppercase tracking-wider text-[#9F9AB5]">Open</span>
            </a>
          ))}
        </div>
      ) : null}
    </article>
  )
}

function CmrFeed() {
  const navigate = useNavigate()
  const {
    state: { session },
    actions,
  } = useAppStore()
  const token = session.token
  const [posts, setPosts] = useState([])
  const [categories, setCategories] = useState([])
  const [activeCategory, setActiveCategory] = useState('All')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [error, setError] = useState('')

  const loadFeed = useCallback(async (forceRefresh = false) => {
    if (!token) return
    forceRefresh ? setIsRefreshing(true) : setIsLoading(true)
    setError('')
    try {
      const data = await fetchCmrFeed({ token, forceRefresh })
      setPosts(Array.isArray(data.posts) ? data.posts : [])
      setCategories(Array.isArray(data.categories) ? data.categories : [])
      setVisibleCount(PAGE_SIZE)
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

  useEffect(() => {
    void loadFeed(false)
  }, [loadFeed])

  const filteredPosts = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    return posts.filter((post) => {
      if (activeCategory !== 'All' && post.category !== activeCategory) return false
      if (!normalizedQuery) return true
      return `${post.author} ${post.category} ${post.body}`.toLowerCase().includes(normalizedQuery)
    })
  }, [activeCategory, posts, query])

  const visiblePosts = filteredPosts.slice(0, visibleCount)
  const selectCategory = (category) => {
    setActiveCategory(category)
    setVisibleCount(PAGE_SIZE)
  }

  return (
    <section className="space-y-3 pb-4">
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFE073]/15 text-[#FFE073]">
            <Bell className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="font-['Space_Grotesk'] text-2xl font-bold text-[#F7F4FF] sm:text-3xl">CMR Feed</h1>
            <p className="text-[10px] text-[#AFA9C2] sm:text-xs">Circulars, announcements and campus updates</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => { setSearchOpen((value) => !value); setQuery(''); setVisibleCount(PAGE_SIZE) }}
            className="a75-press flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 text-[#D8D4E7] hover:bg-white/10"
            aria-label={searchOpen ? 'Close feed search' : 'Search CMR feed'}
          >
            {searchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => loadFeed(true)}
            disabled={isRefreshing}
            className="a75-press flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 text-[#D8D4E7] hover:bg-white/10 disabled:opacity-50"
            aria-label="Refresh CMR feed"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {searchOpen ? (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8F89A5]" aria-hidden="true" />
          <input
            autoFocus
            value={query}
            onChange={(event) => { setQuery(event.target.value); setVisibleCount(PAGE_SIZE) }}
            placeholder="Search announcements…"
            className="w-full rounded-xl border border-white/15 bg-white/[0.065] py-2.5 pl-9 pr-3 text-xs text-white outline-none placeholder:text-[#8F89A5] focus:border-[#FFE073]/45"
          />
        </div>
      ) : null}

      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
        {['All', ...categories].map((category) => {
          const active = category === activeCategory
          return (
            <button
              key={category}
              type="button"
              onClick={() => selectCategory(category)}
              aria-pressed={active}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-[10px] font-bold transition ${active ? 'border-transparent text-[#211B35]' : 'border-white/12 bg-white/[0.05] text-[#C9C4D7] hover:bg-white/10'}`}
              style={active ? { backgroundColor: category === 'All' ? '#FFE073' : categoryColor(category) } : undefined}
            >
              {category}
            </button>
          )
        })}
      </div>

      {error ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#FF5B5B]/35 bg-[#FF5B5B]/10 px-3 py-2 text-xs text-[#FFD4D4]">
          <span>{error}</span>
          <button type="button" onClick={() => loadFeed(true)} className="shrink-0 font-bold text-white underline">Retry</button>
        </div>
      ) : null}

      {isLoading ? <FeedSkeleton /> : null}

      {!isLoading && visiblePosts.length > 0 ? (
        <div className="space-y-3">
          {visiblePosts.map((post) => <FeedPost key={post.id} post={post} token={token} />)}
          {visibleCount < filteredPosts.length ? (
            <button
              type="button"
              onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
              className="a75-press w-full rounded-xl border border-white/12 bg-white/[0.055] py-3 text-xs font-bold text-[#E1DCEB] hover:bg-white/10"
            >
              Load more ({visiblePosts.length}/{filteredPosts.length})
            </button>
          ) : null}
        </div>
      ) : null}

      {!isLoading && visiblePosts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.035] px-5 py-10 text-center">
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.06] text-[#9F9AB5]">
            {query || activeCategory !== 'All' ? <Search className="h-5 w-5" /> : <ImageIcon className="h-5 w-5" />}
          </span>
          <p className="mt-3 font-['Space_Grotesk'] text-base font-bold text-white">
            {query || activeCategory !== 'All' ? 'No matching posts' : 'No feed posts yet'}
          </p>
          <p className="mt-1 text-xs text-[#A9A4BD]">
            {query || activeCategory !== 'All' ? 'Try another search or category.' : 'New CMR portal updates will appear here.'}
          </p>
        </div>
      ) : null}
    </section>
  )
}

export default CmrFeed
