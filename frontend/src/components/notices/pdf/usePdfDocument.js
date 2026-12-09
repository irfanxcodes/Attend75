import { useEffect, useState } from 'react'
import { fetchNoticePdf } from '../../../services/noticesApi'

/**
 * Download a notice PDF and open it with pdf.js, only once `enabled`.
 * pdf.js itself is imported on demand. Keep `enabled` true once set:
 * turning it off destroys the loaded document.
 * @returns {{ status: 'idle'|'loading'|'ready'|'error', pdf: object|null, blob: Blob|null, errorStatus: number|null, retry: () => void }}
 */
export default function usePdfDocument({ noticeId, token, enabled }) {
  const [state, setState] = useState({ status: 'idle', pdf: null, blob: null, errorStatus: null })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    let doc = null
    // Starting a download resets the request state on purpose.
     
    setState((s) => (s.status === 'ready' ? s : { status: 'loading', pdf: null, blob: null, errorStatus: null }))
    Promise.all([fetchNoticePdf({ noticeId, token, signal: controller.signal }), import('./pdfEngine')])
      .then(async ([blob, engine]) => {
        doc = await engine.loadPdf(blob)
        if (controller.signal.aborted) { doc.destroy(); return }
        setState({ status: 'ready', pdf: doc, blob, errorStatus: null })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        setState({ status: 'error', pdf: null, blob: null, errorStatus: error?.status || null })
      })
    return () => {
      controller.abort()
      if (doc) doc.destroy()
    }
  }, [noticeId, token, enabled, attempt])

  return { ...state, retry: () => setAttempt((n) => n + 1) }
}
