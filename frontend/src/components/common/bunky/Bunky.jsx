import { motion as Motion } from 'framer-motion'

const INK = '#16131F'

const FACES = {
  happy: { body: '#FF916C', mouth: 'M14 28 Q22 35 30 28' },
  wave: { body: '#FF916C', mouth: 'M14 28 Q22 35 30 28' },
  party: { body: '#4EF0A0', mouth: 'M13 26 Q22 38 31 26 Z' },
  worried: { body: '#FF8A8A', mouth: 'M15 32 Q22 26 29 32' },
}

/**
 * Bunky, the Attend75 mascot: a sticker-style blob with blinking eyes.
 * `mood` changes its colour and mouth; `hopKey` replays the landing squash
 * each time it moves.
 */
function Bunky({ mood = 'happy', hopKey = 0, size = 64 }) {
  const face = FACES[mood] || FACES.happy
  return (
    <div className="a75-bunky-bob" style={{ width: size, height: size }}>
      <Motion.div
        key={hopKey}
        initial={{ scaleX: 1.18, scaleY: 0.82 }}
        animate={{ scaleX: 1, scaleY: 1 }}
        transition={{ type: 'spring', stiffness: 500, damping: 12, delay: 0.32 }}
        style={{ transformOrigin: '50% 100%' }}
        className="relative h-full w-full"
      >
        <svg viewBox="0 0 44 44" width={size} height={size} aria-hidden="true">
          {/* shadow */}
          <rect x="4.5" y="5" width="38" height="37" rx="13" fill={INK} />
          {/* body */}
          <rect x="2" y="2" width="38" height="37" rx="13" fill={face.body} stroke={INK} strokeWidth="2.2" style={{ transition: 'fill 300ms ease' }} />
          {/* cheeks */}
          <circle cx="10" cy="25" r="2.6" fill="#FFFFFF" opacity="0.35" />
          <circle cx="32" cy="25" r="2.6" fill="#FFFFFF" opacity="0.35" />
          {/* eyes */}
          <g className="a75-bunky-blink" style={{ transformOrigin: '21px 17px' }}>
            <ellipse cx="15" cy="17" rx="2.6" ry="3.3" fill={INK} />
            <ellipse cx="27" cy="17" rx="2.6" ry="3.3" fill={INK} />
            <circle cx="15.9" cy="15.8" r="0.9" fill="#FFFFFF" />
            <circle cx="27.9" cy="15.8" r="0.9" fill="#FFFFFF" />
          </g>
          {/* mouth */}
          <path d={face.mouth} fill={mood === 'party' ? INK : 'none'} stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
          {/* "75" badge */}
          <text x="21" y="37.2" textAnchor="middle" fontFamily="JetBrains Mono, monospace" fontWeight="700" fontSize="6" fill={INK} opacity="0.55">75</text>
        </svg>
        {mood === 'wave' ? (
          <span aria-hidden="true" className="a75-bunky-wave absolute -right-3 top-3 text-xl">👋</span>
        ) : null}
      </Motion.div>
    </div>
  )
}

export default Bunky
