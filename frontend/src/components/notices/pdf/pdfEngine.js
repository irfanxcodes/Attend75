// pdf.js helpers for notices. Imported lazily (dynamic import) so the
// notices list never loads pdf.js until a PDF is actually needed.
import { pdfjs } from 'react-pdf'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { normalizeId } from '../personalRows'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const MAX_SEARCH_PAGES = 40

export async function loadPdf(blob) {
  const data = new Uint8Array(await blob.arrayBuffer())
  return pdfjs.getDocument({ data }).promise
}

function itemBox(item, viewport) {
  const [, , c, d, e, f] = item.transform
  const height = item.height || Math.hypot(c, d) || 8
  const [x, y] = viewport.convertToViewportPoint(e, f)
  return { left: x, top: y - height, width: item.width || 0, height, baseline: f, size: height }
}

/**
 * Find the student's row in the PDF's text: the page, the text items that
 * sit on the same line as their roll number (or name), and that line's box
 * in page units at scale 1, top-left origin.
 * @returns {Promise<{ pageNumber: number, itemIndices: number[], box: {left:number, top:number, width:number, height:number}, pageWidth: number, pageHeight: number } | null>}
 */
export async function locateRow(pdf, terms) {
  const targets = terms.map(normalizeId).filter((t) => t.length >= 5)
  if (!targets.length) return null
  const pages = Math.min(pdf.numPages, MAX_SEARCH_PAGES)
  for (let pageNumber = 1; pageNumber <= pages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber)
    const viewport = page.getViewport({ scale: 1 })
    const { items } = await page.getTextContent()
    const hitIndex = items.findIndex((item) => {
      const text = normalizeId(item.str)
      return text && targets.some((t) => text.includes(t))
    })
    if (hitIndex < 0) continue
    const hit = itemBox(items[hitIndex], viewport)
    const tolerance = hit.size * 0.6
    const itemIndices = []
    let left = Infinity
    let right = -Infinity
    items.forEach((item, index) => {
      if (!item.str || !item.str.trim()) return
      const box = itemBox(item, viewport)
      if (Math.abs(box.baseline - hit.baseline) > tolerance) return
      itemIndices.push(index)
      left = Math.min(left, box.left)
      right = Math.max(right, box.left + box.width)
    })
    const padX = 4
    return {
      pageNumber,
      itemIndices,
      box: {
        left: Math.max(0, left - padX),
        top: hit.top - hit.size * 0.25,
        width: Math.min(viewport.width, right + padX) - Math.max(0, left - padX),
        height: hit.size * 1.5,
      },
      pageWidth: viewport.width,
      pageHeight: viewport.height,
    }
  }
  return null
}

/**
 * Draw part of a page onto `canvas` at `cssWidth` pixels wide.
 * `crop` is { left, top, width, height } in page units (scale 1); omit it
 * for the whole page. Returns the scale and crop origin used, so callers
 * can position overlays.
 */
export async function drawPage(pdf, pageNumber, canvas, cssWidth, crop = null) {
  const page = await pdf.getPage(pageNumber)
  const base = page.getViewport({ scale: 1 })
  const left = crop ? Math.max(0, crop.left ?? 0) : 0
  const top = crop ? Math.max(0, crop.top) : 0
  const width = crop ? Math.min(base.width - left, crop.width ?? base.width) : base.width
  const height = crop ? Math.min(base.height - top, crop.height) : base.height
  const scale = cssWidth / width
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  // Render only the cropped region: shift the viewport instead of drawing
  // the whole page, so zoomed crops stay cheap.
  const viewport = page.getViewport({ scale: scale * ratio, offsetX: -left * scale * ratio, offsetY: -top * scale * ratio })
  canvas.width = Math.ceil(width * scale * ratio)
  canvas.height = Math.ceil(height * scale * ratio)
  canvas.style.width = `${cssWidth}px`
  canvas.style.height = `${height * scale}px`
  await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise
  return { scale, left, top }
}
