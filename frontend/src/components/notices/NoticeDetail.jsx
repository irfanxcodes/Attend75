import '@fontsource/space-grotesk/700.css'
import '@fontsource/jetbrains-mono/500.css'
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion as Motion, useDragControls } from 'framer-motion'
import { Bookmark, ChevronDown, Crosshair, Download, ExternalLink, FileText, RotateCcw, Search, Share2, X } from 'lucide-react'
import { fetchNoticeDetail, getNoticePdfUrl } from '../../services/noticesApi'
import useAppStore from '../../hooks/useAppStore'
import MyRowCard from './MyRowCard'
import { findPersonalRows, findRowContext, looksLikeHeader, looksLikeStudentList, parseAsciiTables } from './personalRows'
import NoticeTable from './NoticeTable'
import { dueLabel, stickerColor } from './stickerUtils'
import { prettifyNoticeTitle } from './noticeTitle'
import usePdfDocument from './pdf/usePdfDocument'

const PaperSnippet = lazy(() => import('./pdf/NoticePdfViews').then((m) => ({ default: m.PaperSnippet })))
const PagePreview = lazy(() => import('./pdf/NoticePdfViews').then((m) => ({ default: m.PagePreview })))
const PdfReader = lazy(() => import('./pdf/NoticePdfViews').then((m) => ({ default: m.PdfReader })))

const INK = '#16131F'
const PAPER = '#FFF4E8'
const DESK = '#3A2E5F'
const PAPER_TIMEOUT_MS = 8000

const fmtShort = (date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).toUpperCase()

// ── Extracted text (Summary tab) ─────────────────────────────────────────────
function highlightLine(line, terms) {
  if (!terms.length) return line.trim()
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi')
  const parts = line.trim().split(regex)
  if (parts.length === 1) return line.trim()
  return parts.map((part, i) => (
    i % 2 === 1 ? <mark key={i} className="rounded bg-[#FFE08A] px-0.5 font-bold text-[#16131F]">{part}</mark> : part
  ))
}

function renderExtractedText(text, terms, person) {
  const blocks = []
  let current = { type: 'text', lines: [] }
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    const isTable = (trimmed.startsWith('+') && trimmed.endsWith('+')) || (trimmed.startsWith('|') && trimmed.endsWith('|'))
    const type = isTable ? 'table' : 'text'
    if (current.type !== type) {
      if (current.lines.length) blocks.push(current)
      current = { type, lines: [] }
    }
    if (isTable || trimmed) current.lines.push(line)
  }
  if (current.lines.length) blocks.push(current)

  // Continuation pages often repeat the table without its header row.
  let lastHeader = null
  return blocks.map((block, b) => {
    if (block.type === 'table') {
      const [table] = parseAsciiTables(block.lines.join('\n'))
      if (!table) return null
      let header = null
      let rows = table.rows
      if ((table.headerSeparated || rows.length === 1) && looksLikeHeader(rows[0])) {
        header = rows[0]
        rows = rows.slice(1)
        lastHeader = header
      } else if (lastHeader && lastHeader.length === rows[0].length) {
        header = lastHeader
      }
      if (!rows.length) return null
      return <NoticeTable key={b} header={header} rows={rows} rollNumber={person.rollNumber} name={person.name} />
    }
    return block.lines.map((line, i) => <p key={`${b}-${i}`}>{highlightLine(line, terms)}</p>)
  })
}

// ── Small pieces ─────────────────────────────────────────────────────────────
function Chip({ children, bg = '#FFFFFF' }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border-2 px-2 py-0.5 font-mono text-[10.5px] font-bold" style={{ borderColor: INK, background: bg }}>
      {children}
    </span>
  )
}

function Shimmer({ className = '' }) {
  return <div className={`animate-shimmer rounded-xl bg-[linear-gradient(90deg,rgba(22,19,31,0.07),rgba(22,19,31,0.16),rgba(22,19,31,0.07))] bg-[length:200%_100%] ${className}`} />
}

function LoadingBody() {
  return (
    <div className="space-y-3 pt-2" aria-label="Loading notice" role="status">
      <Shimmer className="h-40 rounded-2xl" />
      <Shimmer className="h-3 w-1/3" />
      <Shimmer className="h-20" />
      <Shimmer className="h-24" />
    </div>
  )
}

function StickerButton({ onClick, children, dark = false, className = '', ...props }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`a75-sticker flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold disabled:opacity-60 ${className}`}
      style={dark ? { background: INK, color: '#FFFFFF', boxShadow: '3px 3px 0 #FF916C' } : { background: '#FFFFFF', color: INK }}
      {...props}
    >
      {children}
    </button>
  )
}

/** The text-only version of the pinned paper, built from the extracted table. */
function TextPaper({ context }) {
  return (
    <div className="overflow-x-auto px-1 pb-1">
      <table className="w-full border-collapse font-mono text-[10.5px] text-[#222]">
        {context.header ? (
          <thead>
            <tr className="opacity-55">{context.header.map((h, i) => <th key={i} className="border-b border-[#ddd] px-1.5 py-1 text-left font-bold">{h}</th>)}</tr>
          </thead>
        ) : null}
        <tbody>
          {context.rows.map((row, r) => (
            <tr key={r} className={r === context.matchIndex ? 'relative' : ''}>
              {row.map((cell, c) => (
                <td key={c} className={`relative border-b border-[#eee] px-1.5 py-1 ${r === context.matchIndex ? 'font-bold' : ''}`}>
                  {r === context.matchIndex ? <span aria-hidden="true" className="a75-highlighter absolute inset-y-0.5 -left-px -right-px" /> : null}
                  <span className="relative">{cell}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── For you tab (pinned paper + highlighter) ─────────────────────────────────
function ForYouPanel({ personal, rowContext, pdfState, location, locating, rollNumber, fallbackName, color, missingFromList, onFindInPdf, onShowFullText }) {
  const [paperTimedOut, setPaperTimedOut] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setPaperTimedOut(true), PAPER_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [])

  if (missingFromList) {
    return (
      <div className="a75-rise space-y-3 pt-2">
        <div className="a75-sticker rounded-2xl bg-[#FFE08A] p-4">
          <span aria-hidden="true" className="text-2xl">🔍</span>
          <p className="mt-1 font-['Space_Grotesk'] text-lg font-bold">You&apos;re not in this list</p>
          <p className="mt-1 text-[13px] opacity-75">
            We searched {personal.rowCount} rows for <b className="font-mono">{rollNumber}</b>. It may be for another section, or the PDF lists you differently.
          </p>
          <div className="mt-3 flex gap-2">
            <StickerButton className="flex-1" onClick={onShowFullText}><Search className="h-4 w-4" /> Full list</StickerButton>
            <StickerButton className="flex-1" dark onClick={() => onFindInPdf(false)}><FileText className="h-4 w-4" /> Open PDF</StickerButton>
          </div>
        </div>
      </div>
    )
  }

  const first = personal.matches[0]
  const primary = first.fields.filter((f) => f.kind === 'primary').slice(0, 2)
  const usePdfPaper = pdfState.status === 'ready' && location
  const useTextPaper = !usePdfPaper && rowContext && (pdfState.status === 'error' || (pdfState.status === 'ready' && !locating) || paperTimedOut)
  const paperReady = usePdfPaper || useTextPaper
  // No PDF position and no table text to rebuild the row from: skip the desk.
  const pdfSettled = pdfState.status === 'error' || (pdfState.status === 'ready' && !locating)
  const noPaper = !paperReady && !rowContext && (pdfSettled || paperTimedOut)

  return (
    <div className="space-y-4 pt-2">
      {/* The desk */}
      {noPaper ? null : (
      <div className="relative overflow-hidden rounded-2xl border-2 px-3 pb-16 pt-6" style={{ borderColor: INK, background: DESK }}>
        {paperReady ? (
          <div className="a75-unfold relative rounded-[4px] bg-[#FFF7EA] px-2 pb-2 pt-4 shadow-[0_16px_30px_rgba(0,0,0,0.45)]">
            <span aria-hidden="true" className="a75-pin absolute -top-2.5 left-1/2 z-10 -ml-[11px] h-[22px] w-[22px] rounded-full border-2 bg-[#FF916C] shadow-[0_3px_0_rgba(0,0,0,0.3)]" style={{ borderColor: INK }} />
            {usePdfPaper ? (
              <Suspense fallback={<Shimmer className="h-40" />}>
                <PaperSnippet pdf={pdfState.pdf} location={location} />
              </Suspense>
            ) : (
              <TextPaper context={rowContext} />
            )}
            <p className="mt-1.5 text-left font-mono text-[9px] font-bold uppercase tracking-wider text-[#16131F]/45">
              {usePdfPaper ? `From the PDF · page ${location.pageNumber}` : 'From the notice text'}
            </p>
          </div>
        ) : (
          <div className="rounded-[4px] bg-[#FFF7EA]/90 p-3"><Shimmer className="h-36" /></div>
        )}

        {/* Sticky note with the answer */}
        <div
          className={`${paperReady ? 'a75-sticky' : ''} absolute bottom-3 right-3 max-w-[70%] border-2 bg-[#FFE08A] px-3 py-2 shadow-[3px_3px_0_#16131F]`}
          style={{ borderColor: INK }}
        >
          <p className="font-['Space_Grotesk'] text-[15px] font-bold leading-tight">That&apos;s you! 🎯</p>
          {primary.length ? (
            <p className="font-mono text-[13px] font-bold">{primary.map((f) => `${f.label} ${f.value}`).join(' · ')}</p>
          ) : null}
        </div>
      </div>
      )}

      {usePdfPaper ? (
        <StickerButton className="w-full" onClick={() => onFindInPdf(true)}><Crosshair className="h-4 w-4" /> Find me in the full PDF</StickerButton>
      ) : null}

      {/* Every detail of the matched row(s) */}
      <div className="space-y-3">
        {personal.matches.map((match, i) => (
          <MyRowCard key={i} match={match} index={i} color={color} fallbackName={fallbackName} fallbackRoll={rollNumber} />
        ))}
      </div>
    </div>
  )
}

// ── Summary tab ──────────────────────────────────────────────────────────────
function SummaryPanel({ detail, terms, person, pdfState, showFullText, setShowFullText, onReadPdf }) {
  const text = detail?.cleanedText || ''
  if (!text) {
    // Scanned notice: show page 1 instead of apologising.
    return (
      <div className="a75-rise space-y-3 pt-2">
        <button
          type="button"
          onClick={onReadPdf}
          aria-label="Open the PDF"
          className="a75-sticker relative block max-h-[55dvh] w-full overflow-hidden rounded-xl bg-white p-1.5 text-left"
        >
          {pdfState.status === 'ready' ? (
            <Suspense fallback={<Shimmer className="h-72" />}><PagePreview pdf={pdfState.pdf} /></Suspense>
          ) : pdfState.status === 'error' ? (
            <p className="p-6 text-center text-[13px] opacity-70">Couldn&apos;t load a preview.</p>
          ) : (
            <Shimmer className="h-72" />
          )}
          <span aria-hidden="true" className="absolute inset-x-0 bottom-0 flex h-20 items-end justify-center bg-gradient-to-t from-white to-transparent pb-3 text-xs font-bold">Tap to read all pages</span>
        </button>
        <p className="text-[13px] opacity-75">This notice is a scanned image, so we can&apos;t search it for your details yet.</p>
      </div>
    )
  }

  // Tables scroll and search on their own, so only long plain text collapses.
  const hasTable = /^\s*\|.*\|\s*$/m.test(text)
  const long = !hasTable && text.length > 700
  const expanded = showFullText || !long
  return (
    <div className="a75-rise space-y-4 pt-2">
      {detail.summary ? (
        <div className="a75-sticker rounded-2xl bg-white p-4">
          <p className="font-mono text-[10px] font-bold tracking-[0.14em] opacity-60">IN SHORT</p>
          <p className="mt-1.5 text-[14px] leading-relaxed">{detail.summary}</p>
        </div>
      ) : null}
      <div>
        <p className="mb-2 font-mono text-[10px] font-bold tracking-[0.14em] opacity-60">FULL TEXT</p>
        <div className={`relative space-y-2.5 text-[13px] leading-relaxed ${expanded ? '' : 'max-h-56 overflow-hidden'}`}>
          {renderExtractedText(text, terms, person)}
          {!expanded ? <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-20" style={{ background: `linear-gradient(transparent, ${PAPER})` }} /> : null}
        </div>
        {long ? (
          <button
            type="button"
            onClick={() => setShowFullText((v) => !v)}
            aria-expanded={expanded}
            className="a75-btn mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border-2 py-2.5 text-[12px] font-bold"
            style={{ borderColor: INK }}
          >
            {expanded ? 'Show less' : 'Show full text'}
            <ChevronDown className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </button>
        ) : null}
      </div>
    </div>
  )
}

// ── PDF tab ──────────────────────────────────────────────────────────────────
function PdfPanel({ pdfState, location, findRequest, url }) {
  if (pdfState.status === 'error') {
    const message = pdfState.errorStatus === 401
      ? 'Your session expired. Log in again to open this PDF.'
      : pdfState.errorStatus === 404
        ? 'This PDF is no longer on the college portal.'
        : 'The college portal didn’t send the PDF. It may be busy, so try again in a moment.'
    return (
      <div role="alert" className="flex h-full flex-col items-center justify-center gap-4 px-8 text-center">
        <span aria-hidden="true" className="text-4xl">📄</span>
        <p className="text-sm font-bold">{message}</p>
        <div className="flex gap-2">
          <StickerButton dark onClick={pdfState.retry}><RotateCcw className="h-4 w-4" /> Try again</StickerButton>
          <a href={url} target="_blank" rel="noopener noreferrer" className="a75-sticker flex items-center gap-2 rounded-xl bg-white px-3 py-2.5 text-sm font-bold">
            <ExternalLink className="h-4 w-4" /> Open in browser
          </a>
        </div>
      </div>
    )
  }
  if (pdfState.status !== 'ready') {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#2A2448]" role="status">
        <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-[#FF916C] border-t-transparent" />
        <p className="text-xs text-[#D8D4E7]">Getting the PDF from the portal…</p>
      </div>
    )
  }
  return (
    <Suspense fallback={<div className="h-full bg-[#2A2448]" />}>
      <PdfReader pdf={pdfState.pdf} location={location} findRequest={findRequest} />
    </Suspense>
  )
}

// ── The sheet ────────────────────────────────────────────────────────────────
function NoticeDetail({ notice, token, onClose, onBookmark }) {
  const { state: { user } } = useAppStore()
  const [open, setOpen] = useState(true)
  const [detail, setDetail] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [tab, setTab] = useState(null)
  const [direction, setDirection] = useState(1)
  const [showFullText, setShowFullText] = useState(false)
  const [findRequest, setFindRequest] = useState(0)
  const [bookmarked, setBookmarked] = useState(Boolean(notice.bookmarked))
  const [pdfWanted, setPdfWanted] = useState(false)
  const [location, setLocation] = useState(null)
  const [locating, setLocating] = useState(false)
  const panelRef = useRef(null)
  const dragControls = useDragControls()

  const pretty = useMemo(() => prettifyNoticeTitle(notice.title), [notice.title])
  const color = stickerColor(notice.category)
  const pdfUrl = getNoticePdfUrl(notice.noticeId, token)
  const rollNumber = (user.rollNumber || '').trim().toUpperCase()
  const fallbackName = user.portalName || user.name
  const terms = useMemo(() => {
    const list = []
    if (rollNumber) list.push(rollNumber)
    const name = (fallbackName || '').trim().toUpperCase()
    if (name.length > 3) list.push(name)
    return list
  }, [rollNumber, fallbackName])

  const personal = useMemo(
    () => findPersonalRows(detail?.cleanedText, { rollNumber: user.rollNumber, name: fallbackName }),
    [detail?.cleanedText, user.rollNumber, fallbackName],
  )
  const rowContext = useMemo(
    () => (personal.matches.length ? findRowContext(detail?.cleanedText, { rollNumber: user.rollNumber, name: fallbackName }) : null),
    [personal, detail?.cleanedText, user.rollNumber, fallbackName],
  )
  const hasMyRows = personal.matches.length > 0
  const missingFromList = !hasMyRows && personal.tableCount > 0 && Boolean(rollNumber) && looksLikeStudentList(notice.title)
  const isScanned = Boolean(detail) && !detail.cleanedText
  const showForYou = hasMyRows || missingFromList
  const tabs = useMemo(() => [...(showForYou ? [{ id: 'you', label: 'For you' }] : []), { id: 'summary', label: 'Summary' }, { id: 'pdf', label: 'PDF' }], [showForYou])
  const activeTab = tab || (showForYou ? 'you' : 'summary')

  // The PDF is needed for the pinned paper, the scanned preview, or the PDF tab.
  // Once wanted it stays wanted, so the loaded document isn't thrown away.
  const needsPdf = activeTab === 'pdf' || (Boolean(detail) && (hasMyRows || isScanned))
  useEffect(() => {
     
    if (needsPdf) setPdfWanted(true)
  }, [needsPdf])
  const pdfState = usePdfDocument({ noticeId: notice.noticeId, token, enabled: pdfWanted })

  // Find the student's row inside the PDF itself.
  useEffect(() => {
    if (pdfState.status !== 'ready' || !hasMyRows) return undefined
    let cancelled = false
    const byName = personal.matches[0].matchedBy === 'name'
    const searchTerms = byName ? [fallbackName] : [user.rollNumber]
     
    setLocating(true)
    import('./pdf/pdfEngine')
      .then((engine) => engine.locateRow(pdfState.pdf, searchTerms))
      .then((found) => { if (!cancelled) setLocation(found) })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLocating(false) })
    return () => { cancelled = true }
  }, [pdfState.status, pdfState.pdf, hasMyRows, personal, fallbackName, user.rollNumber])

  const loadDetail = useCallback(() => {
    setIsLoading(true)
    setLoadError(false)
    fetchNoticeDetail({ token, noticeId: notice.noticeId })
      .then((data) => {
        setDetail(data)
        if (typeof data?.bookmarked === 'boolean') setBookmarked(data.bookmarked)
      })
      .catch(() => setLoadError(true))
      .finally(() => setIsLoading(false))
  }, [token, notice.noticeId])

  useEffect(() => {
    // Opening a notice starts its request on purpose.
     
    loadDetail()
  }, [loadDetail])

  // Unmount once the exit animation ends, or after a short timeout if it
  // never does, so a stuck animation can't leave the backdrop over the app.
  const closedRef = useRef(false)
  const finishClose = useCallback(() => {
    if (closedRef.current) return
    closedRef.current = true
    onClose()
  }, [onClose])
  const close = useCallback(() => {
    setOpen(false)
    setTimeout(finishClose, 700)
  }, [finishClose])

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    const previous = document.activeElement
    const frame = requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }))
    const onKey = (event) => { if (event.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(frame)
      document.body.style.overflow = ''
      window.removeEventListener('keydown', onKey)
      previous?.focus?.({ preventScroll: true })
    }
  }, [close])

  const goTab = (id) => {
    const from = tabs.findIndex((t) => t.id === activeTab)
    const to = tabs.findIndex((t) => t.id === id)
    setDirection(to >= from ? 1 : -1)
    setTab(id)
  }
  const findInPdf = (jump) => {
    goTab('pdf')
    if (jump) setFindRequest((n) => n + 1)
  }
  const showFullTextTab = () => {
    setShowFullText(true)
    goTab('summary')
  }

  const handleSwipe = (_event, info) => {
    if (activeTab === 'pdf') return
    if (Math.abs(info.offset.x) < 70 || Math.abs(info.offset.x) < Math.abs(info.offset.y) * 1.5) return
    const index = tabs.findIndex((t) => t.id === activeTab)
    const next = tabs[index + (info.offset.x < 0 ? 1 : -1)]
    if (next) goTab(next.id)
  }

  const handleBookmark = () => {
    setBookmarked((v) => !v)
    onBookmark?.(notice.noticeId)
  }

  const handleShare = async () => {
    const shareData = { title: pretty.title, text: `${pretty.title} · Attend75`, url: `${window.location.origin}/notices` }
    try {
      if (navigator.share) await navigator.share(shareData)
      else await navigator.clipboard?.writeText(`${shareData.text} ${shareData.url}`)
    } catch { /* cancelled */ }
  }

  const downloadName = `${pretty.title.replace(/[^\w\s-]/g, '').trim() || 'notice'}.pdf`
  const blobUrl = useMemo(() => (pdfState.blob ? URL.createObjectURL(pdfState.blob) : null), [pdfState.blob])
  useEffect(() => () => { if (blobUrl) URL.revokeObjectURL(blobUrl) }, [blobUrl])

  const date = notice.portalDate ? new Date(notice.portalDate) : null
  const due = dueLabel(detail || notice)
  const chips = [
    pretty.program || pretty.semester ? [pretty.program, pretty.semester ? `SEM ${pretty.semester}` : null].filter(Boolean).join(' · ') : null,
    pretty.exam ? pretty.exam.toUpperCase() : null,
    pretty.date ? fmtShort(pretty.date) : date ? fmtShort(date) : null,
  ].filter(Boolean)

  const body = (() => {
    if (isLoading) return <LoadingBody />
    if (loadError) {
      return (
        <div className="flex flex-col items-center gap-3 py-12 text-center" role="alert">
          <p className="text-sm font-bold">Couldn&apos;t load this notice right now.</p>
          <StickerButton onClick={loadDetail}><RotateCcw className="h-4 w-4" /> Try again</StickerButton>
        </div>
      )
    }
    if (activeTab === 'you') {
      return (
        <ForYouPanel
          personal={personal}
          rowContext={rowContext}
          pdfState={pdfState}
          location={location}
          locating={locating}
          rollNumber={rollNumber}
          fallbackName={fallbackName}
          color={color}
          missingFromList={missingFromList}
          onFindInPdf={findInPdf}
          onShowFullText={showFullTextTab}
        />
      )
    }
    return (
      <SummaryPanel
        detail={detail}
        terms={terms}
        person={{ rollNumber: user.rollNumber, name: fallbackName }}
        pdfState={pdfState}
        showFullText={showFullText}
        setShowFullText={setShowFullText}
        onReadPdf={() => findInPdf(false)}
      />
    )
  })()

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence onExitComplete={finishClose}>
        {open ? (
          <Motion.div
            key="backdrop"
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-6"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
            onClick={close}
          >
            <Motion.div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="notice-title"
              tabIndex={-1}
              className="flex h-[calc(100dvh-max(12px,env(safe-area-inset-top)))] w-full max-w-2xl flex-col overflow-hidden rounded-t-[28px] border-2 border-b-0 outline-none sm:h-[88dvh] sm:rounded-[28px] sm:border-b-2"
              style={{ background: PAPER, borderColor: INK, color: INK }}
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%', transition: { duration: 0.24, ease: [0.4, 0, 1, 1] } }}
              transition={{ type: 'spring', stiffness: 360, damping: 36 }}
              drag="y"
              dragControls={dragControls}
              dragListener={false}
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.6 }}
              onDragEnd={(_e, info) => { if (info.offset.y > 120 || info.velocity.y > 600) close() }}
              onClick={(event) => event.stopPropagation()}
            >
              {/* Header (drag down here to close) */}
              <div className="shrink-0 touch-none px-4 pb-2" onPointerDown={(event) => dragControls.start(event)}>
                <span aria-hidden="true" className="mx-auto mb-2 mt-2.5 block h-1.5 w-12 rounded-full bg-[#16131F]/25" />
                <div className="flex items-start gap-2">
                  <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                    <Chip bg={color}>● {String(notice.category || 'General').toUpperCase()}</Chip>
                    {chips.map((c) => <Chip key={c}>{c}</Chip>)}
                    {due ? <Chip bg="#FFE08A">⏳ {due}</Chip> : null}
                  </div>
                  <button type="button" onClick={close} aria-label="Close notice" className="a75-sticker flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <h2 id="notice-title" className="mt-2.5 font-['Space_Grotesk'] text-[22px] font-bold leading-tight">{pretty.title}</h2>
                {pretty.changed ? <p className="mt-0.5 break-all font-mono text-[10px] opacity-45">{pretty.raw}</p> : null}

                {/* Tabs */}
                {!isLoading && !loadError ? (
                  <div role="tablist" aria-label="Notice sections" className="relative mt-3 flex rounded-xl border-2 bg-white p-0.5" style={{ borderColor: INK }}>
                    {/* One marker that slides with a CSS transform. A framer-motion
                        layoutId here stalled the sheet's exit animation after a tab
                        switch, leaving an invisible backdrop over the whole app. */}
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0.5 left-0.5 top-0.5 rounded-[9px] border-2 bg-[#FFE08A] transition-transform duration-300 ease-[cubic-bezier(0.34,1.4,0.64,1)] motion-reduce:transition-none"
                      style={{
                        borderColor: INK,
                        width: `calc((100% - 4px) / ${tabs.length})`,
                        transform: `translateX(${Math.max(0, tabs.findIndex((t) => t.id === activeTab)) * 100}%)`,
                      }}
                    />
                    {tabs.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={activeTab === t.id}
                        onClick={() => goTab(t.id)}
                        className="relative flex-1 rounded-[9px] py-2 text-[13px] font-bold"
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Body */}
              <div className="relative min-h-0 flex-1 border-t-2" style={{ borderColor: INK }}>
                <AnimatePresence initial={false} custom={direction} mode="popLayout">
                  <Motion.div
                    key={isLoading || loadError ? 'state' : activeTab}
                    custom={direction}
                    className={`absolute inset-0 ${activeTab === 'pdf' && !isLoading && !loadError ? '' : 'overflow-y-auto overscroll-contain px-4 pb-6'}`}
                    style={{ touchAction: 'pan-y' }}
                    variants={{
                      enter: (d) => ({ x: d * 40, opacity: 0 }),
                      center: { x: 0, opacity: 1 },
                      exit: (d) => ({ x: d * -40, opacity: 0 }),
                    }}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    onPanEnd={handleSwipe}
                    role={isLoading || loadError ? undefined : 'tabpanel'}
                  >
                    {activeTab === 'pdf' && !isLoading && !loadError
                      ? <PdfPanel pdfState={pdfState} location={location} findRequest={findRequest} url={pdfUrl} />
                      : body}
                  </Motion.div>
                </AnimatePresence>
              </div>

              {/* Footer */}
              <div className="flex shrink-0 gap-2 border-t-2 px-4 pb-[calc(14px+env(safe-area-inset-bottom))] pt-3" style={{ borderColor: INK }}>
                <StickerButton onClick={handleBookmark} aria-pressed={bookmarked} aria-label={bookmarked ? 'Remove from saved' : 'Save notice'} className="w-12 px-0" style={bookmarked ? { background: '#FFE08A' } : undefined}>
                  <Bookmark className={`h-4 w-4 ${bookmarked ? 'fill-current' : ''}`} />
                </StickerButton>
                <StickerButton onClick={handleShare} aria-label="Share notice" className="w-12 px-0"><Share2 className="h-4 w-4" /></StickerButton>
                {activeTab === 'pdf' ? (
                  blobUrl ? (
                    <a href={blobUrl} download={downloadName} className="a75-sticker flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold" style={{ background: INK, color: '#fff', boxShadow: '3px 3px 0 #FF916C' }}>
                      <Download className="h-4 w-4" /> Download PDF
                    </a>
                  ) : (
                    <StickerButton dark className="flex-1" disabled><Download className="h-4 w-4" /> Download PDF</StickerButton>
                  )
                ) : (
                  <StickerButton dark className="flex-1" onClick={() => findInPdf(false)}><FileText className="h-4 w-4" /> View PDF</StickerButton>
                )}
              </div>
            </Motion.div>
          </Motion.div>
        ) : null}
      </AnimatePresence>
    </MotionConfig>
  )
}

export default NoticeDetail
