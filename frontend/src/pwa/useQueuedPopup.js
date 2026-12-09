import { useCallback, useEffect, useRef, useState } from 'react'
import { releaseTurn, requestTurn } from './attentionQueue'

/**
 * Show a popup only when the attention queue gives it a turn.
 *
 * @param {string} name       unique popup name
 * @param {object} options
 * @param {boolean} options.enabled   false while the popup doesn't apply (already installed, dismissed...)
 * @param {number} options.priority   higher goes first
 * @param {number} options.delayMs    time in the app before asking for a turn
 * @param {boolean} [options.holds]   false for inline things that don't block other popups
 * @param {boolean} [options.counts]  false to stay out of the per-session cap
 * @returns {[boolean, () => void]}   [visible, close]
 */
export default function useQueuedPopup(name, { enabled, priority, delayMs = 0, holds = true, counts = true }) {
  const [visible, setVisible] = useState(false)
  const shownRef = useRef(false)

  useEffect(() => {
    if (!enabled || shownRef.current) return undefined
    let cancel = () => {}
    const id = window.setTimeout(() => {
      cancel = requestTurn(name, {
        priority,
        holds,
        counts,
        onGranted: () => {
          shownRef.current = true
          setVisible(true)
        },
      })
    }, delayMs)
    return () => {
      window.clearTimeout(id)
      if (!shownRef.current) cancel()
    }
  }, [name, enabled, priority, delayMs, holds, counts])

  // Unmounted while showing: free the turn.
  useEffect(() => () => { if (shownRef.current) releaseTurn(name) }, [name])

  const close = useCallback(() => {
    setVisible(false)
    releaseTurn(name)
  }, [name])

  // Stopped applying while showing (installed, logged out): hide it and free the turn.
  useEffect(() => {
    if (!enabled && shownRef.current) releaseTurn(name)
  }, [enabled, name])

  return [visible && enabled, close]
}
