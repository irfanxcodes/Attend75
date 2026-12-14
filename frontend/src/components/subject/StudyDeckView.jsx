/**
 * Study Deck theme for a subject: chapters are index cards you swipe through.
 * Presentational only. SubjectDetail owns data loading and navigation.
 */
import { useState } from 'react'
import { AnimatePresence, MotionConfig, motion as Motion, useMotionValue, useTransform } from 'framer-motion'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Loader, Pencil, Sparkles, Upload } from 'lucide-react'
import ThemeFonts from './ThemeFonts'
import { pad2, sessionsLabel, splitTitle, sumProgress } from './subjectTheme'

const C = {
  bg: '#1B2A3A',
  bgGlow: '#2A4058',
  paper: '#F7F1E5',
  paper2: '#E4D9C4',
  paper3: '#CFC3AC',
  ink: '#1B2A3A',
  cream: '#F3EBDD',
  accent: '#F2A65A',
  red: '#C4532D',
  green: '#2E8B57',
  highlight: '#F2D05A',
}
const SERIF = '"Instrument Serif", Georgia, serif'
const HAND = 'Caveat, "Comic Sans MS", cursive'
const MONO = '"JetBrains Mono", ui-monospace, monospace'

const SWIPE_DISTANCE = 90
const SWIPE_VELOCITY = 500

function CardFace({ item, index, total, dir, onStart, onUpload, onSwipe }) {
  const { chapter, lesson, progress } = item
  const opened = progress?.opened || 0
  const allOpened = progress && opened >= progress.total
  const x = useMotionValue(0)
  const rotate = useTransform(x, [-220, 0, 220], [-14, -1, 12])
  const words = chapter.title.split(/\s+/)
  const cut = Math.max(1, Math.ceil(words.length / 2))
  const marked = words.slice(0, cut).join(' ')
  const rest = words.slice(cut).join(' ')
  const topics = (chapter.topics || []).slice(0, 3)
  const session = sessionsLabel(chapter)

  return (
    <Motion.article
      aria-label={`Card ${index + 1} of ${total}: ${chapter.title}`}
      custom={dir}
      variants={{
        enter: (d) => ({ y: 46, x: d * 30, opacity: 0, scale: 0.94 }),
        center: { y: 0, x: 0, opacity: 1, scale: 1, transition: { type: 'spring', stiffness: 260, damping: 26 } },
        exit: (d) => ({ x: d >= 0 ? -460 : 460, rotate: d >= 0 ? -20 : 20, opacity: 0, transition: { duration: 0.32, ease: [0.4, 0, 0.6, 1] } }),
      }}
      initial="enter"
      animate="center"
      exit="exit"
      drag={total > 1 ? 'x' : false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.7}
      onDragEnd={(_, info) => {
        if (info.offset.x < -SWIPE_DISTANCE || info.velocity.x < -SWIPE_VELOCITY) onSwipe(1)
        else if (info.offset.x > SWIPE_DISTANCE || info.velocity.x > SWIPE_VELOCITY) onSwipe(-1)
      }}
      style={{ x, rotate, backgroundColor: C.paper, color: C.ink }}
      className="relative z-10 flex min-h-[392px] cursor-grab touch-pan-y flex-col overflow-hidden rounded-[18px] px-6 pb-5 pt-6 shadow-[0_2px_0_rgba(0,0,0,0.1),0_30px_50px_-20px_rgba(0,0,0,0.65)] active:cursor-grabbing"
    >
      {/* ruled lines + margin */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 top-[86px]"
        style={{ backgroundImage: 'repeating-linear-gradient(transparent 0 27px, rgba(143,179,208,0.4) 27px 28px)' }}
      />
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-[54px] w-[1.5px] bg-[#e07070]/40" />

      <div className="relative flex justify-between text-[10.5px] font-semibold tracking-[0.1em] text-[#1B2A3A]/60" style={{ fontFamily: MONO }}>
        <span>CARD {pad2(index + 1)} / {pad2(total)}</span>
        {session && <span>{session.toUpperCase()}</span>}
      </div>

      <h2 className="relative mt-4 pl-10 text-[31px] leading-[1.04]" style={{ fontFamily: SERIF }}>
        <Motion.span
          initial={{ backgroundSize: '0% 100%' }}
          animate={{ backgroundSize: lesson ? '100% 100%' : '0% 100%' }}
          transition={{ duration: 0.55, delay: 0.3, ease: 'easeOut' }}
          style={{
            backgroundImage: `linear-gradient(transparent 56%, ${C.highlight} 56% 92%, transparent 92%)`,
            backgroundRepeat: 'no-repeat',
            boxDecorationBreak: 'clone',
            WebkitBoxDecorationBreak: 'clone',
          }}
        >
          {marked}
        </Motion.span>
        {rest && <em className="italic"> {rest}</em>}
      </h2>

      {topics.length > 0 && (
        <ul className="relative mt-3 space-y-[3px] pl-10 text-[13px] leading-[25px] text-[#1B2A3A]/75">
          {topics.map((t) => (
            <li key={t} className="truncate">– {t}</li>
          ))}
        </ul>
      )}

      <Motion.p
        initial={{ clipPath: 'inset(0 100% 0 0)' }}
        animate={{ clipPath: 'inset(0 0% 0 0)' }}
        transition={{ duration: 0.7, delay: 0.55, ease: 'easeOut' }}
        className={`relative mt-4 -rotate-2 pl-10 text-[21px] font-bold leading-[1.15] ${lesson ? 'pr-[72px]' : ''}`}
        style={{ fontFamily: HAND, color: lesson ? C.red : '#5A7290' }}
      >
        {!lesson
          ? 'no file yet. upload slides or notes and I\'ll make the lesson'
          : allOpened
            ? '← every concept opened. time to revise?'
            : opened > 0
              ? '← pick up where you left off'
              : '← start here, your lesson is ready!'}
      </Motion.p>

      {lesson && (
        <Motion.div
          aria-hidden="true"
          initial={{ scale: 2.4, rotate: 30, opacity: 0 }}
          animate={{ scale: 1, rotate: 14, opacity: 0.9 }}
          transition={{ type: 'spring', stiffness: 520, damping: 16, delay: 0.75 }}
          className="absolute bottom-[86px] right-5 grid h-[70px] w-[70px] place-content-center rounded-full border-[2.5px] text-center text-[9px] font-bold leading-[1.2] tracking-[0.06em]"
          style={{ borderColor: C.green, color: C.green, fontFamily: MONO }}
        >
          AI<br />LESSON<br />READY
        </Motion.div>
      )}

      <div className="relative mt-auto flex items-center gap-3 pt-6">
        <span className="min-w-0 flex-1 text-[11px] font-semibold text-[#1B2A3A]/60" style={{ fontFamily: MONO }}>
          {progress ? (
            <>
              {opened}/{progress.total} CONCEPTS OPENED
              <span aria-hidden="true" className="mt-1.5 block h-[3px] w-full max-w-[140px] overflow-hidden rounded-full bg-[#1B2A3A]/12">
                <Motion.span
                  className="block h-full rounded-full"
                  style={{ backgroundColor: C.green }}
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.round((opened / progress.total) * 100)}%` }}
                  transition={{ duration: 0.7, delay: 0.5, ease: 'easeOut' }}
                />
              </span>
            </>
          ) : lesson?.concept_count ? (
            `${lesson.concept_count} CONCEPT${lesson.concept_count === 1 ? '' : 'S'}`
          ) : topics.length > 0 ? (
            `${chapter.topics.length} TOPIC${chapter.topics.length === 1 ? '' : 'S'}`
          ) : 'CHAPTER'}
        </span>
        {lesson ? (
          <Motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => onStart(lesson)}
            className="flex h-[50px] items-center gap-2.5 rounded-full px-6 text-[14px] font-semibold"
            style={{ backgroundColor: C.ink, color: C.paper }}
          >
            Study <ArrowRight size={16} />
          </Motion.button>
        ) : (
          <Motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => onUpload(chapter)}
            className="flex h-[50px] items-center gap-2 rounded-full border-2 px-5 text-[14px] font-semibold"
            style={{ borderColor: C.ink, color: C.ink }}
          >
            <Upload size={15} /> Add file
          </Motion.button>
        )}
      </div>
    </Motion.article>
  )
}

function Deck({ items, onStart, onUpload }) {
  const firstReady = items.findIndex((i) => i.lesson)
  const [top, setTop] = useState(firstReady >= 0 ? firstReady : 0)
  const [dir, setDir] = useState(1)
  const total = items.length

  const step = (d) => {
    if (total < 2) return
    setDir(d)
    setTop((t) => (t + d + total) % total)
  }
  const jump = (i) => {
    if (i === top) return
    setDir(i > top ? 1 : -1)
    setTop(i)
  }

  if (total === 0) {
    return <p className="py-16 text-center text-[15px] italic text-[#F3EBDD]/60" style={{ fontFamily: SERIF }}>No chapters in this unit yet.</p>
  }

  return (
    <>
      <div className="relative mx-auto mt-6 max-w-[340px]">
        {total > 2 && (
          <Motion.div
            aria-hidden="true"
            initial={{ y: 400, rotate: 14 }}
            animate={{ y: -26, rotate: -5, scale: 0.9 }}
            transition={{ type: 'spring', stiffness: 180, damping: 22 }}
            className="absolute inset-0 rounded-[18px]"
            style={{ backgroundColor: C.paper3 }}
          />
        )}
        {total > 1 && (
          <Motion.div
            aria-hidden="true"
            initial={{ y: 400, rotate: 14 }}
            animate={{ y: -13, rotate: 3.5, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 180, damping: 22, delay: 0.08 }}
            className="absolute inset-0 rounded-[18px]"
            style={{ backgroundColor: C.paper2 }}
          />
        )}
        <AnimatePresence initial custom={dir} mode="popLayout">
          <CardFace
            key={top}
            item={items[top]}
            index={top}
            total={total}
            dir={dir}
            onStart={onStart}
            onUpload={onUpload}
            onSwipe={step}
          />
        </AnimatePresence>
      </div>

      {total > 1 && (
        <div className="mt-6 flex items-center justify-center gap-4">
          <button type="button" aria-label="Previous card" onClick={() => step(-1)} className="grid h-10 w-10 place-items-center rounded-full border border-[#F3EBDD]/25 text-[#F3EBDD] active:scale-90 transition-transform">
            <ChevronLeft size={18} />
          </button>
          <p className="text-[15px] italic text-[#F3EBDD]/55" style={{ fontFamily: SERIF }}>Swipe to flip through</p>
          <button type="button" aria-label="Next card" onClick={() => step(1)} className="grid h-10 w-10 place-items-center rounded-full border border-[#F3EBDD]/25 text-[#F3EBDD] active:scale-90 transition-transform">
            <ChevronRight size={18} />
          </button>
        </div>
      )}

      {total > 1 && (
        <div className="-mx-5 mt-5 overflow-x-auto px-5 pb-1 scrollbar-none">
          <div className="flex gap-2">
            {items.map(({ chapter, lesson, progress }, i) => {
              const active = i === top
              return (
                <Motion.button
                  key={`${chapter.title}-${i}`}
                  type="button"
                  aria-label={`Show card ${i + 1}: ${chapter.title}`}
                  aria-pressed={active}
                  onClick={() => jump(i)}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.5 + i * 0.05 }}
                  whileTap={{ scale: 0.95 }}
                  className={`relative h-[78px] w-[118px] flex-shrink-0 rounded-xl p-2.5 text-left text-[11px] leading-[1.25] transition-colors ${
                    active ? 'border-[1.5px] border-[#F2A65A] bg-[#F3EBDD]/10 text-[#F3EBDD]' : 'border-[1.5px] border-dashed border-[#F3EBDD]/30 text-[#F3EBDD]/70'
                  }`}
                >
                  <span className="mb-1 block text-[9.5px] font-semibold tracking-[0.08em] text-[#F2A65A]" style={{ fontFamily: MONO }}>{pad2(i + 1)}</span>
                  <span className="line-clamp-2 pr-3">{chapter.title}</span>
                  <span className="absolute bottom-2 right-2 text-[#F3EBDD]/60">
                    {!lesson ? <Upload size={13} />
                      : progress && progress.opened >= progress.total ? <Check size={13} className="text-[#7FD6A2]" />
                        : <Sparkles size={13} className="text-[#7FD6A2]" />}
                  </span>
                </Motion.button>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}

export default function StudyDeckView({
  subjectName, metaLine, description, instructor, uploadedBy,
  modules, activeIndex, onSelectModule, items, readyByModule, unitLesson,
  onBack, onStart, onUpload, onEditChapters, onMasterUpload, onReupload, uploading, error,
}) {
  const [lead, last] = splitTitle(subjectName)
  const activeModule = modules[activeIndex]
  const ready = items.filter((i) => i.lesson).length
  const unitConcepts = sumProgress(items)

  return (
    <MotionConfig reducedMotion="user">
      <ThemeFonts />
      <div
        data-theme="deck"
        className="relative -mx-4 -mt-3 min-h-dvh overflow-hidden px-5 pb-10 pt-safe sm:-mx-5 sm:-mt-4 md:mx-0 md:mt-0 md:rounded-[28px]"
        style={{ backgroundColor: C.bg, color: C.cream, backgroundImage: `radial-gradient(520px 420px at 50% 55%, ${C.bgGlow}, transparent 70%)` }}
      >
        <div className="mx-auto max-w-md">
          <Motion.header initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between py-4">
            <button type="button" aria-label="Back to StudyMe" onClick={onBack} className="grid h-10 w-10 place-items-center rounded-full border border-[#F3EBDD]/25 active:scale-90 transition-transform">
              <ChevronLeft size={18} />
            </button>
            <span className="text-[17px] italic" style={{ fontFamily: SERIF }}>Study deck</span>
            <button type="button" onClick={onEditChapters} className="flex h-10 items-center gap-1.5 rounded-full border border-[#F3EBDD]/25 px-3.5 text-[12px] font-medium active:scale-95 transition-transform">
              <Pencil size={13} /> Edit
            </button>
          </Motion.header>

          <Motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}>
            {metaLine && <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#F3EBDD]/50" style={{ fontFamily: MONO }}>{metaLine}</p>}
            <h1 className="mt-1 break-words text-[40px] leading-[1.02]" style={{ fontFamily: SERIF }}>
              {lead} {last && <em className="italic" style={{ color: C.accent }}>{last}</em>}
            </h1>
            <p className="mt-2 text-[12.5px] text-[#F3EBDD]/60">
              {activeModule ? `Unit ${activeModule.number} · ` : ''}{items.length} card{items.length === 1 ? '' : 's'} · {ready} ready to study
              {unitConcepts ? ` · ${unitConcepts.opened} of ${unitConcepts.total} concepts opened` : ''}
            </p>
          </Motion.div>

          {modules.length > 1 && (
            <nav aria-label="Units" className="-mx-5 mt-4 overflow-x-auto px-5 scrollbar-none">
              <div className="flex gap-5">
                {modules.map((m, i) => (
                  <button
                    key={m.number ?? i}
                    type="button"
                    onClick={() => onSelectModule(i)}
                    aria-pressed={i === activeIndex}
                    className={`relative flex-shrink-0 pb-2 text-[13px] font-medium transition-colors ${i === activeIndex ? 'text-[#F3EBDD]' : 'text-[#F3EBDD]/45'}`}
                  >
                    Unit {m.number ?? i + 1}
                    {readyByModule[i] > 0 && <span className="ml-1 inline-block h-1.5 w-1.5 -translate-y-1.5 rounded-full bg-[#7FD6A2]" />}
                    {i === activeIndex && <Motion.span layoutId="deck-unit" className="absolute inset-x-0 bottom-0 h-[1.5px]" style={{ backgroundColor: C.accent }} />}
                  </button>
                ))}
              </div>
            </nav>
          )}
          {activeModule?.title && <p className="mt-2 text-[16px] italic text-[#F3EBDD]/70" style={{ fontFamily: SERIF }}>{activeModule.title}</p>}

          <Deck key={activeIndex} items={items} onStart={onStart} onUpload={onUpload} />

          {!unitLesson && items.length > 0 && (
            <Motion.button
              type="button"
              onClick={onMasterUpload}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.7 }}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl border-[1.5px] border-dashed border-[#F3EBDD]/30 py-3.5 text-[13px] font-medium text-[#F3EBDD]/85 active:scale-[0.98] transition-transform"
            >
              <Upload size={14} /> One file for the whole unit
            </Motion.button>
          )}

          {error && <p className="mt-4 text-center text-[12px] text-[#FF9C8A]">{error}</p>}

          {(description || instructor) && (
            <Motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.8 }} className="mt-8 border-t border-[#F3EBDD]/12 pt-5">
              <p className="text-[10.5px] font-semibold tracking-[0.12em] text-[#F2A65A]" style={{ fontFamily: MONO }}>ABOUT THIS COURSE</p>
              {description && <p className="mt-2 line-clamp-4 text-[17px] italic leading-snug text-[#F3EBDD]/80" style={{ fontFamily: SERIF }}>{description}</p>}
              <p className="mt-3 text-[12px] text-[#F3EBDD]/55">
                {[instructor, uploadedBy ? `Handout by ${uploadedBy}` : null].filter(Boolean).join(' · ')}
              </p>
            </Motion.section>
          )}

          <div className="mt-6 text-center">
            <label className="cursor-pointer">
              <input type="file" accept=".pdf,.docx,.doc" className="hidden" onChange={onReupload} disabled={uploading} />
              <span className="inline-flex items-center gap-1.5 text-[12px] text-[#F3EBDD]/55 underline underline-offset-2 hover:text-[#F3EBDD]">
                {uploading && <Loader size={12} className="animate-spin" />}
                Upload different handout version
              </span>
            </label>
          </div>
        </div>
      </div>
    </MotionConfig>
  )
}
