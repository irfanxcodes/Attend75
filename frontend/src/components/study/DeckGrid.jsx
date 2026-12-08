import '@fontsource/space-grotesk/700.css'
import '@fontsource/jetbrains-mono/500.css'
import { motion as Motion } from 'framer-motion'

const INK = '#16131F'

function deckTag(deck) {
  if (!deck.chapters) return 'UPLOAD'
  if (deck.due) return `${deck.due} DUE`
  return 'ALL DONE'
}

/** One subject as a stacked deck of cards (option S5). */
function Deck({ deck, index, interested, onOpen }) {
  const empty = !deck.chapters
  return (
    <Motion.button
      type="button"
      onClick={() => onOpen(deck)}
      initial={{ opacity: 0, y: 14, rotate: index % 2 ? 3 : -3 }}
      animate={{ opacity: 1, y: 0, rotate: index % 2 ? 0.8 : -0.8 }}
      transition={{ delay: 0.05 * index, type: 'spring', stiffness: 360, damping: 24 }}
      className="relative h-[6.5rem] text-left"
      aria-label={`${deck.name}: ${empty ? 'no lessons yet' : `${deck.total} cards, ${deck.due} due, ${deck.pct}% learned`}`}
    >
      {[2, 1].map((k) => (
        <span
          key={k}
          aria-hidden="true"
          className="absolute inset-0 rounded-xl border-2"
          style={{ background: empty ? '#544E7A' : deck.color, borderColor: INK, transform: `translate(${k * 3}px, ${k * 3}px) rotate(${k * 2}deg)`, opacity: 1 - k * 0.25 }}
        />
      ))}
      <span
        className={`a75-sticker absolute inset-0 flex flex-col rounded-xl p-2.5 ${empty ? 'border-dashed' : ''}`}
        style={{ background: empty ? '#615B89' : deck.color, color: empty ? '#F7F4FF' : INK }}
      >
        <span className="font-['Space_Grotesk'] text-base font-bold leading-none">{deck.code}</span>
        <span className="mt-0.5 truncate text-[10px] opacity-70">{deck.name}</span>
        <span className="mt-0.5 font-mono text-[10px] opacity-70">
          {empty ? (interested ? `${interested} classmates asked` : 'No lessons yet') : `${deck.total} cards · ${deck.chapters} ch`}
        </span>
        <span className="mt-auto flex items-center justify-between">
          <span
            className="rounded-md px-1.5 py-0.5 font-mono text-[9px] font-bold"
            style={empty ? { background: '#FF916C', color: INK } : { background: INK, color: deck.color }}
          >
            {empty ? '+ UPLOAD' : deckTag(deck)}
          </span>
          {!empty ? <span className="font-mono text-[11px] font-bold">{deck.pct}%</span> : null}
        </span>
      </span>
    </Motion.button>
  )
}

function DeckGrid({ decks, interestedById = {}, onOpen }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-5 pr-1.5 sm:grid-cols-3">
      {decks.map((deck, i) => (
        <Deck key={deck.subjectId || deck.code} deck={deck} index={i} interested={interestedById[deck.subjectId] || 0} onOpen={onOpen} />
      ))}
    </div>
  )
}

export default DeckGrid
