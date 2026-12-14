/**
 * "Don't have a handout?" bottom sheet. Builds the chapter index from pasted syllabus
 * text (AI, async) or a typed chapter list (instant). Styled to match the subject's theme.
 */
import { useState } from 'react'
import { motion as Motion } from 'framer-motion'
import { ClipboardList, Loader, PenLine, Sparkles, X } from 'lucide-react'
import { createHandoutFromText } from '../../services/handoutApi'
import { THEME_STYLES } from './subjectTheme'

export default function NoHandoutSheet({ theme = 'deck', onDismiss, onDone, token, subjectId, subjectName }) {
  const t = THEME_STYLES[theme] || THEME_STYLES.deck
  const isNotebook = theme === 'notebook'
  const [mode, setMode] = useState(null) // null | 'syllabus_paste' | 'manual'
  const [syllabusText, setSyllabusText] = useState('')
  const [chaptersText, setChaptersText] = useState('')
  const [subjectLabel, setSubjectLabel] = useState(subjectName || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const chapterList = chaptersText.split('\n').map(l => l.trim()).filter(Boolean)

  const handleSubmit = async () => {
    setError(null)
    setBusy(true)
    try {
      if (mode === 'syllabus_paste') {
        if (syllabusText.trim().length < 30) {
          setError('Paste more text — at least a few lines of syllabus.')
          setBusy(false)
          return
        }
        await createHandoutFromText({
          token, subjectId,
          subjectName: subjectLabel || subjectId.toUpperCase(),
          mode: 'syllabus_paste',
          syllabusText: syllabusText.trim(),
        })
        // LLM processing is async — hand control back to the parent which will poll status
        onDone('pending')
      } else {
        if (chapterList.length === 0) {
          setError('Add at least one chapter.')
          setBusy(false)
          return
        }
        await createHandoutFromText({
          token, subjectId,
          subjectName: subjectLabel || subjectId.toUpperCase(),
          mode: 'manual',
          chapters: chapterList,
        })
        // Manual mode is synchronous — handout is ready immediately
        onDone('ready')
      }
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.')
      setBusy(false)
    }
  }

  const fieldStyle = { backgroundColor: t.field, borderColor: t.fieldBorder, color: t.text }
  const fieldClass = 'w-full rounded-xl border px-4 py-3 text-[13px] leading-relaxed focus:outline-none transition-colors placeholder:opacity-50'
  const labelClass = 'block text-[10.5px] font-semibold uppercase tracking-[0.12em]'
  const optionStyle = isNotebook
    ? { backgroundColor: t.option, borderColor: t.ink, boxShadow: `3px 3px 0 ${t.ink}` }
    : { backgroundColor: t.option, borderColor: t.fieldBorder }

  const options = [
    {
      key: 'syllabus_paste',
      Icon: ClipboardList,
      title: 'Paste syllabus text',
      body: 'Copy text from your college portal, a WhatsApp PDF or a course page. AI pulls out the chapters.',
      tag: 'AI · about 10 sec',
    },
    {
      key: 'manual',
      Icon: PenLine,
      title: 'Type chapters yourself',
      body: 'One chapter name per line. Ready straight away, no AI needed.',
      tag: 'Instant',
    },
  ]

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-sm"
      onClick={e => { if (e.target === e.currentTarget) onDismiss() }}
    >
      <Motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Build your chapter index"
        data-theme={theme}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 28, stiffness: 280 }}
        className="w-full max-w-md overflow-hidden rounded-t-[28px] shadow-2xl"
        style={{
          maxHeight: '90dvh',
          overflowY: 'auto',
          backgroundColor: t.sheet,
          color: t.text,
          backgroundImage: isNotebook ? t.bgImage : undefined,
        }}
      >
        <div className="flex justify-center pb-1 pt-3">
          <div className="h-1 w-10 rounded-full" style={{ backgroundColor: t.faint }} />
        </div>
        <div className="px-5 pb-8 pt-2">
          <div className="mb-5 flex items-start justify-between">
            <div>
              <h2 className={isNotebook ? 'text-[24px] font-semibold leading-tight' : 'text-[28px] leading-tight'} style={{ fontFamily: t.serif }}>
                Build your chapter index
              </h2>
              <p className="mt-0.5 text-[19px] font-semibold" style={{ fontFamily: t.hand, color: t.accent }}>
                no handout? no problem
              </p>
            </div>
            <button type="button" aria-label="Close" onClick={onDismiss} className="rounded-full p-2 transition-opacity hover:opacity-70" style={{ color: t.muted }}>
              <X size={18} />
            </button>
          </div>

          <div className="mb-4">
            <label htmlFor="no-handout-subject" className={`${labelClass} mb-1.5`} style={{ color: t.muted, fontFamily: t.mono }}>Subject name</label>
            <input
              id="no-handout-subject"
              type="text"
              value={subjectLabel}
              onChange={e => setSubjectLabel(e.target.value)}
              placeholder="e.g. Data Structures, DBMS"
              className={fieldClass}
              style={fieldStyle}
            />
          </div>

          {!mode && (
            <div className="mt-2 space-y-3">
              <p className="text-[12.5px]" style={{ color: t.muted }}>How would you like to build the chapter list?</p>
              {options.map((option, i) => {
                const { key, Icon, title, body, tag } = option
                return (
                <Motion.button
                  key={key}
                  type="button"
                  onClick={() => setMode(key)}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.12 + i * 0.07 }}
                  whileTap={{ scale: 0.98 }}
                  className="w-full rounded-2xl border-[1.5px] px-4 py-4 text-left"
                  style={optionStyle}
                >
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 grid h-9 w-9 flex-shrink-0 place-items-center rounded-xl" style={{ backgroundColor: isNotebook ? '#FFE066' : 'rgba(242,166,90,0.15)', color: isNotebook ? t.ink : t.accent }}>
                      <Icon size={17} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[14px] font-semibold">{title}</span>
                      <span className="mt-0.5 block text-[12px] leading-relaxed" style={{ color: t.muted }}>{body}</span>
                      <span className="mt-2 inline-block text-[10px] font-semibold uppercase tracking-[0.1em]" style={{ color: t.accent, fontFamily: t.mono }}>{tag}</span>
                    </span>
                  </div>
                </Motion.button>
                )
              })}
            </div>
          )}

          {mode === 'syllabus_paste' && (
            <div className="mt-1">
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="no-handout-syllabus" className={labelClass} style={{ color: t.muted, fontFamily: t.mono }}>Paste syllabus here</label>
                <button type="button" onClick={() => { setMode(null); setError(null) }} className="text-[12px] underline" style={{ color: t.muted }}>Back</button>
              </div>
              <textarea
                id="no-handout-syllabus"
                value={syllabusText}
                onChange={e => setSyllabusText(e.target.value)}
                rows={8}
                placeholder={'Copy and paste your syllabus text here...\n\nWorks with:\n• College portal course pages\n• WhatsApp PDF text\n• Any module/chapter listing'}
                className={`${fieldClass} resize-none`}
                style={fieldStyle}
              />
              <p className="mt-1.5 text-[11.5px]" style={{ color: t.muted }}>AI will pull out the modules and chapters.</p>
            </div>
          )}

          {mode === 'manual' && (
            <div className="mt-1">
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="no-handout-chapters" className={labelClass} style={{ color: t.muted, fontFamily: t.mono }}>Chapter names (one per line)</label>
                <button type="button" onClick={() => { setMode(null); setError(null) }} className="text-[12px] underline" style={{ color: t.muted }}>Back</button>
              </div>
              <textarea
                id="no-handout-chapters"
                value={chaptersText}
                onChange={e => setChaptersText(e.target.value)}
                rows={8}
                placeholder={'Introduction to OOP\nClasses and Objects\nInheritance\nPolymorphism\nAbstraction\nException Handling\nFile I/O'}
                className={`${fieldClass} resize-none`}
                style={fieldStyle}
              />
              {chapterList.length > 0 && (
                <p className="mt-1 text-[18px] font-semibold" style={{ fontFamily: t.hand, color: t.accent }}>
                  {chapterList.length} chapter{chapterList.length !== 1 ? 's' : ''} so far
                </p>
              )}
            </div>
          )}

          {error && <p className="mt-3 text-[12.5px] leading-relaxed" style={{ color: t.error }}>{error}</p>}

          {mode && (
            <Motion.button
              type="button"
              onClick={handleSubmit}
              disabled={busy}
              whileTap={{ scale: 0.98 }}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-full py-3.5 text-[14px] font-semibold disabled:opacity-40"
              style={{ backgroundColor: t.buttonBg, color: t.buttonText }}
            >
              {busy ? (
                <><Loader size={16} className="animate-spin" />{mode === 'syllabus_paste' ? 'Extracting chapters…' : 'Building index…'}</>
              ) : mode === 'syllabus_paste' ? (
                <><Sparkles size={16} />Extract chapters with AI</>
              ) : (
                <><Sparkles size={16} />Build my chapter index</>
              )}
            </Motion.button>
          )}
        </div>
      </Motion.div>
    </div>
  )
}
