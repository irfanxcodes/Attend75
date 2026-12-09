// pdf.js-backed views for the notice sheet. Loaded with React.lazy.
import 'react-pdf/dist/Page/TextLayer.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Page } from 'react-pdf'
import { Crosshair, Minus, Plus } from 'lucide-react'
import { drawPage } from './pdfEngine'

const INK = '#16131F'

function useWidth(ref) {
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return width
}

/**
 * The real PDF page cropped around the student's row, pinned to the desk,
 * with a highlighter sweep over the row (option H).
 */
export function PaperSnippet({ pdf, location, onReady }) {
  const wrapRef = useRef(null)
  const canvasRef = useRef(null)
  const width = useWidth(wrapRef)
  const [mark, setMark] = useState(null)

  useEffect(() => {
    if (!pdf || !location || !width) return undefined
    let cancelled = false
    const { box } = location
    // Two rows above and below, a little margin either side, so the text
    // reads at a comfortable size.
    const padX = Math.max(12, box.width * 0.04)
    const context = box.height * 5.5
    const crop = { left: box.left - padX, width: box.width + padX * 2, top: box.top - context / 2 + box.height / 2, height: context }
    drawPage(pdf, location.pageNumber, canvasRef.current, width, crop)
      .then(({ scale, left, top }) => {
        if (cancelled) return
        setMark({ left: (box.left - left) * scale, top: (box.top - top) * scale, width: box.width * scale, height: box.height * scale })
        onReady?.()
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [pdf, location, width, onReady])

  return (
    <div ref={wrapRef} className="relative">
      <canvas ref={canvasRef} className="block w-full" aria-label={`Your row on page ${location.pageNumber} of the notice`} role="img" />
      {/* Soften the rows cut off at the crop edges */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-5 bg-gradient-to-b from-[#FFF7EA] to-transparent" />
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-[#FFF7EA] to-transparent" />
      {mark ? (
        <span
          aria-hidden="true"
          className="a75-highlighter pointer-events-none absolute rounded-[3px]"
          style={{ left: mark.left, top: mark.top, width: mark.width, height: mark.height }}
        />
      ) : null}
    </div>
  )
}

/** Page 1 as a big image, for scanned notices. */
export function PagePreview({ pdf, pageNumber = 1 }) {
  const wrapRef = useRef(null)
  const canvasRef = useRef(null)
  const width = useWidth(wrapRef)
  useEffect(() => {
    if (!pdf || !width) return
    drawPage(pdf, pageNumber, canvasRef.current, width).catch(() => {})
  }, [pdf, pageNumber, width])
  return (
    <div ref={wrapRef}>
      <canvas ref={canvasRef} className="block w-full" role="img" aria-label={`Page ${pageNumber} of the notice`} />
    </div>
  )
}

const ZOOMS = [1, 1.5, 2, 3]

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
}

/**
 * pdf.js reader: every page with a text layer, lazy-rendered near the
 * viewport, a floating pill with zoom, page counter and "Find me".
 */
export function PdfReader({ pdf, location, findRequest = 0 }) {
  const scrollRef = useRef(null)
  const pageRefs = useRef([])
  const width = useWidth(scrollRef)
  const [zoomIndex, setZoomIndex] = useState(0)
  const [visible, setVisible] = useState(() => new Set([1, 2]))
  const [current, setCurrent] = useState(1)
  const [aspect, setAspect] = useState(1.414)
  const pageWidth = Math.max(0, (width - 24) * ZOOMS[zoomIndex])
  const pages = useMemo(() => Array.from({ length: pdf.numPages }, (_, i) => i + 1), [pdf])
  const hitItems = useMemo(() => new Set(location?.itemIndices || []), [location])

  useEffect(() => {
    pdf.getPage(1).then((page) => {
      const v = page.getViewport({ scale: 1 })
      setAspect(v.height / v.width)
    }).catch(() => {})
  }, [pdf])

  // Render pages near the viewport.
  useEffect(() => {
    const root = scrollRef.current
    if (!root) return undefined
    const near = new IntersectionObserver((entries) => {
      setVisible((prev) => {
        const next = new Set(prev)
        entries.forEach((e) => { if (e.isIntersecting) next.add(Number(e.target.dataset.page)) })
        return next.size === prev.size ? prev : next
      })
    }, { root, rootMargin: '900px 0px' })
    pageRefs.current.forEach((el) => { if (el) near.observe(el) })
    return () => near.disconnect()
  }, [pages])

  // The current page is the one crossing the middle of the reader.
  const handleScroll = () => {
    const root = scrollRef.current
    if (!root) return
    const middle = root.scrollTop + root.clientHeight / 2
    const index = pageRefs.current.findIndex((el) => el && el.offsetTop + el.offsetHeight > middle)
    setCurrent(index < 0 ? pages.length : index + 1)
  }

  const findMe = () => {
    if (!location) return
    const pageEl = pageRefs.current[location.pageNumber - 1]
    const root = scrollRef.current
    if (!pageEl || !root) return
    setVisible((prev) => new Set(prev).add(location.pageNumber))
    const scale = pageWidth / location.pageWidth
    root.scrollTo({ top: pageEl.offsetTop + location.box.top * scale - root.clientHeight / 3, left: Math.max(0, location.box.left * scale - 12), behavior: 'smooth' })
    pageEl.classList.remove('a75-pdf-find')
    void pageEl.offsetWidth
    pageEl.classList.add('a75-pdf-find')
  }

  // "Find me" asked for from another tab: jump once the reader has a width.
  useEffect(() => {
    if (findRequest && pageWidth) {
      const timer = setTimeout(findMe, 250)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [findRequest, pageWidth]) // eslint-disable-line react-hooks/exhaustive-deps

  const textRenderer = ({ str, itemIndex, pageNumber }) => (
    location && pageNumber === location.pageNumber && hitItems.has(itemIndex)
      ? `<mark class="a75-pdf-hit">${escapeHtml(str)}</mark>`
      : escapeHtml(str)
  )

  return (
    <div className="relative h-full">
      <div ref={scrollRef} onScroll={handleScroll} className="h-full overflow-auto overscroll-contain bg-[#2A2448] px-3 pb-24 pt-3">
        {pages.map((n) => (
          <div
            key={n}
            ref={(el) => { pageRefs.current[n - 1] = el }}
            data-page={n}
            className="relative mx-auto mb-3 overflow-hidden rounded-md bg-white shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
            style={{ width: pageWidth || undefined, minHeight: pageWidth ? pageWidth * aspect : 300 }}
          >
            {pageWidth && visible.has(n) ? (
              <Page
                pdf={pdf}
                pageNumber={n}
                width={pageWidth}
                renderAnnotationLayer={false}
                customTextRenderer={textRenderer}
                loading={null}
              />
            ) : null}
          </div>
        ))}
      </div>

      {/* Floating pill: zoom, page counter, Find me */}
      <div
        className="absolute bottom-[calc(16px+env(safe-area-inset-bottom))] left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border-2 bg-white p-1 font-mono text-xs font-bold shadow-[3px_3px_0_#16131F]"
        style={{ borderColor: INK, color: INK }}
      >
        <button type="button" aria-label="Zoom out" disabled={zoomIndex === 0} onClick={() => setZoomIndex((z) => Math.max(0, z - 1))} className="a75-btn flex h-9 w-9 items-center justify-center rounded-full disabled:opacity-30">
          <Minus className="h-4 w-4" />
        </button>
        <span className="min-w-[3.5rem] rounded-full bg-[#FFE08A] px-2 py-2 text-center" aria-live="polite">{current} / {pdf.numPages}</span>
        <button type="button" aria-label="Zoom in" disabled={zoomIndex === ZOOMS.length - 1} onClick={() => setZoomIndex((z) => Math.min(ZOOMS.length - 1, z + 1))} className="a75-btn flex h-9 w-9 items-center justify-center rounded-full disabled:opacity-30">
          <Plus className="h-4 w-4" />
        </button>
        {location ? (
          <button type="button" onClick={findMe} className="a75-btn flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3" style={{ background: INK, color: '#fff' }}>
            <Crosshair className="h-3.5 w-3.5" /> Find me
          </button>
        ) : null}
      </div>
    </div>
  )
}
