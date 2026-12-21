import { useState } from 'react'
import { AnimatePresence, motion as Motion } from 'framer-motion'
import { ArrowLeft } from 'lucide-react'
import { AliasPicker } from './CitySheets'

const RULES = [
  { icon: '📍', title: 'Visit real spots', detail: 'Cafés, biryani joints, forts, lakes and day trips across Hyderabad.' },
  { icon: '📅', title: 'One visit a day counts', detail: 'Check in once per spot each day to build your visit count.' },
  { icon: '👑', title: 'Most visits rules', detail: 'Out-visit the ruler to take the throne. It never expires.' },
]

export default function Onboarding({ onSave, onBack }) {
  const [step, setStep] = useState('intro')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const submit = async (alias) => {
    setSaving(true)
    setError('')
    try {
      await onSave(alias)
    } catch (saveError) {
      setError(saveError?.message || 'Could not save that name. Try another.')
      setSaving(false)
    }
  }

  return (
    <Motion.div
      className="absolute inset-0 z-50 flex flex-col overflow-y-auto"
      style={{ background: 'linear-gradient(180deg, rgba(16,10,40,.55) 0%, rgba(14,9,36,.92) 45%, #0E0924 100%)' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.35 } }}
    >
      <div className="flex shrink-0 items-center px-4 pt-[calc(14px+var(--cc-safe-top))]">
        <button
          type="button"
          onClick={step === 'alias' ? () => setStep('intro') : onBack}
          className="cc-press flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white"
          aria-label={step === 'alias' ? 'Back to rules' : 'Back to Arcade'}
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
      </div>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-end px-5 pb-[calc(24px+var(--cc-safe-bottom))] pt-6">
        <Motion.div initial={{ y: 18, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.1 }}>
          <p className="text-[11px] font-black uppercase tracking-[0.42em] text-[#FF916C]">Hyderabad</p>
          <h1 className="cc-title mt-1 text-[54px] leading-[0.9]">CITY<br />CLASH</h1>
          <p className="mt-3 text-[15px] leading-snug text-[#E2DCFA]">Rule the city&apos;s best cafés, food spots and sights by visiting them more than anyone else.</p>
        </Motion.div>

        <AnimatePresence mode="wait" initial={false}>
          {step === 'intro' ? (
            <Motion.div key="intro" exit={{ x: -40, opacity: 0 }} transition={{ duration: 0.2 }}>
              <div className="mt-6 space-y-2.5">
                {RULES.map((rule, index) => (
                  <Motion.div
                    key={rule.title}
                    className="cc-glass flex items-center gap-3 rounded-2xl p-3"
                    initial={{ x: 40, opacity: 0 }}
                    animate={{ x: 0, opacity: 1 }}
                    transition={{ delay: 0.25 + index * 0.12, type: 'spring', stiffness: 260, damping: 24 }}
                  >
                    <span className="cc-sticker flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFF4E2] text-[22px]" aria-hidden="true">{rule.icon}</span>
                    <div>
                      <p className="cc-heading text-[15px] text-white">{rule.title}</p>
                      <p className="text-[12.5px] leading-snug text-[#C9C2EA]">{rule.detail}</p>
                    </div>
                  </Motion.div>
                ))}
              </div>
              <Motion.button
                type="button"
                onClick={() => setStep('alias')}
                className="cc-sticker mt-6 w-full rounded-2xl bg-gradient-to-b from-[#FFE38A] to-[#FFC93C] py-4 text-[17px] font-black text-[#16131F]"
                initial={{ y: 16, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.7 }}
              >
                Let&apos;s go
              </Motion.button>
            </Motion.div>
          ) : (
            <Motion.div
              key="alias"
              className="mt-6"
              initial={{ x: 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 300, damping: 28 }}
            >
              <h2 className="cc-heading mb-3 text-[22px] text-white">Choose your explorer name</h2>
              <AliasPicker saving={saving} error={error} onSubmit={submit} />
            </Motion.div>
          )}
        </AnimatePresence>
      </div>
    </Motion.div>
  )
}
