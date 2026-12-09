import { useState } from 'react'
import { INK } from './stickerTokens'
import StickerSheet, { SheetButton, SheetEmoji, SheetTitle } from './StickerSheet'

const API_BASE_URL = import.meta.env.DEV ? 'http://127.0.0.1:8000' : (import.meta.env.VITE_API_BASE_URL || '/api')

function CollegeInterestForm({ onClose, onSuccess }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [collegeName, setCollegeName] = useState('')
  const [message, setMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!name.trim() || !email.trim() || !collegeName.trim()) {
      setError('Please fill in your name, email, and college name.')
      return
    }
    setIsSubmitting(true)
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/college-interest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          college_name: collegeName.trim(),
          message: message.trim() || null,
        }),
      })
      const data = await response.json()
      if (data.status === 'success') {
        setSubmitted(true)
        if (onSuccess) onSuccess()
      } else {
        setError(data.message || 'Something went wrong. Please try again.')
      }
    } catch {
      setError('Unable to submit. Please check your connection.')
    } finally {
      setIsSubmitting(false)
    }
  }

  if (submitted) {
    return (
      <StickerSheet open onClose={onClose} tone="mint" zIndex={180} labelledBy="college-thanks-title">
        <SheetEmoji>🎉</SheetEmoji>
        <SheetTitle id="college-thanks-title">Thank you!</SheetTitle>
        <p className="mt-1 text-[13px] leading-relaxed opacity-75">We&apos;ve received your interest. We&apos;ll reach out when Attend75 is available for your college.</p>
        <SheetButton variant="ink" className="mt-5" onClick={onClose}>Continue exploring</SheetButton>
      </StickerSheet>
    )
  }

  return (
    <StickerSheet open onClose={onClose} tone="butter" zIndex={180} labelledBy="college-interest-title">
      <SheetEmoji>🏫</SheetEmoji>
      <SheetTitle id="college-interest-title">Want Attend75 at your college?</SheetTitle>
      <p className="mt-1 text-[13px] opacity-75">Tell us where you study and we&apos;ll let you know when it&apos;s ready.</p>
      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <Field label="Your name">
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rahul Sharma" autoComplete="name" className={INPUT_CLASS} style={{ borderColor: INK }} />
        </Field>
        <Field label="Email">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@college.edu" autoComplete="email" className={INPUT_CLASS} style={{ borderColor: INK }} />
        </Field>
        <Field label="College / university">
          <input type="text" value={collegeName} onChange={(e) => setCollegeName(e.target.value)} placeholder="e.g. VIT Vellore, SRM Chennai" autoComplete="organization" className={INPUT_CLASS} style={{ borderColor: INK }} />
        </Field>
        <Field label="Message (optional)">
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder="What features would help you the most?" rows={2} className={`${INPUT_CLASS} resize-none`} style={{ borderColor: INK }} />
        </Field>
        {error ? <p role="alert" className="rounded-lg border-2 bg-[#FF8A8A] px-3 py-2 text-xs font-bold" style={{ borderColor: INK }}>{error}</p> : null}
        <SheetButton type="submit" variant="ink" disabled={isSubmitting}>
          {isSubmitting ? 'Submitting…' : 'I want this for my college'}
        </SheetButton>
        <SheetButton variant="plain" onClick={onClose}>No thanks, just exploring</SheetButton>
      </form>
    </StickerSheet>
  )
}

const INPUT_CLASS = 'mt-1 w-full rounded-xl border-2 bg-white px-3 py-2.5 text-sm text-[#16131F] placeholder:text-[#16131F]/40 outline-none focus:shadow-[3px_3px_0_#16131F]'

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="block font-mono text-[11px] font-bold uppercase tracking-wider opacity-70">{label}</span>
      {children}
    </label>
  )
}

export default CollegeInterestForm
