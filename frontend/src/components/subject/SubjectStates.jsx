/**
 * Loading, "no handout yet" and "processing" screens for a subject, drawn in the same
 * Study Deck or Notebook theme as the subject's main view.
 */
import { MotionConfig, motion as Motion } from 'framer-motion'
import { ChevronLeft, Loader, Upload } from 'lucide-react'
import ThemeFonts from './ThemeFonts'
import { THEME_STYLES, splitTitle } from './subjectTheme'

const FRAME = 'relative -mx-4 -mt-3 min-h-dvh overflow-hidden pb-10 pt-safe sm:-mx-5 sm:-mt-4 md:mx-0 md:mt-0 md:rounded-[28px]'
const RULED = 'repeating-linear-gradient(transparent 0 27px, rgba(143,179,208,0.4) 27px 28px)'
const ACCEPT = '.pdf,.docx,.doc'

function Frame({ theme, children }) {
  const t = THEME_STYLES[theme]
  return (
    <MotionConfig reducedMotion="user">
      <ThemeFonts />
      <div
        data-theme={theme}
        className={`${FRAME} ${theme === 'deck' ? 'px-5' : ''}`}
        style={{
          backgroundColor: t.bg,
          color: t.text,
          backgroundImage: t.bgImage,
          backgroundPosition: theme === 'notebook' ? '0 14px' : undefined,
        }}
      >
        {theme === 'notebook' && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-[46px] w-[1.5px] bg-[#E88686]/40" />
        )}
        {children}
      </div>
    </MotionConfig>
  )
}

function DeckHeader({ onBack }) {
  return (
    <Motion.header initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between py-4">
      <button type="button" aria-label="Back to StudyMe" onClick={onBack} className="grid h-10 w-10 place-items-center rounded-full border border-[#F3EBDD]/25 active:scale-90 transition-transform">
        <ChevronLeft size={18} />
      </button>
      <span className="text-[17px] italic" style={{ fontFamily: THEME_STYLES.deck.serif }}>Study deck</span>
      <span className="w-10" aria-hidden="true" />
    </Motion.header>
  )
}

function NotebookHeader({ onBack }) {
  return (
    <Motion.header initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="relative flex items-center py-4">
      <button type="button" aria-label="Back to StudyMe" onClick={onBack} className="absolute -left-[54px] grid h-9 w-9 place-items-center rounded-full active:scale-90 transition-transform">
        <ChevronLeft size={20} />
      </button>
      <span className="text-[22px] font-bold text-[#5A564C]" style={{ fontFamily: THEME_STYLES.notebook.hand }}>my notes</span>
    </Motion.header>
  )
}

function SubjectTitle({ theme, name }) {
  const t = THEME_STYLES[theme]
  const [lead, last] = splitTitle(name)
  if (theme === 'deck') {
    return (
      <Motion.h1 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="break-words text-[40px] leading-[1.02]" style={{ fontFamily: t.serif }}>
        {lead} {last && <em className="italic" style={{ color: t.accent }}>{last}</em>}
      </Motion.h1>
    )
  }
  return (
    <Motion.h1 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="mt-2 break-words text-[42px] font-semibold leading-[0.96] tracking-[-0.02em]" style={{ fontFamily: t.serif }}>
      {lead}{last && <><br /><em className="font-normal italic">{last}</em></>}
    </Motion.h1>
  )
}

// Two blank cards behind the front card, dealt in like the real deck.
function CardStack({ children, label }) {
  return (
    <div className="relative mx-auto mt-7 max-w-[340px]">
      <Motion.div aria-hidden="true" initial={{ y: 400, rotate: 14 }} animate={{ y: -26, rotate: -5, scale: 0.9 }} transition={{ type: 'spring', stiffness: 180, damping: 22 }} className="absolute inset-0 rounded-[18px] bg-[#CFC3AC]" />
      <Motion.div aria-hidden="true" initial={{ y: 400, rotate: 14 }} animate={{ y: -13, rotate: 3.5, scale: 0.95 }} transition={{ type: 'spring', stiffness: 180, damping: 22, delay: 0.08 }} className="absolute inset-0 rounded-[18px] bg-[#E4D9C4]" />
      <Motion.article
        aria-label={label}
        initial={{ y: 46, opacity: 0, scale: 0.94 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 26, delay: 0.16 }}
        className="relative z-10 flex min-h-[360px] flex-col overflow-hidden rounded-[18px] px-6 pb-5 pt-6 text-[#1B2A3A] shadow-[0_2px_0_rgba(0,0,0,0.1),0_30px_50px_-20px_rgba(0,0,0,0.65)]"
        style={{ backgroundColor: THEME_STYLES.deck.paper }}
      >
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 top-[86px]" style={{ backgroundImage: RULED }} />
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-[54px] w-[1.5px] bg-[#e07070]/40" />
        {children}
      </Motion.article>
    </div>
  )
}

function Sticky({ color, tilt, delay, className = '', children, as = 'div', ...rest }) {
  const Tag = as === 'label' ? Motion.label : as === 'button' ? Motion.button : Motion.div
  return (
    <Tag
      {...rest}
      initial={{ opacity: 0, scale: 1.25, rotate: tilt + 14, y: -30 }}
      animate={{ opacity: 1, scale: 1, rotate: tilt, y: 0 }}
      whileTap={as === 'div' ? undefined : { scale: 0.96, rotate: 0 }}
      transition={{ type: 'spring', stiffness: 380, damping: 18, delay }}
      className={`relative block w-full p-4 text-left text-[20px] font-bold leading-[1.08] shadow-[0_14px_20px_-10px_rgba(0,0,0,0.35)] ${as === 'div' ? '' : 'cursor-pointer'} ${className}`}
      style={{ backgroundColor: color, fontFamily: THEME_STYLES.notebook.hand }}
    >
      <span aria-hidden="true" className="absolute -top-3 left-1/2 h-6 w-16 -translate-x-1/2 -rotate-3 border border-black/5 bg-white/70" />
      {children}
    </Tag>
  )
}

export function SubjectLoading({ theme }) {
  const t = THEME_STYLES[theme]
  return (
    <Frame theme={theme}>
      <div role="status" aria-label="Loading subject" className="flex min-h-dvh items-center justify-center">
        <Loader size={22} className="animate-spin" style={{ color: theme === 'deck' ? t.muted : t.accent }} />
      </div>
    </Frame>
  )
}

export function SubjectEmpty({ theme, subjectName, onBack, onFile, uploading, error, onNoHandout }) {
  const t = THEME_STYLES[theme]

  if (theme === 'deck') {
    return (
      <Frame theme="deck">
        <div className="mx-auto max-w-md">
          <DeckHeader onBack={onBack} />
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#F3EBDD]/50" style={{ fontFamily: t.mono }}>New deck</p>
          <SubjectTitle theme="deck" name={subjectName} />
          <p className="mt-2 text-[12.5px] text-[#F3EBDD]/60">No cards yet. Your course handout becomes the deck.</p>

          <CardStack label="Upload course handout">
            <div className="relative flex justify-between text-[10.5px] font-semibold tracking-[0.1em] text-[#1B2A3A]/60" style={{ fontFamily: t.mono }}>
              <span>CARD 00 / 00</span>
              <span>BLANK</span>
            </div>
            <h2 className="relative mt-4 pl-10 text-[31px] leading-[1.04]" style={{ fontFamily: t.serif }}>
              Upload the <em className="italic">course handout</em>
            </h2>
            <ul className="relative mt-3 space-y-[3px] pl-10 text-[13px] leading-[25px] text-[#1B2A3A]/75">
              <li>– every unit becomes a stack</li>
              <li>– every chapter becomes a card</li>
            </ul>
            <Motion.p
              initial={{ clipPath: 'inset(0 100% 0 0)' }}
              animate={{ clipPath: 'inset(0 0% 0 0)' }}
              transition={{ duration: 0.7, delay: 0.55, ease: 'easeOut' }}
              className="relative mt-4 -rotate-2 pl-10 text-[21px] font-bold leading-[1.15] text-[#C4532D]"
              style={{ fontFamily: t.hand }}
            >
              PDF or DOCX, up to 20MB
            </Motion.p>
            {error && <p className="relative mt-3 pl-10 text-[12px] font-medium text-[#C4532D]">{error}</p>}
            <div className="relative mt-auto flex items-center justify-end pt-6">
              <label className="cursor-pointer">
                <input type="file" accept={ACCEPT} className="hidden" onChange={onFile} disabled={uploading} />
                <span className="flex h-[50px] items-center gap-2.5 rounded-full bg-[#1B2A3A] px-6 text-[14px] font-semibold text-[#F7F1E5] active:scale-95 transition-transform">
                  {uploading ? <><Loader size={15} className="animate-spin" />Uploading…</> : <><Upload size={15} />Choose file</>}
                </span>
              </label>
            </div>
          </CardStack>

          <div className="mt-8 text-center">
            <button type="button" onClick={onNoHandout} className="text-[16px] italic text-[#F3EBDD]/70 underline underline-offset-4 hover:text-[#F3EBDD]" style={{ fontFamily: t.serif }}>
              Don&apos;t have a course handout?
            </button>
          </div>
        </div>
      </Frame>
    )
  }

  return (
    <Frame theme="notebook">
      <div className="relative mx-auto max-w-md pl-[62px] pr-5">
        <NotebookHeader onBack={onBack} />
        <SubjectTitle theme="notebook" name={subjectName} />
        <Motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.1 }} className="mt-3 -rotate-1 text-[21px] font-semibold" style={{ fontFamily: t.hand, color: t.accent }}>
          → this page is empty for now
        </Motion.p>
        <p className="mt-3 text-[16px] leading-[32px] text-[#5A564C]" style={{ fontFamily: t.serif }}>
          Upload your course handout and every unit and chapter gets written onto this page.
        </p>

        {error && <p className="mt-4 text-[13px]" style={{ color: t.error }}>{error}</p>}

        <div className="mt-8 grid grid-cols-2 items-start gap-4">
          <Sticky as="label" color="#FFE066" tilt={2} delay={0.35} className="text-[#4A3F10]">
            <input type="file" accept={ACCEPT} className="hidden" onChange={onFile} disabled={uploading} />
            {uploading ? <><Loader size={16} className="mr-1 inline animate-spin" />uploading…</> : <>Upload course handout ↑</>}
            <span className="mt-2 block text-[15px] opacity-75">PDF · DOCX · max 20MB</span>
          </Sticky>
          <Sticky as="button" type="button" onClick={onNoHandout} color="#FF9EB5" tilt={-3} delay={0.5} className="mt-6 text-[#5A1430]">
            Don&apos;t have a course handout?
            <span className="mt-2 block text-[15px] opacity-75">build the chapter list yourself →</span>
          </Sticky>
        </div>
      </div>
    </Frame>
  )
}

export function SubjectProcessing({ theme, subjectName, onBack }) {
  const t = THEME_STYLES[theme]

  if (theme === 'deck') {
    return (
      <Frame theme="deck">
        <div className="mx-auto max-w-md">
          <DeckHeader onBack={onBack} />
          <SubjectTitle theme="deck" name={subjectName} />
          <CardStack label="Reading your handout">
            <div role="status" className="relative flex justify-between text-[10.5px] font-semibold tracking-[0.1em] text-[#1B2A3A]/60" style={{ fontFamily: t.mono }}>
              <span>READING HANDOUT</span>
              <Loader size={13} className="animate-spin" />
            </div>
            <h2 className="relative mt-4 pl-10 text-[31px] leading-[1.04]" style={{ fontFamily: t.serif }}>
              Making your <em className="italic">deck</em>…
            </h2>
            <div aria-hidden="true" className="relative mt-5 space-y-[17px] pl-10">
              {[0.82, 0.64, 0.74].map((w, i) => (
                <Motion.div
                  key={i}
                  className="h-[11px] origin-left rounded-full bg-[#1B2A3A]/15"
                  style={{ width: `${w * 100}%` }}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: [0, 1, 1], opacity: [1, 1, 0.4] }}
                  transition={{ duration: 1.8, delay: i * 0.35, repeat: Infinity, repeatDelay: 0.4, ease: 'easeOut' }}
                />
              ))}
            </div>
            <p className="relative mt-auto -rotate-2 pl-10 pt-6 text-[21px] font-bold text-[#C4532D]" style={{ fontFamily: t.hand }}>
              usually about 15 seconds
            </p>
          </CardStack>
        </div>
      </Frame>
    )
  }

  return (
    <Frame theme="notebook">
      <div className="relative mx-auto max-w-md pl-[62px] pr-5">
        <NotebookHeader onBack={onBack} />
        <SubjectTitle theme="notebook" name={subjectName} />
        <p role="status" className="mt-3 -rotate-1 text-[21px] font-semibold" style={{ fontFamily: t.hand, color: t.accent }}>
          → reading your handout…
        </p>
        <ul aria-hidden="true" className="mt-5 space-y-[18px]">
          {[0.86, 0.62, 0.74, 0.5].map((w, i) => (
            <li key={i} className="flex items-center gap-3">
              <span className="h-6 w-6 flex-shrink-0 -rotate-3 rounded-[5px] border-2 border-[#23211C]/30" />
              <Motion.span
                className="h-[12px] origin-left rounded-full bg-[#23211C]/12"
                style={{ width: `${w * 100}%` }}
                initial={{ scaleX: 0 }}
                animate={{ scaleX: [0, 1, 1], opacity: [1, 1, 0.45] }}
                transition={{ duration: 1.8, delay: i * 0.3, repeat: Infinity, repeatDelay: 0.5, ease: 'easeOut' }}
              />
            </li>
          ))}
        </ul>
        <p className="mt-6 text-[19px]" style={{ fontFamily: t.hand, color: t.muted }}>usually about 15 seconds</p>
      </div>
    </Frame>
  )
}
