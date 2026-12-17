import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { AnimatePresence, motion as Motion, useReducedMotion } from 'framer-motion'

const DRAG_THRESHOLD = 6
// Slight overshoot, like iOS 26's lens settling
const MOVE_EASE = 'cubic-bezier(0.32, 1.32, 0.48, 1)'
const MOVE_MS = 440

/**
 * Glass tab bar with an iOS 26 style "liquid" lens.
 *
 * The lens is moved with CSS transforms and the Web Animations API, so it runs
 * on the compositor and stays smooth while the next page is rendering (a JS
 * spring would freeze and then jump).
 *
 * - press: the lens lifts (grows, brightens)
 * - drag across the bar: the lens follows your finger
 * - release / tap: it glides to the tab with a stretch and a soft overshoot
 *
 * items: [{ label, to, icon, badge, onActivate, walkthrough }]
 *   onActivate replaces normal navigation for that tab.
 * layout: 'bottom' (phone bar, label on the active tab only) or 'top'
 *   (desktop bar sized to its tabs: every tab labelled from lg up, only the
 *   active one on tablets).
 */
function LiquidTabBar({ items, activeIndex, onNavigate, onSameTab, layout = 'bottom' }) {
  const isTop = layout === 'top'
  // Six or more phone tabs: icons only, so every tab keeps room for its icon
  const compact = !isTop && items.length > 5
  const barRef = useRef(null)
  const lensRef = useRef(null)
  const blobRef = useRef(null)
  const tabRefs = useRef([])
  const draggedRef = useRef(false)
  const pointerRef = useRef(null)
  const lastLeftRef = useRef(null)
  const reduceMotion = useReducedMotion()
  const [pressed, setPressed] = useState(false)
  const [hoverIndex, setHoverIndex] = useState(null)

  // Tab the user just picked; shown as active right away while the page loads
  const [pending, setPending] = useState({ index: null, from: activeIndex })
  const pendingIndex = pending.from === activeIndex ? pending.index : null
  const shownIndex = pendingIndex ?? activeIndex
  const shownRef = useRef(shownIndex)

  const rectOf = useCallback((index) => {
    const bar = barRef.current
    const el = tabRefs.current[index]
    if (!bar || !el) return null
    const b = bar.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    if (!r.width) return null
    return { left: r.left - b.left, width: r.width }
  }, [])

  const placeLens = useCallback((left, width, { animate = true } = {}) => {
    const lens = lensRef.current
    if (!lens) return
    const prev = lastLeftRef.current
    const smooth = animate && !reduceMotion && prev !== null
    lens.style.transition = smooth
      ? `transform ${MOVE_MS}ms ${MOVE_EASE}, width ${MOVE_MS}ms ${MOVE_EASE}`
      : 'none'
    lens.style.transform = `translate3d(${left}px, 0, 0)`
    lens.style.width = `${width}px`
    // Squash and stretch on the inner blob, scaled by how far it travels
    const distance = prev === null ? 0 : Math.abs(left - prev)
    if (smooth && distance > 8 && blobRef.current?.animate) {
      const k = Math.min(1, distance / 160)
      blobRef.current.animate(
        [
          { transform: 'scale(1, 1)' },
          { transform: `scale(${1 + 0.26 * k}, ${1 - 0.16 * k})`, offset: 0.35 },
          { transform: `scale(${1 - 0.04 * k}, ${1 + 0.04 * k})`, offset: 0.75 },
          { transform: 'scale(1, 1)' },
        ],
        { duration: MOVE_MS, easing: 'ease-out' },
      )
    }
    lastLeftRef.current = left
  }, [reduceMotion])

  const moveTo = useCallback((index, opts) => {
    const r = rectOf(index)
    if (r) placeLens(r.left, r.width, opts)
  }, [placeLens, rectOf])

  // Follow the shown tab. Tab widths come from flex-grow, so they are final
  // in the same frame; one late re-measure covers fonts/resizes.
  useLayoutEffect(() => {
    shownRef.current = shownIndex
    if (shownIndex < 0) return undefined
    moveTo(shownIndex, { animate: lastLeftRef.current !== null })
    const t = setTimeout(() => {
      if (!pointerRef.current) {
        const r = rectOf(shownRef.current)
        if (r && Math.abs(r.left - (lastLeftRef.current ?? r.left)) > 1) placeLens(r.left, r.width)
      }
    }, 260)
    return () => clearTimeout(t)
  }, [shownIndex, moveTo, placeLens, rectOf])

  // Re-place without animation only when the window itself changes size
  useEffect(() => {
    let last = window.innerWidth
    const onResize = () => {
      if (Math.abs(window.innerWidth - last) < 2) return
      last = window.innerWidth
      if (!pointerRef.current && shownRef.current >= 0) moveTo(shownRef.current, { animate: false })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [moveTo])

  // If a picked page never opens (e.g. a popup stopped it), fall back
  useEffect(() => {
    if (pendingIndex === null) return undefined
    const t = setTimeout(() => setPending({ index: null, from: activeIndex }), 2500)
    return () => clearTimeout(t)
  }, [pendingIndex, activeIndex])

  const pick = (index) => {
    if (!items[index]?.onActivate) setPending({ index, from: activeIndex })
  }

  const indexAt = (clientX) => {
    let best = 0
    let bestDist = Infinity
    tabRefs.current.forEach((el, i) => {
      if (!el) return
      const r = el.getBoundingClientRect()
      const d = Math.abs(clientX - (r.left + r.width / 2))
      if (d < bestDist) { bestDist = d; best = i }
    })
    return best
  }

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    pointerRef.current = { startX: e.clientX, id: e.pointerId }
    draggedRef.current = false
    setPressed(true)
    setHoverIndex(indexAt(e.clientX))
  }

  const onPointerMove = (e) => {
    const p = pointerRef.current
    if (!p || p.id !== e.pointerId) return
    if (!draggedRef.current && Math.abs(e.clientX - p.startX) > DRAG_THRESHOLD) {
      draggedRef.current = true
      barRef.current?.setPointerCapture?.(e.pointerId)
    }
    if (!draggedRef.current) return
    const bar = barRef.current.getBoundingClientRect()
    const width = lensRef.current?.offsetWidth || 90
    const left = Math.max(4, Math.min(bar.width - width - 4, e.clientX - bar.left - width / 2))
    // Finger drives the lens directly: no transition, no lag
    const lens = lensRef.current
    if (lens) {
      lens.style.transition = 'none'
      lens.style.transform = `translate3d(${left}px, 0, 0)`
      lastLeftRef.current = left
    }
    setHoverIndex(indexAt(e.clientX))
  }

  const finish = (e, cancelled = false) => {
    const p = pointerRef.current
    if (!p || p.id !== e.pointerId) return
    pointerRef.current = null
    setPressed(false)
    setHoverIndex(null)
    if (!draggedRef.current) return
    const i = indexAt(e.clientX)
    if (cancelled || i === shownRef.current) {
      moveTo(shownRef.current)
      if (!cancelled) onSameTab?.()
    } else {
      pick(i)
      onNavigate(i)
    }
    // swallow the click that follows a drag
    setTimeout(() => { draggedRef.current = false }, 0)
  }

  const handleClick = (e, index, item) => {
    if (draggedRef.current) { e.preventDefault(); return }
    if (index === shownRef.current) { e.preventDefault(); onSameTab?.(); return }
    if (item.onActivate) { e.preventDefault(); item.onActivate(); return }
    pick(index)
  }

  const lensVisible = shownIndex >= 0 || pressed

  return (
    <ul
      ref={barRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e)}
      onPointerCancel={(e) => finish(e, true)}
      className={isTop
        ? 'a75-glass relative flex h-[52px] touch-none select-none items-center rounded-full px-1.5'
        : 'a75-glass relative flex h-[60px] flex-1 touch-none select-none items-center rounded-full px-1.5'}
    >
      {/* the liquid lens: outer = position (compositor), inner = lift + stretch */}
      <span
        ref={lensRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-1.5 bottom-1.5 left-0 will-change-transform"
        style={{ opacity: lensVisible ? 1 : 0, transition: 'none' }}
      >
        <span className={`a75-lens-lift block h-full w-full ${pressed ? 'is-pressed' : ''}`}>
          <span ref={blobRef} className="a75-lens block h-full w-full rounded-full" data-pressed={pressed ? 'true' : 'false'} />
        </span>
      </span>

      {items.map((item, i) => {
        const active = i === shownIndex
        const highlighted = pressed ? i === hoverIndex : active
        const Icon = item.icon
        const content = isTop ? (
          <span className={`relative flex h-10 min-w-0 items-center justify-center gap-2 rounded-full transition-[transform,background-color] duration-200 ${active ? 'px-4' : 'px-3 hover:bg-white/[0.07] lg:px-4'} ${pressed && i === hoverIndex ? 'scale-[1.05]' : ''}`}>
            <Icon className={`h-[18px] w-[18px] shrink-0 transition-colors duration-150 ${highlighted ? 'text-[#FFE1D3]' : 'text-[#E6E1F5]'}`} strokeWidth={highlighted ? 2.2 : 1.9} />
            <span className={`whitespace-nowrap text-[13px] font-bold transition-colors duration-150 ${highlighted ? 'text-[#FFE4D8]' : 'text-[#E6E1F5]'} ${active ? '' : 'hidden lg:inline'}`}>{item.label}</span>
            {item.badge ? (
              <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#FF5B5B] px-1 font-mono text-[10px] font-bold leading-none text-white">
                {item.badge}
              </span>
            ) : null}
          </span>
        ) : (
          <span className={`relative flex h-12 min-w-0 items-center justify-center gap-1.5 transition-transform duration-200 ${compact ? 'px-2' : 'px-3'} ${pressed && i === hoverIndex ? 'scale-[1.08]' : ''}`}>
            <Icon className={`h-[22px] w-[22px] shrink-0 transition-colors duration-150 ${highlighted ? 'text-[#FFE1D3]' : 'text-[#F1ECFF]'}`} strokeWidth={highlighted ? 2.2 : 1.8} />
            <AnimatePresence initial={false}>
              {active && !compact ? (
                <Motion.span
                  key="label"
                  initial={{ opacity: 0, width: 0 }}
                  animate={{ opacity: 1, width: 'auto' }}
                  exit={{ opacity: 0, width: 0 }}
                  transition={{ duration: reduceMotion ? 0 : 0.2 }}
                  className="overflow-hidden whitespace-nowrap text-[13px] font-bold text-[#FFE4D8]"
                >
                  {item.label}
                </Motion.span>
              ) : null}
            </AnimatePresence>
            {item.badge ? (
              <span className="absolute right-1 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-[#1A1530] bg-[#FF5B5B] px-1 font-mono text-[10px] font-bold leading-none text-white">
                {item.badge}
              </span>
            ) : null}
          </span>
        )
        return (
          <li
            key={item.to}
            ref={(el) => { tabRefs.current[i] = el }}
            className={isTop ? 'relative flex min-w-0 justify-center' : `relative flex min-w-0 justify-center ${active && !compact ? 'flex-[1.9]' : 'flex-1'}`}
            data-walkthrough={item.walkthrough}
          >
            {item.onActivate ? (
              <button type="button" aria-label={item.label} aria-current={active ? 'page' : undefined} onClick={(e) => handleClick(e, i, item)} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#FF916C]">
                {content}
              </button>
            ) : (
              <NavLink to={item.to} aria-label={item.label} title={isTop ? item.label : undefined} aria-current={active ? 'page' : undefined} onClick={(e) => handleClick(e, i, item)} draggable={false} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#FF916C]">
                {content}
              </NavLink>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export default LiquidTabBar
