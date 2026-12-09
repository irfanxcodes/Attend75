import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import '@fontsource/doto/900.css'
import useInView from '../../hooks/useInView'

// One scene segment is SEGMENT px wide; the track holds two copies so the loop
// is seamless (it scrolls by half its width).
const SEGMENT = 400
const GROUND = 14
const GAP = 42
// Pipes in a segment: x position and the gap's centre height (from the top).
const PIPES = [
  { x: 80, center: 42 },
  { x: 220, center: 52 },
  { x: 350, center: 38 },
]
const STARS = [
  { x: 24, y: 10 }, { x: 70, y: 26 }, { x: 118, y: 8 }, { x: 175, y: 20 },
  { x: 250, y: 12 }, { x: 305, y: 30 }, { x: 360, y: 14 }, { x: 95, y: 40 },
]

function readBestScore() {
  try {
    return Number(window.localStorage.getItem('fb_best')) || 0
  } catch {
    return 0
  }
}

function Pipe({ x, center, height }) {
  const top = center - GAP / 2
  const bottomTop = center + GAP / 2
  const base = 'absolute w-[15px] bg-[linear-gradient(90deg,#3FBF7E,#6EE7A8)]'
  return (
    <>
      <i className={`${base} rounded-b-[3px] border-b-[3px] border-[#2A9561]`} style={{ left: x, top: 0, height: top }} />
      <i className={`${base} rounded-t-[3px] border-t-[3px] border-[#2A9561]`} style={{ left: x, top: bottomTop, height: height - bottomTop }} />
    </>
  )
}

/**
 * Arcade card as a tiny live Flappy Bird scene: starry sky, pipes and ground
 * scrolling past, the mascot flapping. Shows your real best score from the
 * game. The scene pauses when off screen and stays still when the phone asks
 * for reduced motion.
 */
function ArcadeBanner() {
  const navigate = useNavigate()
  const ref = useRef(null)
  const inView = useInView(ref)
  const [best] = useState(readBestScore)
  const playState = inView ? 'running' : 'paused'
  const playHeight = 104 - GROUND
  const copies = [0, 1]

  return (
    <button
      ref={ref}
      type="button"
      data-tour-pause=""
      onClick={() => navigate('/app/arcade')}
      aria-label="Open Arcade"
      className="a75-btn group relative block h-[104px] w-full overflow-hidden rounded-2xl border border-white/[0.12] bg-[linear-gradient(180deg,#2B2A6B_0%,#5A4A93_60%,#8A6AB0_100%)] text-left shadow-[0_10px_26px_rgba(20,16,44,0.3)]"
    >
      {/* Scrolling world: stars, pipes and ground */}
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 flex motion-safe:animate-arcade-scroll"
        style={{ width: SEGMENT * 2, animationPlayState: playState }}
      >
        {copies.map((copy) => (
          <span key={copy} className="relative block h-full" style={{ width: SEGMENT }}>
            {STARS.map((star) => (
              <i key={`${star.x}-${star.y}`} className="absolute h-0.5 w-0.5 rounded-full bg-white/70" style={{ left: star.x, top: star.y }} />
            ))}
            {PIPES.map((pipe) => (
              <Pipe key={pipe.x} x={pipe.x} center={pipe.center} height={playHeight} />
            ))}
            <i
              className="absolute inset-x-0 bottom-0 border-t-[3px] border-[#4A3626] bg-[repeating-linear-gradient(90deg,#6B4F3A_0_10px,#7C5D45_10px_20px)]"
              style={{ height: GROUND }}
            />
          </span>
        ))}
      </span>

      {/* Soft fade behind the text so it stays readable over passing pipes */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-[46%] bg-gradient-to-r from-[#2B2A6B]/80 to-transparent" />

      {/* Mascot */}
      <span aria-hidden="true" className="absolute left-[132px] top-[38px] motion-safe:animate-arcade-flap" style={{ animationPlayState: playState }}>
        <svg width="34" height="34" viewBox="0 0 64 64" fill="none">
          <rect x="12" y="14" width="42" height="42" rx="12" fill="rgba(0,0,0,0.28)" />
          <rect x="9" y="11" width="42" height="42" rx="12" fill="#FF916C" />
          <rect x="9" y="11" width="42" height="42" rx="12" stroke="#E07A58" strokeWidth="2.5" fill="none" />
          <circle cx="38" cy="28" r="9" fill="white" />
          <circle cx="40" cy="28" r="5" fill="#1D183E" />
        </svg>
      </span>

      <span className="absolute left-3.5 top-3">
        <span className="block font-['Doto'] text-[24px] font-black leading-none text-white [text-shadow:0_2px_0_rgba(0,0,0,0.3)]">ARCADE</span>
        <span className="mt-1 block text-[10px] font-semibold text-[#E6DEFF]">Quick games, one tap</span>
      </span>

      <span className="absolute right-3 top-3 rounded-full bg-[#FF916C] px-3.5 py-1.5 text-[11px] font-extrabold text-[#1D183E] shadow-[0_3px_0_#B8553A] transition-[transform,box-shadow] duration-100 group-active:translate-y-[2px] group-active:shadow-[0_1px_0_#B8553A]">
        ▶ PLAY
      </span>

      {best > 0 ? (
        <span className="absolute bottom-5 right-3 rounded-md bg-black/35 px-2 py-0.5 font-mono text-[9px] font-bold text-white">BEST {best}</span>
      ) : null}
    </button>
  )
}

export default ArcadeBanner
