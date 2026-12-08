import '@fontsource/space-grotesk/700.css'
import '@fontsource/jetbrains-mono/500.css'
import { motion as Motion } from 'framer-motion'

const INK = '#16131F'

/**
 * The student's own row from a notice table (seating arrangement, room
 * allotment...). Room/seat-type columns are shown as big tiles, the rest as
 * label/value lines. Roll number and name go in the header.
 */
function MyRowCard({ match, color, fallbackName, fallbackRoll, index = 0 }) {
  const roll = match.fields.find((f) => f.kind === 'roll')?.value || fallbackRoll
  const name = match.fields.find((f) => f.kind === 'name')?.value || fallbackName
  const primary = match.fields.filter((f) => f.kind === 'primary')
  const others = match.fields.filter((f) => f.kind === 'other')

  return (
    <Motion.div
      initial={{ opacity: 0, y: -12, rotate: index % 2 ? 1.5 : -1.5 }}
      animate={{ opacity: 1, y: 0, rotate: index % 2 ? 0.6 : -0.6 }}
      transition={{ delay: 0.05 + index * 0.08, type: 'spring', stiffness: 380, damping: 24 }}
      className="a75-sticker rounded-2xl px-4 pb-3.5 pt-3"
      style={{ background: color, color: INK }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[10px] font-bold tracking-[0.14em]">FOUND YOU IN THIS LIST</p>
          <p className="mt-0.5 truncate font-['Space_Grotesk'] text-lg font-bold leading-tight">{name}</p>
          {roll ? <p className="font-mono text-[11px] font-bold opacity-70">{roll}</p> : null}
        </div>
        <span className="shrink-0 rounded-full border-2 bg-white px-2 py-0.5 font-mono text-[10px] font-bold" style={{ borderColor: INK }}>
          ✓ YOU
        </span>
      </div>

      {primary.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {primary.map((f) => (
            <div key={f.label + f.value} className="a75-sticker min-w-[5.5rem] flex-1 rounded-xl bg-white px-3 py-2">
              <p className="font-mono text-[9px] font-bold uppercase tracking-wider opacity-60">{f.label}</p>
              <p className="font-mono text-2xl font-bold leading-tight">{f.value}</p>
            </div>
          ))}
        </div>
      ) : null}

      {others.length ? (
        <dl className="mt-3 space-y-1 rounded-xl bg-white/55 px-3 py-2">
          {others.map((f) => (
            <div key={f.label + f.value} className="flex items-baseline justify-between gap-3 text-[12px]">
              <dt className="shrink-0 font-semibold opacity-65">{f.label}</dt>
              <dd className="text-right font-bold">{f.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {match.matchedBy === 'name' ? (
        <p className="mt-2 text-[11px] font-semibold opacity-75">Matched by your name; your roll number isn't in this list. Please double-check.</p>
      ) : null}
    </Motion.div>
  )
}

export default MyRowCard
