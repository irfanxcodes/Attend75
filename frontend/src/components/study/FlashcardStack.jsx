import '@fontsource/space-grotesk/700.css'
import '@fontsource/jetbrains-mono/500.css'
import { useRef, useState } from 'react'
import { AnimatePresence, motion as Motion, useMotionValue, useTransform } from 'framer-motion'
import { BookOpen, RotateCcw, Check, Sparkles } from 'lucide-react'
import { cardBack } from './studyDecks'

const INK = '#16131F'
const SWIPE = 90
const STATUS_LABEL = { struggling: 'NEEDS WORK', review_due: 'DUE NOW' }

const CARD_VARIANTS = {
  enter: { scale: 0.94, y: 10, opacity: 0 },
  center: { scale: 1, y: 0, opacity: 1, transition: { type: 'spring', stiffness: 320, damping: 26 } },
  exit: (dir) => ({ x: dir === 'again' ? -380 : 380, rotate: dir === 'again' ? -20 : 20, opacity: 0, transition: { duration: 0.28 } }),
}

function TopCard({ card, index, count, concept, isLoadingBack, flipped, onFlip, onRate, onOpenLesson, onQuiz }) {
  const x = useMotionValue(0)
  const rotate = useTransform(x, [-200, 200], [-14, 14])
  const gotItOpacity = useTransform(x, [20, SWIPE], [0, 1])
  const againOpacity = useTransform(x, [-SWIPE, -20], [1, 0])
  const draggedRef = useRef(false)

  return (
    <Motion.div
      className="absolute inset-0 z-10 cursor-grab touch-pan-y active:cursor-grabbing"
      style={{ x, rotate }}
      variants={CARD_VARIANTS}
      initial="enter"
      animate="center"
      exit="exit"
      onDragStart={() => { draggedRef.current = true }}
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.9}
      onDragEnd={(_, info) => {
        setTimeout(() => { draggedRef.current = false }, 0)
        if (info.offset.x > SWIPE) onRate('gotIt')
        else if (info.offset.x < -SWIPE) onRate('again')
      }}
    >
      <div
        role="button"
        tabIndex={0}
        aria-label={flipped ? 'Show question side' : 'Flip card to see the answer'}
        onClick={() => { if (!draggedRef.current) onFlip() }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onFlip() }
          if (e.key === 'ArrowRight') onRate('gotIt')
          if (e.key === 'ArrowLeft') onRate('again')
        }}
        className="relative h-full w-full [perspective:900px]"
      >
        <Motion.div
          className="relative h-full w-full [transform-style:preserve-3d]"
          animate={{ rotateY: flipped ? 180 : 0 }}
          transition={{ duration: 0.45, ease: [0.3, 0.7, 0.3, 1] }}
        >
          {/* Front */}
          <div className="a75-sticker absolute inset-0 flex flex-col rounded-2xl bg-white p-4 [backface-visibility:hidden]" style={{ color: INK }}>
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold" style={{ background: card.color }}>
                {card.code} · {STATUS_LABEL[card.status] || 'REVIEW'}
              </span>
              <span className="font-mono text-[10px] font-bold opacity-50">{index + 1} / {count}</span>
            </div>
            <div className="flex flex-1 flex-col items-center justify-center px-2 text-center">
              <p className="font-['Space_Grotesk'] text-xl font-bold leading-snug">{card.title}</p>
              <p className="mt-2 text-[11px] opacity-55">{card.chapterTitle}</p>
            </div>
            <div className="flex items-center justify-between font-mono text-[10px] font-bold">
              <span className="text-[#B42318]">← Again</span>
              <span className="opacity-45">tap to flip</span>
              <span className="text-[#0B7A45]">Got it →</span>
            </div>
          </div>

          {/* Back */}
          <div
            className="a75-sticker absolute inset-0 flex flex-col rounded-2xl p-4 [backface-visibility:hidden] [transform:rotateY(180deg)]"
            style={{ background: card.color, color: INK }}
          >
            <p className="font-mono text-[10px] font-bold tracking-wider opacity-70">{card.title}</p>
            <div className="mt-2 flex-1 overflow-y-auto text-[13px] leading-relaxed">
              {isLoadingBack ? <p className="opacity-60">Loading…</p> : (cardBack(concept) || 'Open the lesson to revise this concept.')}
            </div>
            <div className="mt-2 flex gap-2" onClick={(e) => e.stopPropagation()}>
              <button type="button" onClick={onQuiz} className="a75-press flex flex-1 items-center justify-center gap-1 rounded-xl border-2 bg-white/70 py-2 text-[11px] font-bold" style={{ borderColor: INK }}>
                <Sparkles className="h-3.5 w-3.5" /> Quiz me
              </button>
              <button type="button" onClick={onOpenLesson} className="a75-press flex flex-1 items-center justify-center gap-1 rounded-xl border-2 bg-white/70 py-2 text-[11px] font-bold" style={{ borderColor: INK }}>
                <BookOpen className="h-3.5 w-3.5" /> Open lesson
              </button>
            </div>
          </div>
        </Motion.div>
      </div>

      {/* Swipe stamps */}
      <Motion.span style={{ opacity: gotItOpacity }} className="pointer-events-none absolute left-4 top-12 -rotate-12 rounded-lg border-[3px] border-[#0B7A45] px-2 py-0.5 font-mono text-sm font-bold text-[#0B7A45]">GOT IT</Motion.span>
      <Motion.span style={{ opacity: againOpacity }} className="pointer-events-none absolute right-4 top-12 rotate-12 rounded-lg border-[3px] border-[#B42318] px-2 py-0.5 font-mono text-sm font-bold text-[#B42318]">AGAIN</Motion.span>
    </Motion.div>
  )
}

const CONFETTI = ['#FFE14D', '#FF916C', '#4EF0A0', '#6CB4FF', '#FF9FD0', '#C4B0FF']

function ClearedCard({ reviewed }) {
  return (
    <Motion.div
      initial={{ scale: 0.9, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 300, damping: 20 }}
      className="a75-sticker absolute inset-0 z-10 flex flex-col items-center justify-center overflow-hidden rounded-2xl bg-white p-4 text-center"
      style={{ color: INK }}
    >
      {reviewed > 0 ? CONFETTI.flatMap((c, i) => [0, 1].map((k) => (
        <Motion.i
          key={`${i}-${k}`}
          aria-hidden="true"
          className="absolute top-0 h-2 w-1.5 rounded-sm"
          style={{ background: c, left: `${8 + (i * 2 + k) * 7.5}%` }}
          initial={{ y: -10, rotate: 0, opacity: 1 }}
          animate={{ y: 220, rotate: 300 + i * 40, opacity: 0 }}
          transition={{ duration: 1.4 + k * 0.4, delay: i * 0.05, ease: 'easeIn' }}
        />
      ))) : null}
      <Motion.span
        initial={{ scale: 2.2, rotate: -25, opacity: 0 }}
        animate={{ scale: 1, rotate: -8, opacity: 1 }}
        transition={{ delay: 0.15, type: 'spring', stiffness: 260, damping: 14 }}
        className="flex h-16 w-16 items-center justify-center rounded-full border-[3px] text-2xl font-bold"
        style={{ borderColor: '#0B7A45', color: '#0B7A45' }}
      >
        ✓
      </Motion.span>
      <p className="mt-3 font-['Space_Grotesk'] text-lg font-bold">All caught up</p>
      <p className="mt-1 text-xs opacity-60">
        {reviewed > 0 ? `You reviewed ${reviewed} card${reviewed === 1 ? '' : 's'}. New ones show up as reviews come due.` : 'No cards are due right now. Open a deck to keep learning.'}
      </p>
    </Motion.div>
  )
}

/**
 * Option S5: cards due now as a swipeable stack. Right = Got it, left = Again.
 * Tap flips to the concept's definition with Quiz me / Open lesson.
 */
function FlashcardStack({ cards, reviewed, conceptCache, loadingIds, flippedId, onFlip, onRate, onOpenLesson, onQuiz }) {
  const [direction, setDirection] = useState('gotIt')
  const top = cards[0]
  const behind = cards.slice(1, 3)

  const rate = (rating) => { setDirection(rating); onRate(top, rating) }

  return (
    <div>
      <div className="relative mx-3 h-64">
        {top ? behind.map((c, i) => (
          <div
            key={c.conceptId}
            aria-hidden="true"
            className="absolute inset-0 rounded-2xl border-2 bg-white"
            style={{ borderColor: INK, transform: `translate(${(i + 1) * 5}px, ${(i + 1) * 5}px) rotate(${(i + 1) * 2.5}deg)`, zIndex: 2 - i, opacity: 1 - i * 0.2 }}
          />
        )).reverse() : null}
        <AnimatePresence custom={direction} initial={false}>
          {top ? (
            <TopCard
              key={top.conceptId}
              card={top}
              index={reviewed}
              count={reviewed + cards.length}
              concept={conceptCache[top.conceptId]}
              isLoadingBack={loadingIds.has(top.conceptId)}
              flipped={flippedId === top.conceptId}
              onFlip={() => onFlip(top)}
              onRate={rate}
              onOpenLesson={() => onOpenLesson(top)}
              onQuiz={() => onQuiz(top)}
            />
          ) : (
            <ClearedCard key="cleared" reviewed={reviewed} />
          )}
        </AnimatePresence>
      </div>
      {top ? (
        <div className="mt-4 flex justify-center gap-3">
          <button type="button" onClick={() => rate('again')} className="a75-press inline-flex items-center gap-1.5 rounded-full bg-[#FF5B5B]/15 px-4 py-2 text-xs font-bold text-[#FFB4B4] ring-1 ring-[#FF5B5B]/40">
            <RotateCcw className="h-3.5 w-3.5" /> Again
          </button>
          <button type="button" onClick={() => rate('gotIt')} className="a75-press inline-flex items-center gap-1.5 rounded-full bg-[#4EF0A0]/15 px-4 py-2 text-xs font-bold text-[#9DF7C9] ring-1 ring-[#4EF0A0]/40">
            <Check className="h-3.5 w-3.5" /> Got it
          </button>
        </div>
      ) : null}
    </div>
  )
}

export default FlashcardStack
