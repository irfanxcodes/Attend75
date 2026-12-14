/**
 * Notebook theme for a subject: lined paper, a chapter checklist and sticky notes.
 * Presentational only. SubjectDetail owns data loading and navigation.
 */
import { AnimatePresence, MotionConfig, motion as Motion } from 'framer-motion'
import { ArrowRight, Check, ChevronLeft, Loader, Sparkles } from 'lucide-react'
import ThemeFonts from './ThemeFonts'
import { sessionsLabel, splitTitle, sumProgress } from './subjectTheme'

const C = {
  paper: '#FBF8F1',
  ink: '#23211C',
  pen: '#2B6CB0',
  red: '#E04A3A',
  muted: '#7A7468',
  yellow: '#FFE066',
  pink: '#FF9EB5',
  green: '#B6F09C',
}
const SERIF = 'Fraunces, Georgia, serif'
const HAND = 'Caveat, "Comic Sans MS", cursive'
const TAB_TILT = [-2, 1.5, -1, 2, -1.5, 1]

function PenCircle({ children }) {
  return (
    <span className="relative inline-block px-1">
      {children}
      <svg aria-hidden="true" viewBox="0 0 120 40" preserveAspectRatio="none" className="pointer-events-none absolute -inset-x-2.5 -inset-y-2 h-[calc(100%+16px)] w-[calc(100%+20px)] overflow-visible">
        <Motion.path
          d="M8 22 C 6 6, 110 2, 114 18 C 118 34, 20 40, 6 24 C 2 16, 30 8, 60 8"
          fill="none"
          stroke={C.red}
          strokeWidth="2.4"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.9, delay: 0.4, ease: 'easeOut' }}
        />
      </svg>
    </span>
  )
}

function Todo({ chapter, lesson, progress, index, onStart, onUpload }) {
  const session = sessionsLabel(chapter)
  const opened = progress?.opened || 0
  const allOpened = Boolean(progress) && opened >= progress.total
  return (
    <Motion.li
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 12, transition: { duration: 0.15 } }}
      transition={{ delay: 0.15 + index * 0.07, type: 'spring', stiffness: 300, damping: 26 }}
    >
      <Motion.button
        type="button"
        whileTap={{ scale: 0.98 }}
        onClick={() => (lesson ? onStart(lesson) : onUpload(chapter))}
        aria-label={lesson ? `Start lesson: ${chapter.title}` : `Add file for ${chapter.title}`}
        className="flex w-full items-start gap-3 py-2 text-left"
      >
        <span
          aria-hidden="true"
          className="mt-[3px] grid h-6 w-6 flex-shrink-0 -rotate-3 place-items-center rounded-[5px] border-2"
          style={{ borderColor: C.ink, backgroundColor: lesson ? C.green : 'transparent' }}
        >
          {lesson && (allOpened ? <Check size={14} strokeWidth={3} /> : <Sparkles size={12} strokeWidth={2.5} />)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[18px] font-semibold leading-[1.18]" style={{ fontFamily: SERIF }}>
            {lesson ? (
              <Motion.span
                initial={{ backgroundSize: '0% 70%' }}
                animate={{ backgroundSize: '100% 70%' }}
                transition={{ duration: 0.6, delay: 0.55 + index * 0.07, ease: 'easeOut' }}
                style={{
                  backgroundImage: `linear-gradient(104deg, transparent 1%, ${C.green} 2% 98%, transparent 99%)`,
                  backgroundPosition: '0 85%',
                  backgroundRepeat: 'no-repeat',
                  boxDecorationBreak: 'clone',
                  WebkitBoxDecorationBreak: 'clone',
                  padding: '0 3px',
                }}
              >
                {chapter.title}
              </Motion.span>
            ) : chapter.title}
          </span>
          <span className="mt-0.5 block text-[19px] leading-tight" style={{ fontFamily: HAND, color: C.muted }}>
            {session ? `${session.toLowerCase()} · ` : ''}
            {!lesson ? 'needs a file' : progress ? `${opened} of ${progress.total} concepts opened` : 'lesson ready ✦'}
          </span>
        </span>
        <span className="mt-1 flex-shrink-0 text-[20px] font-bold" style={{ fontFamily: HAND, color: lesson ? '#2F8F4E' : C.pen }}>
          {!lesson ? '+ add' : opened > 0 && !allOpened ? 'continue →' : 'start →'}
        </span>
      </Motion.button>
    </Motion.li>
  )
}

function Sticky({ color, tilt, delay, children, onClick, label, className = '' }) {
  const Tag = onClick ? Motion.button : Motion.div
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-label={label}
      initial={{ opacity: 0, scale: 1.25, rotate: tilt + 14, y: -30 }}
      animate={{ opacity: 1, scale: 1, rotate: tilt, y: 0 }}
      whileTap={onClick ? { scale: 0.96, rotate: 0 } : undefined}
      transition={{ type: 'spring', stiffness: 380, damping: 18, delay }}
      className={`relative block w-full p-4 text-left text-[20px] font-bold leading-[1.08] shadow-[0_14px_20px_-10px_rgba(0,0,0,0.35)] ${className}`}
      style={{ backgroundColor: color, fontFamily: HAND }}
    >
      <span aria-hidden="true" className="absolute -top-3 left-1/2 h-6 w-16 -translate-x-1/2 -rotate-3 border border-black/5 bg-white/70" />
      {children}
    </Tag>
  )
}

export default function NotebookView({
  subjectName, metaLine, description, instructor, uploadedBy,
  modules, activeIndex, onSelectModule, items, readyByModule, unitLesson,
  unitProgress, onBack, onStart, onUpload, onEditChapters, onMasterUpload, onReupload, uploading, error,
}) {
  const [lead, last] = splitTitle(subjectName)
  const activeModule = modules[activeIndex]
  const ready = items.filter((i) => i.lesson).length
  const missing = items.length - ready
  const unitConcepts = sumProgress(items)
  // Next lesson to suggest: one already started, then one not opened yet, then any ready one.
  const readyItems = items.filter((i) => i.lesson)
  const nextUp = readyItems.find((i) => i.progress && i.progress.opened > 0 && i.progress.opened < i.progress.total)
    || readyItems.find((i) => !i.progress || i.progress.opened === 0)
    || readyItems[0]
  const firstMissing = items.find((i) => !i.lesson)
  const startLesson = nextUp?.lesson || unitLesson
  const startProgress = nextUp ? nextUp.progress : unitProgress
  const resuming = Boolean(startProgress && startProgress.opened > 0)

  return (
    <MotionConfig reducedMotion="user">
      <ThemeFonts />
      <div
        data-theme="notebook"
        className="relative -mx-4 -mt-3 min-h-dvh overflow-hidden pb-10 pt-safe sm:-mx-5 sm:-mt-4 md:mx-0 md:mt-0 md:rounded-[28px]"
        style={{
          backgroundColor: C.paper,
          color: C.ink,
          backgroundImage: 'repeating-linear-gradient(transparent 0 31px, rgba(156,194,224,0.4) 31px 32px)',
          backgroundPosition: '0 14px',
        }}
      >
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-[46px] w-[1.5px] bg-[#E88686]/40" />

        <div className="relative mx-auto max-w-md pl-[62px] pr-5">
          <Motion.header initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="relative flex items-center justify-between py-4">
            <button type="button" aria-label="Back to StudyMe" onClick={onBack} className="absolute -left-[54px] grid h-9 w-9 place-items-center rounded-full active:scale-90 transition-transform">
              <ChevronLeft size={20} />
            </button>
            <span className="truncate text-[22px] font-bold text-[#5A564C]" style={{ fontFamily: HAND }}>
              my notes{metaLine ? ` / ${metaLine.toLowerCase()}` : ''}
            </span>
            {activeModule && <span className="ml-3 flex-shrink-0 text-[19px] font-bold" style={{ fontFamily: HAND, color: C.red }}>unit {activeModule.number ?? activeIndex + 1}</span>}
          </Motion.header>

          <Motion.h1
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 }}
            className="mt-2 break-words text-[42px] font-semibold leading-[0.96] tracking-[-0.02em]"
            style={{ fontFamily: SERIF }}
          >
            {lead}{last && <><br /><em className="font-normal italic">{last}</em></>}
          </Motion.h1>

          <Motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.1 }}
            className="mt-3 -rotate-1 text-[21px] font-semibold"
            style={{ fontFamily: HAND, color: C.pen }}
          >
            → <PenCircle>{ready} of {items.length} ready</PenCircle>
            {instructor ? <span> · {instructor}</span> : null}
          </Motion.p>
          {unitConcepts && (
            <p className="mt-1 text-[19px]" style={{ fontFamily: HAND, color: C.muted }}>
              {unitConcepts.opened} of {unitConcepts.total} concepts opened so far
            </p>
          )}

          {modules.length > 1 && (
            <nav aria-label="Units" className="-mr-5 mt-5 overflow-x-auto pb-2 pr-5 pt-1 scrollbar-none">
              <div className="flex gap-2.5">
                {modules.map((m, i) => {
                  const active = i === activeIndex
                  return (
                    <Motion.button
                      key={m.number ?? i}
                      type="button"
                      onClick={() => onSelectModule(i)}
                      aria-pressed={active}
                      whileTap={{ scale: 0.92, rotate: 0 }}
                      animate={{ rotate: TAB_TILT[i % TAB_TILT.length], y: active ? -2 : 0 }}
                      className="relative flex-shrink-0 rounded-md border-[1.5px] px-3 py-1.5 text-[13px] font-bold"
                      style={{
                        backgroundColor: active ? C.yellow : '#FFFFFF',
                        borderColor: active ? C.ink : 'rgba(35,33,28,0.15)',
                        boxShadow: active ? `2px 2px 0 ${C.ink}` : 'none',
                      }}
                    >
                      Unit {m.number ?? i + 1}
                      {readyByModule[i] > 0 && <span aria-hidden="true" className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border border-white bg-[#3FB960]" />}
                    </Motion.button>
                  )
                })}
              </div>
            </nav>
          )}

          <AnimatePresence mode="wait">
            <Motion.section key={activeIndex} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="mt-4">
              {activeModule?.title && (
                <h2 className="text-[17px] italic text-[#5A564C]" style={{ fontFamily: SERIF }}>{activeModule.title}</h2>
              )}
              {items.length === 0 ? (
                <p className="mt-4 text-[20px]" style={{ fontFamily: HAND, color: C.muted }}>nothing in this unit yet…</p>
              ) : (
                <ul className="mt-2">
                  {items.map(({ chapter, lesson, progress }, i) => (
                    <Todo key={`${chapter.title}-${i}`} chapter={chapter} lesson={lesson} progress={progress} index={i} onStart={onStart} onUpload={onUpload} />
                  ))}
                </ul>
              )}
            </Motion.section>
          </AnimatePresence>

          {error && <p className="mt-4 text-[13px]" style={{ color: C.red }}>{error}</p>}

          <div className="mt-8 grid grid-cols-2 items-start gap-4">
            {missing > 0 && !unitLesson && (
              <Sticky color={C.yellow} tilt={3} delay={0.6} onClick={onMasterUpload} label="Upload one file for the whole unit" className="text-[#4A3F10]">
                Have one PDF for the whole unit? Upload it here instead ↑
              </Sticky>
            )}
            {(description || uploadedBy) && (
              <Sticky color={C.pink} tilt={-4} delay={0.75} className="mt-6 text-[17px] text-[#5A1430]">
                {description ? <span className="line-clamp-5">{description}</span> : null}
                {uploadedBy && <span className="mt-2 block text-[15px] opacity-75">handout by {uploadedBy.toLowerCase()}</span>}
              </Sticky>
            )}
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-1 text-[19px] font-semibold" style={{ fontFamily: HAND, color: C.pen }}>
            <button type="button" onClick={onEditChapters} className="underline decoration-wavy underline-offset-4">edit chapters</button>
            <label className="cursor-pointer underline decoration-wavy underline-offset-4">
              <input type="file" accept=".pdf,.docx,.doc" className="hidden" onChange={onReupload} disabled={uploading} />
              {uploading ? <Loader size={14} className="mr-1 inline animate-spin" /> : null}
              upload a different handout
            </label>
          </div>
        </div>

        {(startLesson || firstMissing) && (
          <Motion.div
            initial={{ y: 120, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 24, delay: 0.9 }}
            className="sticky bottom-[calc(96px+env(safe-area-inset-bottom))] z-10 mx-auto mt-8 max-w-md px-4 md:bottom-6"
          >
            <button
              type="button"
              onClick={() => (startLesson ? onStart(startLesson) : onUpload(firstMissing.chapter))}
              className="flex h-16 w-full items-center gap-3 rounded-2xl pl-5 pr-2.5 text-left shadow-[0_4px_0_rgba(35,33,28,0.25)] active:scale-[0.98] transition-transform"
              style={{ backgroundColor: C.ink, color: C.paper }}
            >
              <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">
                {startLesson
                  ? <>{resuming ? 'Continue' : 'Start'}: {nextUp?.chapter.title || 'your lesson'}</>
                  : <>Add handout: {firstMissing.chapter.title}</>}
              </span>
              <span className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-xl" style={{ backgroundColor: C.green, color: C.ink }}>
                <ArrowRight size={18} />
              </span>
            </button>
          </Motion.div>
        )}
      </div>
    </MotionConfig>
  )
}
