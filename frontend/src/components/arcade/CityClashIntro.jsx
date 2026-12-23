import './cityClashIntro.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import useAppStore from '../../hooks/useAppStore'
import { cacheKey, readCache } from '../city/cityCache'
import { buildIntroCards, charminarHeadline } from './cityIntroCards'

const AUTO_SLIDE_MS = 3200

function Charminar() {
  return (
    <svg viewBox="0 0 120 150" className="cci-charminar" aria-hidden="true">
      <ellipse cx="60" cy="140" rx="56" ry="9" fill="#000" opacity=".35" />
      <g stroke="#3a2a5a" strokeWidth="1.4">
        <rect x="31" y="26" width="8" height="100" fill="#c9ab78" /><rect x="81" y="26" width="8" height="100" fill="#c9ab78" />
        <circle cx="35" cy="22" r="6" fill="#d9bd88" /><circle cx="85" cy="22" r="6" fill="#d9bd88" />
        <rect x="22" y="72" width="76" height="62" fill="#f1dfb8" /><rect x="22" y="60" width="76" height="13" fill="#e4cc9c" />
        <path d="M42 134 V100 Q60 74 78 100 V134 Z" fill="#5b3f7a" />
        <path d="M27 92 Q32 84 37 92 V104 H27Z M83 92 Q88 84 93 92 V104 H83Z" fill="#5b3f7a" />
        <g fill="#5b3f7a">
          {[28, 38, 48, 58, 68, 78, 88].map((x) => <rect key={x} x={x} y="63" width="5" height="7" rx="2.5" />)}
        </g>
        <rect x="12" y="18" width="12" height="118" fill="#f6e7c6" /><rect x="96" y="18" width="12" height="118" fill="#f6e7c6" />
        {[44, 70, 96].map((y) => (
          <g key={y} fill="#e4cc9c"><rect x="10" y={y} width="16" height="4" /><rect x="94" y={y} width="16" height="4" /></g>
        ))}
        <circle cx="18" cy="13" r="8" fill="#fff1d2" /><circle cx="102" cy="13" r="8" fill="#fff1d2" />
        <path d="M50 60 Q60 46 70 60Z" fill="#fff1d2" />
      </g>
      <g fill="#fff" opacity=".35"><rect x="14" y="20" width="3" height="114" /><rect x="98" y="20" width="3" height="114" /></g>
    </svg>
  )
}

function Walker() {
  return (
    <svg viewBox="0 0 70 120" className="cci-walker" aria-hidden="true">
      <ellipse cx="35" cy="112" rx="18" ry="5" fill="#000" opacity=".5" />
      <g className="cci-leg-l"><rect x="25" y="80" width="9" height="28" rx="4" fill="#1a1440" /></g>
      <g className="cci-leg-r"><rect x="37" y="80" width="9" height="28" rx="4" fill="#140f33" /></g>
      <path d="M20 50 Q35 40 50 50 L52 84 Q35 90 18 84Z" fill="#2a1a52" />
      <rect x="22" y="50" width="26" height="30" rx="8" fill="#3a2a6e" />
      <rect x="13" y="54" width="9" height="24" rx="4.5" fill="#2a1a52" /><rect x="48" y="54" width="9" height="24" rx="4.5" fill="#2a1a52" />
      <circle cx="35" cy="30" r="17" fill="#2a1a3a" />
      <path d="M16 24 Q35 6 54 24 L56 22 Q35 0 14 22Z" fill="#3a2a8a" />
      <path d="M18 30 Q35 22 52 30" stroke="#ffb36b" strokeWidth="2" fill="none" opacity=".8" />
    </svg>
  )
}

const MOTES = [
  { left: '20%', top: '58%', delay: '0s' },
  { left: '76%', top: '60%', delay: '-2s' },
  { left: '44%', top: '64%', delay: '-4s' },
  { left: '62%', top: '54%', delay: '-3s' },
  { left: '32%', top: '50%', delay: '-1s' },
]

/**
 * Cinematic City Clash intro for the mobile arcade feed: you walk toward a
 * glowing Charminar, with a carousel of nearby spots from the saved city state.
 */
function CityClashIntro({ game, onPlay, onBack }) {
  const { state: { session, user } } = useAppStore()
  const saved = useMemo(
    () => readCache(cacheKey(session?.collegeId || 'icfai', user?.rollNumber)),
    [session?.collegeId, user?.rollNumber],
  )
  const headline = charminarHeadline(saved, game.badge || 'New · Hyderabad')
  const cards = useMemo(() => buildIntroCards(saved), [saved])

  const railRef = useRef(null)
  const [active, setActive] = useState(0)
  const pausedRef = useRef(false)

  // Gentle auto-advance; stops for reduced motion and while the user is swiping.
  useEffect(() => {
    const rail = railRef.current
    if (!rail || cards.length < 2) return undefined
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined
    const timer = window.setInterval(() => {
      if (pausedRef.current) return
      const width = rail.firstElementChild?.getBoundingClientRect().width || rail.clientWidth
      const next = (Math.round(rail.scrollLeft / (width + 14)) + 1) % cards.length
      rail.scrollTo?.({ left: next * (width + 14), behavior: 'smooth' })
    }, AUTO_SLIDE_MS)
    return () => window.clearInterval(timer)
  }, [cards.length])

  const onRailScroll = () => {
    const rail = railRef.current
    if (!rail) return
    const width = rail.firstElementChild?.getBoundingClientRect().width || rail.clientWidth
    setActive(Math.min(cards.length - 1, Math.max(0, Math.round(rail.scrollLeft / (width + 14)))))
  }

  return (
    <div className="cci" data-testid="city-clash-intro">
      <div className="cci-sky" />
      <div className="cci-halo" />

      <button type="button" className="cci-back" onClick={onBack} aria-label="Back">←</button>

      <header className="cci-header">
        <span className="cci-chip cci-rise cci-d1">
          <span className="cci-dot" />
          {headline.text}
        </span>
        <h1 className="cci-title cci-rise cci-d2">{game.title}</h1>
        <p className="cci-lede cci-rise cci-d3">{game.description}</p>
      </header>

      <div className="cci-scene" aria-hidden="true">
        <svg className="cci-skyline cci-skyline-back" viewBox="0 0 380 80" preserveAspectRatio="none">
          <path d="M0 80 V50 H24 V36 H38 V54 H60 V30 H72 V22 H80 V30 H92 V56 H280 V34 H296 V18 H306 V40 H330 V28 H346 V48 H380 V80Z" fill="#3a1f6a" />
        </svg>
        <div className="cci-gym">
          <div className="cci-beam" />
          <div className="cci-ring" />
          <Charminar />
          {headline.ruled ? <span className="cci-crown">👑</span> : null}
        </div>
        <svg className="cci-skyline cci-skyline-front" viewBox="0 0 380 80" preserveAspectRatio="none">
          <path d="M0 80 V30 H30 V18 H44 V40 H70 V26 H84 V44 H110 V60 H270 V40 H292 V22 H306 V36 H336 V20 H352 V42 H380 V80Z" fill="#1a0f3a" />
        </svg>
        <div className="cci-ground" />
        <Walker />
        {MOTES.map((m) => <span key={m.left} className="cci-mote" style={{ left: m.left, top: m.top, animationDelay: m.delay }} />)}
      </div>

      <div className="cci-bottom">
        <div
          ref={railRef}
          className="cci-rail cci-rise cci-d4"
          onScroll={onRailScroll}
          onPointerDown={() => { pausedRef.current = true }}
          onPointerUp={() => { pausedRef.current = false }}
          onPointerCancel={() => { pausedRef.current = false }}
        >
          {cards.map((card) => (
            <article key={card.id} className="cci-card">
              <div className={`cci-icon cci-tone-${card.tone}`}>{card.icon}</div>
              <div className="cci-card-text">
                <b>{card.title}</b>
                <small>{card.sub}</small>
                <span className={`cci-status cci-tone-${card.tone}`}>{card.status}</span>
              </div>
            </article>
          ))}
        </div>
        <div className="cci-pager" aria-hidden="true">
          {cards.map((card, index) => <i key={card.id} className={index === active ? 'is-on' : ''} />)}
        </div>
        <button type="button" className="cci-cta cci-rise cci-d5" onClick={onPlay}>▶ Start exploring</button>
      </div>
    </div>
  )
}

export default CityClashIntro
