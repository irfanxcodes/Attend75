/**
 * ChapterUpload: "Edit chapters" / "Add a chapter" page for a subject.
 * Lists the subject's lessons (start, delete with undo) and uploads a new chapter file.
 * Drawn in the same Study Deck or Notebook theme as the subject page.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AnimatePresence, MotionConfig, motion as Motion } from 'framer-motion'
import { ArrowRight, Check, ChevronLeft, Loader, RotateCcw, Search, Sparkles, Trash2, Undo2, Upload, X } from 'lucide-react'

import useAppStore from '../hooks/useAppStore'
import {
  uploadChapterPdf,
  getChapterStatus,
  getAvailableChapters,
  deleteChapter,
  restoreChapter,
} from '../services/lessonApi'
import ThemeFonts from '../components/subject/ThemeFonts'
import { THEME_STYLES, pickSubjectTheme, splitTitle } from '../components/subject/subjectTheme'

const POLL_INTERVAL_MS = 4000
const MAX_POLLS = 90
const ACCEPTED_EXTENSIONS = ['.pdf', '.docx', '.doc', '.pptx', '.ppt']
const ACCEPTED_MIME = '.pdf,.docx,.doc,.pptx,.ppt'
const UNDO_TIMEOUT_MS = 6000 // how long the undo toast stays visible

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Returns significant words (>2 chars) from a string, lowercased. */
function sigWords(text) {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 2)
  )
}

/**
 * Check whether a user-typed title matches one of the valid chapter titles
 * from the subject handout (case-insensitive, word-overlap).
 * Returns the matched title string, or null if no match.
 */
function findMatchingTitle(typed, validTitles) {
  if (!validTitles || validTitles.length === 0) return typed || null
  const typedLow = typed.toLowerCase().trim()
  if (!typedLow) return null
  const typedWords = sigWords(typed)

  // 1. Exact (case-insensitive)
  const exact = validTitles.find(t => t.toLowerCase().trim() === typedLow)
  if (exact) return exact

  // 2. Substring either way
  const sub = validTitles.find(t => {
    const tl = t.toLowerCase()
    return tl.includes(typedLow) || typedLow.includes(tl)
  })
  if (sub) return sub

  // 3. Word overlap — at least 1 significant word matches
  const overlap = validTitles.find(t => {
    const tWords = sigWords(t)
    for (const w of typedWords) {
      if (tWords.has(w)) return true
    }
    return false
  })
  return overlap || null
}

// ── Themed pieces ─────────────────────────────────────────────────────────────
// The page uses the same Study Deck or Notebook theme as its subject page.

const FRAME = 'relative -mx-4 -mt-3 min-h-dvh overflow-hidden pb-40 pt-safe sm:-mx-5 sm:-mt-4 md:mx-0 md:mt-0 md:rounded-[28px] md:pb-16'
const DECK_RULED = 'repeating-linear-gradient(transparent 0 27px, rgba(143,179,208,0.35) 27px 28px)'

function toKey(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64)
}

function fileKind(name = '') {
  const ext = name.split('.').pop().toLowerCase()
  if (ext === 'pdf') return 'PDF'
  if (ext === 'ppt' || ext === 'pptx') return 'PPT'
  if (ext === 'doc' || ext === 'docx') return 'DOC'
  return 'FILE'
}

function uploaderLabel(chapter) {
  if (chapter.is_own_upload) return 'by you'
  return chapter.uploaded_by_name ? `by ${chapter.uploaded_by_name}` : 'by a classmate'
}

function Page({ theme, children }) {
  const t = THEME_STYLES[theme]
  const isNb = theme === 'notebook'
  return (
    <MotionConfig reducedMotion="user">
      <ThemeFonts />
      <div
        data-theme={theme}
        className={`${FRAME} ${isNb ? '' : 'px-5'}`}
        style={{ backgroundColor: t.bg, color: t.text, backgroundImage: t.bgImage, backgroundPosition: isNb ? '0 14px' : undefined }}
      >
        {isNb && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-[46px] w-[1.5px] bg-[#E88686]/40" />}
        <div className={`relative mx-auto max-w-md ${isNb ? 'pl-[62px] pr-5' : ''}`}>{children}</div>
      </div>
    </MotionConfig>
  )
}

function Header({ theme, label, onBack }) {
  const t = THEME_STYLES[theme]
  if (theme === 'notebook') {
    return (
      <Motion.header initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="relative flex items-center py-4">
        <button type="button" aria-label="Back" onClick={onBack} className="absolute -left-[54px] grid h-9 w-9 place-items-center rounded-full active:scale-90 transition-transform">
          <ChevronLeft size={20} />
        </button>
        <span className="truncate text-[22px] font-bold text-[#5A564C]" style={{ fontFamily: t.hand }}>my notes / {label.toLowerCase()}</span>
      </Motion.header>
    )
  }
  return (
    <Motion.header initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between py-4">
      <button type="button" aria-label="Back" onClick={onBack} className="grid h-10 w-10 place-items-center rounded-full border border-[#F3EBDD]/25 active:scale-90 transition-transform">
        <ChevronLeft size={18} />
      </button>
      <span className="text-[17px] italic" style={{ fontFamily: t.serif }}>{label}</span>
      <span className="w-10" aria-hidden="true" />
    </Motion.header>
  )
}

function Hero({ theme, kicker, name, blurb }) {
  const t = THEME_STYLES[theme]
  const [lead, last] = splitTitle(name)
  const isNb = theme === 'notebook'
  return (
    <Motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}>
      {!isNb && <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#F3EBDD]/50" style={{ fontFamily: t.mono }}>{kicker}</p>}
      {isNb ? (
        <h1 className="mt-2 break-words text-[38px] font-semibold leading-[0.98] tracking-[-0.02em]" style={{ fontFamily: t.serif }}>
          {lead}{last && <><br /><em className="font-normal italic">{last}</em></>}
        </h1>
      ) : (
        <h1 className="mt-1 break-words text-[38px] leading-[1.02]" style={{ fontFamily: t.serif }}>
          {lead} {last && <em className="italic" style={{ color: t.accent }}>{last}</em>}
        </h1>
      )}
      {!blurb ? null : isNb
        ? <p className="mt-3 -rotate-1 text-[21px] font-semibold leading-tight" style={{ fontFamily: t.hand, color: t.accent }}>→ {blurb}</p>
        : <p className="mt-2 text-[13px] leading-relaxed text-[#F3EBDD]/65">{blurb}</p>}
    </Motion.div>
  )
}

// A surface for a block of content: paper card on the deck, ink-bordered box in the notebook.
function Panel({ theme, className = '', children, ...rest }) {
  const isNb = theme === 'notebook'
  return (
    <Motion.div
      {...rest}
      className={`relative overflow-hidden ${isNb ? 'rounded-2xl border-[1.5px] bg-white' : 'rounded-[18px] shadow-[0_2px_0_rgba(0,0,0,0.1),0_24px_40px_-22px_rgba(0,0,0,0.7)]'} ${className}`}
      style={isNb
        ? { borderColor: THEME_STYLES.notebook.ink, boxShadow: `3px 3px 0 ${THEME_STYLES.notebook.ink}`, color: THEME_STYLES.notebook.ink }
        : { backgroundColor: THEME_STYLES.deck.paper, color: THEME_STYLES.deck.ink }}
    >
      {children}
    </Motion.div>
  )
}

function StepLabel({ theme, n, children, done }) {
  const t = THEME_STYLES[theme]
  const isNb = theme === 'notebook'
  return (
    <div className="mb-2.5 mt-7 flex items-center gap-2.5">
      <span
        className={`grid h-6 w-6 flex-shrink-0 place-items-center text-[11px] font-bold ${isNb ? '-rotate-3 rounded-[5px] border-2' : 'rounded-full'}`}
        style={isNb
          ? { borderColor: t.ink, backgroundColor: done ? '#B6F09C' : 'transparent', fontFamily: t.mono }
          : { backgroundColor: done ? '#7FD6A2' : 'rgba(243,235,221,0.12)', color: done ? t.ink : t.text, fontFamily: t.mono }}
      >
        {done ? <Check size={13} strokeWidth={3} /> : n}
      </span>
      <span
        className={isNb ? 'text-[21px] font-bold leading-none' : 'text-[10.5px] font-semibold uppercase tracking-[0.12em]'}
        style={{ fontFamily: isNb ? t.hand : t.mono, color: isNb ? t.ink : 'rgba(243,235,221,0.7)' }}
      >
        {children}
      </span>
    </div>
  )
}

function LessonList({ theme, chapters, onStart, onDelete, deletingId }) {
  const t = THEME_STYLES[theme]
  const isNb = theme === 'notebook'
  return (
    <section className="mt-6">
      <p
        className={isNb ? 'text-[20px] font-bold' : 'mb-2.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#F2A65A]'}
        style={{ fontFamily: isNb ? t.hand : t.mono, color: isNb ? t.muted : undefined }}
      >
        {isNb ? `lessons already here (${chapters.length})` : `Lessons already here · ${chapters.length}`}
      </p>
      <Panel theme={theme} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className={isNb ? 'mt-2' : ''}>
        {!isNb && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-[46px] w-[1.5px] bg-[#e07070]/35" />}
        <ul>
          <AnimatePresence initial={false}>
            {chapters.map((ch, i) => (
              <Motion.li
                key={ch.upload_id}
                layout
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 30, height: 0, transition: { duration: 0.2 } }}
                className={`flex items-center gap-3 py-3 pr-3 ${isNb ? 'pl-3' : 'pl-[58px]'} ${i > 0 ? (isNb ? 'border-t border-[#23211C]/10' : 'border-t border-[#1B2A3A]/10') : ''}`}
              >
                {isNb ? (
                  <span aria-hidden="true" className="grid h-6 w-6 flex-shrink-0 -rotate-3 place-items-center rounded-[5px] border-2" style={{ borderColor: t.ink, backgroundColor: '#B6F09C' }}>
                    <Sparkles size={12} strokeWidth={2.5} />
                  </span>
                ) : (
                  <span aria-hidden="true" className="absolute left-3.5 text-[11px] font-semibold text-[#1B2A3A]/45" style={{ fontFamily: t.mono }}>{String(i + 1).padStart(2, '0')}</span>
                )}
                <span className="min-w-0 flex-1">
                  <span className={`line-clamp-2 block leading-snug ${isNb ? 'text-[15px] font-semibold' : 'text-[17px]'}`} style={{ fontFamily: t.serif }}>{ch.chapter_title}</span>
                  <span className="mt-0.5 block text-[11.5px] opacity-60">
                    {uploaderLabel(ch)}{ch.concept_count ? ` · ${ch.concept_count} concepts` : ''}
                  </span>
                </span>
                {ch.script_id && (
                  <Motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={() => onStart(ch)}
                    aria-label={`Start ${ch.chapter_title}`}
                    className="flex h-9 flex-shrink-0 items-center gap-1 rounded-full px-3.5 text-[12.5px] font-semibold"
                    style={{ backgroundColor: isNb ? t.ink : THEME_STYLES.deck.ink, color: isNb ? t.paper : THEME_STYLES.deck.paper }}
                  >
                    Start <ArrowRight size={13} />
                  </Motion.button>
                )}
                {ch.is_own_upload && (
                  <button
                    type="button"
                    onClick={() => onDelete(ch)}
                    disabled={deletingId === ch.upload_id}
                    aria-label={`Delete ${ch.chapter_title}`}
                    className="grid h-9 w-9 flex-shrink-0 place-items-center rounded-full opacity-55 transition hover:bg-[#C4532D]/10 hover:text-[#C4532D] hover:opacity-100 disabled:opacity-30"
                  >
                    {deletingId === ch.upload_id ? <Loader size={15} className="animate-spin" /> : <Trash2 size={15} />}
                  </button>
                )}
              </Motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </Panel>
    </section>
  )
}

const SEARCH_FROM = 7 // show a search box once the list gets long

function ChapterChooser({ theme, titles, selected, open, onOpen, onSelect }) {
  const t = THEME_STYLES[theme]
  const isNb = theme === 'notebook'
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shown = q ? titles.filter(x => x.toLowerCase().includes(q)) : titles
  const isSel = (x) => selected.toLowerCase().trim() === x.toLowerCase().trim()

  if (!open && selected) {
    return (
      <Panel theme={theme} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-3 px-4 py-3.5">
        <span className="min-w-0 flex-1">
          <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] opacity-55" style={{ fontFamily: t.mono }}>Chapter</span>
          <span className={`mt-0.5 block leading-snug ${isNb ? 'text-[16px] font-semibold' : 'text-[19px]'}`} style={{ fontFamily: t.serif }}>{selected}</span>
        </span>
        <button type="button" onClick={onOpen} className="flex-shrink-0 text-[13px] font-semibold underline underline-offset-4" style={{ color: isNb ? t.accent : '#C4532D' }}>
          Change
        </button>
      </Panel>
    )
  }

  return (
    <Panel theme={theme} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      {titles.length >= SEARCH_FROM && (
        <div className={`flex items-center gap-2 border-b px-4 py-2.5 ${isNb ? 'border-[#23211C]/10' : 'border-[#1B2A3A]/10'}`}>
          <Search size={15} className="flex-shrink-0 opacity-50" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={`Search ${titles.length} chapters`}
            aria-label="Search chapters"
            className="w-full bg-transparent py-1 text-[14px] placeholder:opacity-50 focus:outline-none"
          />
        </div>
      )}
      <div role="radiogroup" aria-label="Chapter" className="max-h-[340px] overflow-y-auto overscroll-contain py-1">
        {shown.length === 0 && <p className="px-4 py-5 text-center text-[13px] opacity-60">No chapter matches “{query}”.</p>}
        {shown.map((x) => {
          const on = isSel(x)
          return (
            <button
              key={x}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onSelect(x)}
              className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors"
              style={{ backgroundColor: on ? (isNb ? '#FFE066' : 'rgba(242,208,90,0.45)') : 'transparent' }}
            >
              <span
                aria-hidden="true"
                className={`mt-[3px] grid h-[18px] w-[18px] flex-shrink-0 place-items-center border-[1.5px] ${isNb ? 'rounded-[4px]' : 'rounded-full'}`}
                style={{ borderColor: 'currentColor', backgroundColor: on ? (isNb ? t.ink : THEME_STYLES.deck.ink) : 'transparent', color: on ? undefined : 'rgba(0,0,0,0.35)' }}
              >
                {on && <Check size={11} strokeWidth={3.5} color={isNb ? '#FFE066' : THEME_STYLES.deck.paper} />}
              </span>
              <span className={`text-[14px] leading-snug ${on ? 'font-semibold' : ''}`}>{x}</span>
            </button>
          )
        })}
      </div>
    </Panel>
  )
}

function FileDrop({ theme, file, onChange }) {
  const t = THEME_STYLES[theme]
  const isNb = theme === 'notebook'
  return (
    <label className="block cursor-pointer">
      <input type="file" accept={ACCEPTED_MIME} className="hidden" onChange={onChange} aria-label="Choose chapter file" />
      <Panel
        theme={theme}
        whileTap={{ scale: 0.985 }}
        className="px-4 py-4"
      >
        {!isNb && !file && <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ backgroundImage: DECK_RULED, backgroundPosition: '0 10px' }} />}
        <AnimatePresence mode="wait" initial={false}>
          {file ? (
            <Motion.div key="file" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="relative flex items-center gap-3">
              <span
                className="grid h-12 w-10 flex-shrink-0 place-items-center rounded-md text-[10px] font-bold tracking-wide"
                style={{ backgroundColor: isNb ? '#FFE066' : THEME_STYLES.deck.ink, color: isNb ? t.ink : THEME_STYLES.deck.paper, fontFamily: t.mono }}
              >
                {fileKind(file.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold">{file.name}</span>
                <span className="block text-[12px] opacity-60">{(file.size / 1024 / 1024).toFixed(1)} MB</span>
              </span>
              <span className="flex-shrink-0 text-[13px] font-semibold underline underline-offset-4" style={{ color: isNb ? t.accent : '#C4532D' }}>Change</span>
            </Motion.div>
          ) : (
            <Motion.div key="empty" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="relative flex items-center gap-3">
              <span
                className="grid h-12 w-12 flex-shrink-0 place-items-center rounded-xl border-[1.5px] border-dashed"
                style={{ borderColor: 'currentColor', opacity: 0.7 }}
              >
                <Upload size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block leading-tight ${isNb ? 'text-[16px] font-semibold' : 'text-[19px]'}`} style={{ fontFamily: t.serif }}>Choose your slides or notes</span>
                <span className="mt-0.5 block text-[11.5px] opacity-60" style={{ fontFamily: t.mono }}>PDF · PPTX · DOCX · up to 20MB</span>
              </span>
            </Motion.div>
          )}
        </AnimatePresence>
      </Panel>
    </label>
  )
}

function UndoToast({ theme, message, onUndo, onDismiss }) {
  const isNb = theme === 'notebook'
  return (
    <Motion.div
      role="status"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      className="fixed inset-x-4 bottom-[calc(104px+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl px-4 py-3 text-sm shadow-xl md:bottom-6"
      style={isNb
        ? { backgroundColor: THEME_STYLES.notebook.ink, color: THEME_STYLES.notebook.paper }
        : { backgroundColor: THEME_STYLES.deck.paper, color: THEME_STYLES.deck.ink }}
    >
      <span className="min-w-0 flex-1 truncate">{message}</span>
      <button type="button" onClick={onUndo} className="flex items-center gap-1.5 font-semibold" style={{ color: isNb ? '#FFE066' : '#C4532D' }}>
        <Undo2 size={14} /> Undo
      </button>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="opacity-60 hover:opacity-100">
        <X size={15} />
      </button>
    </Motion.div>
  )
}

// Real stages reported by GET /studyme/chapters/.../status.
const STAGES = ['Uploaded', 'Reading the file and finding concepts', 'Lesson ready']

function StatusView({ theme, status, error, subjectName, onBack, onRetry }) {
  const t = THEME_STYLES[theme]
  const isNb = theme === 'notebook'
  const s = status.upload_status
  const isDuplicate = s === 'duplicate'
  const isReady = s === 'ready' || s === 'ready_low_coverage'
  const isFailed = s === 'failed'
  const doneCount = isReady || isDuplicate ? 3 : 1
  const title = isFailed ? 'That didn’t work' : isDuplicate ? 'Already have this file' : isReady ? 'Lesson ready' : 'Building your lesson'
  const note = isFailed
    ? (error || 'Processing failed. Please try again.')
    : isDuplicate
      ? 'Someone uploaded the same file before, so we’re opening that lesson. No need to wait.'
      : isReady
        ? 'Opening it now…'
        : s === 'pending'
          ? 'Queued. It starts in a moment.'
          : 'You can leave this page. The lesson shows up on the subject page when it’s done.'

  const steps = (
    <ol className="mt-5 space-y-3">
      {STAGES.map((label, i) => {
        const done = !isFailed && i < doneCount
        const active = !isFailed && i === doneCount
        return (
          <Motion.li
            key={label}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: done || active ? 1 : 0.45, x: 0 }}
            transition={{ delay: 0.15 + i * 0.1 }}
            className="flex items-center gap-3"
          >
            <span
              className={`grid h-6 w-6 flex-shrink-0 place-items-center border-2 ${isNb ? '-rotate-3 rounded-[5px]' : 'rounded-full'}`}
              style={{ borderColor: isNb ? t.ink : THEME_STYLES.deck.ink, backgroundColor: done ? (isNb ? '#B6F09C' : '#7FD6A2') : 'transparent' }}
            >
              {done ? <Check size={13} strokeWidth={3} /> : active ? <Loader size={12} className="animate-spin" /> : null}
            </span>
            <span className={`text-[14px] ${active ? 'font-semibold' : ''}`}>{label}</span>
          </Motion.li>
        )
      })}
    </ol>
  )

  return (
    <Page theme={theme}>
      <Header theme={theme} label="New lesson" onBack={onBack} />
      <Hero theme={theme} kicker="New lesson" name={subjectName} blurb={isNb ? title.toLowerCase() : null} />
      <Panel theme={theme} initial={{ opacity: 0, y: 30, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 240, damping: 24, delay: 0.1 }} className="mt-6 px-5 py-5">
        <div role="status" aria-live="polite">
          {!isNb && <p className={`text-[26px] leading-tight`} style={{ fontFamily: t.serif }}>{title}</p>}
          <p className={`text-[13px] leading-relaxed ${isNb ? '' : 'mt-1'} ${isFailed ? 'font-medium text-[#C4532D]' : 'opacity-70'}`}>{note}</p>
        </div>
        {!isFailed && steps}
        {isFailed && (
          <Motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onRetry}
            className="mt-5 flex h-11 items-center gap-2 rounded-full px-5 text-[14px] font-semibold"
            style={{ backgroundColor: isNb ? t.ink : THEME_STYLES.deck.ink, color: isNb ? t.paper : THEME_STYLES.deck.paper }}
          >
            <RotateCcw size={14} /> Try again
          </Motion.button>
        )}
      </Panel>
    </Page>
  )
}

// ── Main ──────────────────────────────────────────────────────────────────────

export default function ChapterUpload() {
  const { subjectId } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { state: appState } = useAppStore()
  const token = appState.session?.token
  const theme = pickSubjectTheme(subjectId)
  const tokens = THEME_STYLES[theme]
  const isNb = theme === 'notebook'
  const subjectName = appState.attendance?.subjects?.find(s =>
    (s.shortName || s.id || '').toLowerCase() === String(subjectId).toLowerCase()
  )?.name || String(subjectId).toUpperCase()

  const urlChapterKey   = searchParams.get('chapterKey')   || ''
  const urlChapterTitle = searchParams.get('chapterTitle') || ''
  const isMasterUpload  = searchParams.get('masterUpload') === 'true'
  const validTitles = (() => {
    try { return JSON.parse(searchParams.get('validTitles') || '[]') }
    catch { return [] }
  })()

  const [chapterKey,   setChapterKey]   = useState(urlChapterKey)
  const [chapterTitle, setChapterTitle] = useState(urlChapterTitle)
  const [titleError,   setTitleError]   = useState(null)
  const [file,         setFile]         = useState(null)
  const [available,    setAvailable]    = useState([])
  const [uploading,    setUploading]    = useState(false)
  const [status,       setStatus]       = useState(null)
  const [error,        setError]        = useState(null)
  const [deletingId,   setDeletingId]   = useState(null)
  const [undoEntry,    setUndoEntry]    = useState(null) // { chapter, timeoutId }
  const [pickerOpen,   setPickerOpen]   = useState(!urlChapterTitle)

  const pollRef   = useRef(null)
  const pollCount = useRef(0)

  const loadChapters = useCallback(() => {
    if (!token || !subjectId) return
    getAvailableChapters({ token, subjectId })
      .then(chapters =>
        setAvailable(
          urlChapterKey
            ? chapters.filter(ch => ch.chapter_key === urlChapterKey)
            : chapters
        )
      )
      .catch(() => {})
  }, [token, subjectId, urlChapterKey])

  useEffect(() => { loadChapters() }, [loadChapters])
  useEffect(() => () => clearInterval(pollRef.current), [])

  // ── Delete with undo ────────────────────────────────────────────────────

  const handleDelete = async (chapter) => {
    setDeletingId(chapter.upload_id)
    try {
      await deleteChapter({ token, uploadId: chapter.upload_id })
      // Optimistically remove from list
      setAvailable(prev => prev.filter(c => c.upload_id !== chapter.upload_id))

      // Show undo toast
      const timeoutId = setTimeout(() => {
        setUndoEntry(null)
      }, UNDO_TIMEOUT_MS)

      setUndoEntry({ chapter, timeoutId })
    } catch (err) {
      setError(err.message)
    } finally {
      setDeletingId(null)
    }
  }

  const handleUndo = async () => {
    if (!undoEntry) return
    clearTimeout(undoEntry.timeoutId)
    const { chapter } = undoEntry
    setUndoEntry(null)
    try {
      await restoreChapter({ token, uploadId: chapter.upload_id })
      // Re-add to list at the front
      setAvailable(prev => [chapter, ...prev])
    } catch {
      setError('Could not undo deletion. Please refresh the page.')
    }
  }

  const dismissUndo = () => {
    if (!undoEntry) return
    clearTimeout(undoEntry.timeoutId)
    setUndoEntry(null)
  }

  // ── Upload flow ─────────────────────────────────────────────────────────

  const startPolling = useCallback((key) => {
    pollCount.current = 0
    pollRef.current = setInterval(async () => {
      pollCount.current++
      try {
        const s = await getChapterStatus({ token, subjectId, chapterKey: key })
        setStatus(s)
        if (['ready', 'ready_low_coverage'].includes(s.upload_status)) {
          clearInterval(pollRef.current)
          if (s.script_id) setTimeout(() => navigate(`/app/study/${subjectId}/${s.script_id}/workspace`), 1500)
        } else if (s.upload_status === 'failed') {
          clearInterval(pollRef.current)
          setError(s.error_message || 'Processing failed. Please try again.')
          setUploading(false)
        } else if (pollCount.current >= MAX_POLLS) {
          clearInterval(pollRef.current)
          setError('Processing is taking longer than expected. Please check back later.')
          setUploading(false)
        }
      } catch { /* keep polling on network hiccup */ }
    }, POLL_INTERVAL_MS)
  }, [token, subjectId, navigate])

  const handleFileChange = (e) => {
    const f = e.target.files?.[0]
    if (!f) return
    const ext = '.' + f.name.split('.').pop().toLowerCase()
    if (!ACCEPTED_EXTENSIONS.includes(ext)) { setError('Only PDF, DOCX, PPTX files are accepted'); return }
    if (f.size > 20 * 1024 * 1024)          { setError('File too large. Maximum 20MB.'); return }

    setError(null)
    setFile(f)
    if (!chapterKey && !urlChapterKey)
      setChapterKey(f.name.replace(/\.[^/.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 64))
  }

  const handleUpload = async () => {
    let matched = null

    if (!isMasterUpload) {
      // Per-chapter: chapter name is required and must match
      if (!chapterTitle.trim()) {
        setTitleError('Please select a chapter before uploading.')
        return
      }
      matched = findMatchingTitle(chapterTitle, validTitles)
      if (validTitles.length > 0 && !matched) {
        setTitleError(
          `"${chapterTitle}" doesn't match any chapter in this subject. ` +
          `Please select from the list below.`
        )
        return
      }
    }

    if (!file || !chapterKey.trim()) { setError('Please select a file'); return }

    // For master upload: use the file name as the chapter key/title if none provided
    const finalChapterKey   = chapterKey.trim() ||
      file.name.replace(/\.[^/.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 64)
    const finalChapterTitle = isMasterUpload
      ? (chapterTitle.trim() || file.name.replace(/\.[^/.]+$/, ''))
      : (matched || chapterTitle).trim()

    setError(null); setTitleError(null); setUploading(true)
    try {
      const result = await uploadChapterPdf({
        token, subjectId,
        chapterKey: finalChapterKey,
        chapterTitle: finalChapterTitle,
        skipFilenameCheck: true,
        file,
      })
      if (result.already_processed && result.script_id) {
        setStatus({ upload_status: 'duplicate', script_id: result.script_id })
        setUploading(false)
        setTimeout(() => navigate(`/app/study/${subjectId}/${result.script_id}/workspace`), 2000)
        return
      }
      setStatus({ upload_status: 'pending', chapter_key: finalChapterKey })
      startPolling(finalChapterKey)
    } catch (err) {
      const msg = err.message || ''
      setError(msg)
      setUploading(false)
    }
  }

  const goBack = () => navigate(-1)

  if (status) {
    return (
      <StatusView
        theme={theme}
        status={status}
        error={error}
        subjectName={subjectName}
        onBack={goBack}
        onRetry={() => { setStatus(null); setError(null) }}
      />
    )
  }

  const hasPicker = !isMasterUpload && validTitles.length > 0
  const chapterChosen = isMasterUpload || Boolean(chapterTitle.trim())
  const canUpload = Boolean(file) && chapterChosen && !uploading
  const ctaLabel = uploading
    ? 'Uploading…'
    : !chapterChosen
      ? 'Pick a chapter first'
      : !file
        ? 'Choose a file to continue'
        : 'Build the lesson'
  const isEditing = !isMasterUpload && !urlChapterTitle
  const headerLabel = isMasterUpload ? 'Whole unit' : isEditing ? 'Edit chapters' : 'Add a chapter'
  const blurb = isMasterUpload
    ? (isNb ? 'one file for the whole unit' : 'Have one PDF, PPTX or DOCX for the whole unit? Upload it and AI builds one lesson from it. Any filename works.')
    : (isNb ? 'add slides or notes, get a lesson' : 'Upload your slides or notes for a chapter and AI turns them into an interactive lesson. Any filename works.')

  const selectChapter = (t) => {
    setChapterTitle(t)
    setTitleError(null)
    setError(null)
    setPickerOpen(false)
    if (!urlChapterKey) setChapterKey(toKey(t))
  }

  return (
    <Page theme={theme}>
      <Header theme={theme} label={headerLabel} onBack={goBack} />
      <Hero theme={theme} kicker={headerLabel} name={subjectName} blurb={blurb} />

      {available.length > 0 && (
        <LessonList
          theme={theme}
          chapters={available}
          onStart={(ch) => navigate(`/app/study/${subjectId}/${ch.script_id}/workspace`)}
          onDelete={handleDelete}
          deletingId={deletingId}
        />
      )}

      {!isMasterUpload && (
        <>
          <StepLabel theme={theme} n={1} done={chapterChosen && !pickerOpen}>
            {isNb ? 'which chapter?' : 'Which chapter'}
          </StepLabel>
          {hasPicker ? (
            <ChapterChooser
              theme={theme}
              titles={validTitles}
              selected={chapterTitle}
              open={pickerOpen || !chapterTitle}
              onOpen={() => setPickerOpen(true)}
              onSelect={selectChapter}
            />
          ) : (
            <Panel theme={theme} className="px-4 py-1">
              <input
                type="text"
                value={chapterTitle}
                onChange={e => {
                  setChapterTitle(e.target.value)
                  setTitleError(null)
                  setError(null)
                  if (!urlChapterKey) setChapterKey(toKey(e.target.value))
                }}
                placeholder="Chapter name"
                aria-label="Chapter name"
                className="w-full bg-transparent py-3 text-[15px] placeholder:opacity-50 focus:outline-none"
              />
            </Panel>
          )}
          {titleError && <p className="mt-2 text-[12.5px] leading-relaxed" style={{ color: tokens.error }}>{titleError}</p>}
        </>
      )}

      <StepLabel theme={theme} n={isMasterUpload ? 1 : 2} done={Boolean(file)}>
        {isNb ? 'your file' : 'Your file'}
      </StepLabel>
      <FileDrop theme={theme} file={file} onChange={handleFileChange} />

      {isMasterUpload && (
        <>
          <StepLabel theme={theme} n={2} done={Boolean(chapterTitle.trim())}>
            {isNb ? 'give it a name (optional)' : 'Name it (optional)'}
          </StepLabel>
          <Panel theme={theme} className="px-4 py-1">
            <input
              type="text"
              value={chapterTitle}
              onChange={e => {
                setChapterTitle(e.target.value)
                setError(null)
                if (!urlChapterKey) setChapterKey(toKey(e.target.value))
              }}
              placeholder={file ? file.name.replace(/\.[^/.]+$/, '') : 'e.g. Unit 2 slides'}
              aria-label="Lesson name"
              className="w-full bg-transparent py-3 text-[15px] placeholder:opacity-50 focus:outline-none"
            />
          </Panel>
        </>
      )}

      {error && <p className="mt-4 text-[12.5px] leading-relaxed" style={{ color: tokens.error }}>{error}</p>}

      <div className="mt-8">
        <Motion.button
          type="button"
          onClick={handleUpload}
          disabled={!canUpload}
          whileTap={canUpload ? { scale: 0.98 } : undefined}
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 24, delay: 0.3 }}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold shadow-[0_4px_0_rgba(0,0,0,0.25)] transition-colors"
          style={canUpload || uploading
            ? { backgroundColor: tokens.buttonBg, color: tokens.buttonText }
            : { backgroundColor: isNb ? '#E9E4D8' : '#2A4058', color: isNb ? '#8F887A' : 'rgba(243,235,221,0.55)', boxShadow: 'none' }}
        >
          {uploading ? <Loader size={16} className="animate-spin" /> : canUpload ? <Sparkles size={16} /> : null}
          {ctaLabel}
        </Motion.button>
      </div>

      <AnimatePresence>
        {undoEntry && (
          <UndoToast
            key="undo-toast"
            theme={theme}
            message={`“${undoEntry.chapter.chapter_title}” removed`}
            onUndo={handleUndo}
            onDismiss={dismissUndo}
          />
        )}
      </AnimatePresence>
    </Page>
  )
}
