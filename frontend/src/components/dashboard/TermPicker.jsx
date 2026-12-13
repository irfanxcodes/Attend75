import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion as Motion } from 'framer-motion'
import { Check, ChevronDown } from 'lucide-react'
import useMediaQuery, { DESKTOP_QUERY } from '../../hooks/useMediaQuery'

const SHEET_SPRING = { type: 'spring', stiffness: 380, damping: 36 }

function Spinner() {
  return (
    <svg className="h-3.5 w-3.5 motion-safe:animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

/**
 * One glass chip ("BBA · Semester 3") that opens a bottom sheet with a program
 * switch and the semester list (a centered dialog from md up). Calls
 * onSemesterChange(id) / onProgramChange(id).
 */
function TermPicker({ programs = [], selectedProgram, semesters = [], selectedSemester, onProgramChange, onSemesterChange, isLoading = false, compact = false }) {
  const [isOpen, setIsOpen] = useState(false)
  const isDesktop = useMediaQuery(DESKTOP_QUERY)
  const chipRef = useRef(null)
  const firstOptionRef = useRef(null)

  const program = programs.find((p) => p.id === selectedProgram)
  const semester = semesters.find((s) => s.id === selectedSemester)
  const chipLabel = [program?.label, semester?.label].filter(Boolean).join(' · ') || 'Select semester'

  useEffect(() => {
    if (!isOpen) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setIsOpen(false)
    }
    const chip = chipRef.current
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeyDown)
    window.requestAnimationFrame(() => firstOptionRef.current?.focus())
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
      chip?.focus()
    }
  }, [isOpen])

  if (!semesters.length && !programs.length) return null

  const pick = (handler, id, currentId) => {
    setIsOpen(false)
    if (id !== currentId) handler?.(id)
  }

  return (
    <>
      <button
        ref={chipRef}
        type="button"
        data-walkthrough="semester-selector"
        onClick={() => setIsOpen(true)}
        disabled={isLoading}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className={`a75-btn inline-flex items-center gap-1.5 rounded-full border font-bold text-[#F7F4FF] disabled:opacity-70 ${
          compact
            ? 'max-w-[190px] border-white/10 bg-black/20 px-2.5 py-1 text-[10px]'
            : 'max-w-[190px] border-white/[0.16] bg-white/[0.08] px-3 py-1.5 text-[11px] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_8px_20px_rgba(20,16,44,0.25)] backdrop-blur-md'
        }`}
      >
        <span className="truncate">{chipLabel}</span>
        {isLoading ? <Spinner /> : <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#CFC5E8]" strokeWidth={2.5} />}
      </button>

      {createPortal(
        <AnimatePresence>
          {isOpen ? (
            <div className="fixed inset-0 z-[160] flex items-end justify-center md:items-center md:p-6">
              <Motion.button
                type="button"
                aria-label="Close"
                className="absolute inset-0 cursor-default bg-[#120D26]/60 backdrop-blur-[2px]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                onClick={() => setIsOpen(false)}
              />
              <Motion.div
                role="dialog"
                aria-modal="true"
                aria-label="Choose program and semester"
                className="relative w-full max-w-md rounded-t-3xl border border-b-0 border-white/10 bg-[#2D2845]/[0.97] px-4 pb-[calc(16px+env(safe-area-inset-bottom))] pt-2.5 text-[#F7F4FF] shadow-[0_-12px_40px_rgba(0,0,0,0.4)] md:rounded-3xl md:border-b md:px-5 md:pb-5 md:pt-5 md:shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={SHEET_SPRING}
                drag={isDesktop ? false : 'y'}
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0, bottom: 0.6 }}
                onDragEnd={(_event, info) => {
                  if (info.offset.y > 80 || info.velocity.y > 600) setIsOpen(false)
                }}
              >
                <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-white/25 md:hidden" aria-hidden="true" />

                {programs.length > 1 ? (
                  <>
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#9F9AB5]">Program</p>
                    <div className="mt-1.5 flex rounded-full bg-black/25 p-1">
                      {programs.map((p) => {
                        const isActive = p.id === selectedProgram
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => pick(onProgramChange, p.id, selectedProgram)}
                            className={`a75-btn relative flex-1 truncate rounded-full px-3 py-2 text-xs font-bold ${isActive ? 'text-[#1D183E]' : 'text-[#CFC5E8]'}`}
                          >
                            {isActive ? (
                              <Motion.span layoutId="term-picker-program" className="absolute inset-0 rounded-full bg-[#FF916C]" transition={SHEET_SPRING} />
                            ) : null}
                            <span className="relative">{p.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </>
                ) : programs.length === 1 ? (
                  <p className="text-[11px] text-[#CFC5E8]">
                    Program <span className="font-bold text-[#F7F4FF]">{programs[0].label}</span>
                  </p>
                ) : null}

                {semesters.length ? (
                  <>
                    <p className={`${programs.length ? 'mt-4' : ''} text-[10px] font-bold uppercase tracking-[0.12em] text-[#9F9AB5]`}>Semester</p>
                    <div className="mt-1.5 max-h-[45dvh] space-y-1.5 overflow-y-auto">
                      {semesters.map((s, index) => {
                        const isActive = s.id === selectedSemester
                        return (
                          <Motion.button
                            key={s.id}
                            ref={index === 0 ? firstOptionRef : undefined}
                            type="button"
                            onClick={() => pick(onSemesterChange, s.id, selectedSemester)}
                            aria-current={isActive ? 'true' : undefined}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.05 + index * 0.03, duration: 0.2 }}
                            className={`a75-btn flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-[13px] font-semibold ${
                              isActive
                                ? 'border-[#FF916C]/60 bg-[#FF916C]/[0.14] text-[#F7F4FF]'
                                : 'border-transparent bg-white/[0.05] text-[#E6E1F5]'
                            }`}
                          >
                            <span className="truncate">{s.label}</span>
                            {isActive ? <Check className="h-4 w-4 shrink-0 text-[#FF916C]" strokeWidth={3} /> : null}
                          </Motion.button>
                        )
                      })}
                    </div>
                  </>
                ) : null}
              </Motion.div>
            </div>
          ) : null}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}

export default TermPicker
