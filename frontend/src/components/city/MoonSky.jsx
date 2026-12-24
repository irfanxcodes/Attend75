import { useId } from 'react'
import { seeded } from './cityTheme'

// Puffs (cx, cy, r) for two cloud shapes in a 200 × 100 box: a bumpy row along
// the bottom with bigger puffs on top.
const CLOUDS = [
  [[34, 67, 19], [67, 66, 20], [100, 68, 18], [133, 65, 21], [166, 67, 19], [68, 46, 28], [114, 38, 32], [151, 56, 20]],
  [[36, 68, 18], [70, 65, 21], [104, 67, 19], [138, 66, 20], [168, 69, 17], [74, 44, 30], [120, 42, 29], [92, 30, 22]],
]
const HIGHLIGHTS = [[[100, 20, 11], [58, 36, 8]], [[94, 18, 10], [64, 32, 8]]]

function Cloud({ shape }) {
  const clip = useId()
  const puffs = CLOUDS[shape]
  const circles = (list, dx = 0, dy = 0, k = 1) =>
    list.map(([x, y, r], i) => <circle key={i} cx={x + dx} cy={y + dy} r={r * k} />)
  return (
    <svg viewBox="0 0 200 100" className="cc-cloud__art" aria-hidden="true">
      <defs>
        <clipPath id={clip}>{circles(puffs)}</clipPath>
      </defs>
      <g className="cc-cloud__shade">{circles(puffs)}</g>
      <g className="cc-cloud__main" clipPath={`url(#${clip})`}>{circles(puffs, -2.4, -10, 0.95)}</g>
      <g className="cc-cloud__hi" clipPath={`url(#${clip})`}>{circles(HIGHLIGHTS[shape])}</g>
    </svg>
  )
}

// [shape, top %, left %, width px, seconds to cross, opacity]
const CLOUD_PLAN = [
  [0, 21, 58, 150, 150, 0.92],
  [1, 30, -6, 170, 190, 0.8],
  [0, 64, 52, 130, 170, 0.55],
]

const STARS = Array.from({ length: 30 }, (_, i) => ({
  left: seeded(i, 1) * 100,
  top: 9 + seeded(i, 2) * 21,
  size: 1.5 + seeded(i, 3) * 2,
  delay: seeded(i, 4) * 2.4,
  opacity: 0.35 + seeded(i, 5) * 0.65,
}))

const FIREFLIES = [[22, 44], [78, 36], [15, 72], [54, 56], [86, 82], [38, 30], [64, 76]]

/**
 * The Moonlit Quest sky: stars and a moon near the top, purple clouds drifting
 * across and fireflies floating over the city. It sits above the map but
 * below the pins, so it never covers a spot. Purely decorative.
 */
export default function MoonSky() {
  return (
    <div className="cc-sky__inner" aria-hidden="true">
      {STARS.map((star, i) => (
        <span
          key={i}
          className="cc-star"
          style={{
            left: `${star.left}%`,
            top: `${star.top}%`,
            width: star.size,
            height: star.size,
            opacity: star.opacity,
            animationDelay: `${star.delay}s`,
          }}
        />
      ))}
      <span className="cc-moon">
        <i style={{ left: 18, top: 20, width: 12, height: 12 }} />
        <i style={{ left: 42, top: 40, width: 9, height: 9 }} />
        <i style={{ left: 30, top: 50, width: 6, height: 6 }} />
      </span>
      {CLOUD_PLAN.map(([shape, top, left, width, seconds, opacity], i) => (
        <span
          key={i}
          className="cc-cloud"
          style={{
            top: `${top}%`,
            left: `${left}%`,
            width,
            opacity,
            animationDuration: `${seconds}s`,
            // Start part-way through the drift so clouds are spread out from the first frame.
            animationDelay: `-${Math.round(seconds * (0.3 + i * 0.2))}s`,
          }}
        >
          <Cloud shape={shape} />
        </span>
      ))}
      {FIREFLIES.map(([left, top], i) => (
        <span key={i} className="cc-firefly" style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${-i * 1.3}s` }} />
      ))}
    </div>
  )
}
