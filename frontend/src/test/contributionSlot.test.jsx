import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MotionGlobalConfig } from 'framer-motion'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ user: null, session: null }))
vi.mock('../hooks/useAppStore', () => ({
  default: () => ({ state: { session: store.session, user: store.user } }),
}))
const api = vi.hoisted(() => ({ submitFeedback: vi.fn() }))
vi.mock('../services/attendanceApi', () => api)

// The real contribution card calls the support API; this stand-in only needs
// a button and the thank-you sheet it opens.
const card = vi.hoisted(() => ({ openThanks: null }))
vi.mock('../components/support/SupportCard', async () => {
  const { useEffect, useState } = await import('react')
  function StubSupportCard() {
    const [open, setOpen] = useState(false)
    useEffect(() => { card.openThanks = setOpen }, [])
    return (
      <div data-testid="support-card">
        <button type="button">Copy UPI ID</button>
        {open ? <div role="dialog" aria-modal="true" aria-label="Thank you">Thanks</div> : null}
      </div>
    )
  }
  return { default: StubSupportCard }
})

import ContributionSlot from '../components/support/ContributionSlot'
import { SlotInviteCard } from '../components/support/SlotInviteCards'
import {
  HOLD_MS,
  SLIDE_MS,
  SLOT_LOOKS,
  buildEventPost,
  buildMessagePost,
  getSlotLookForDay,
} from '../components/support/contributionSlotData'

// jsdom has no PointerEvent.
beforeAll(() => {
  if (typeof window.PointerEvent === 'undefined') {
    class PointerEvent extends MouseEvent {
      constructor(type, init = {}) {
        super(type, init)
        this.pointerId = init.pointerId ?? 1
        this.pointerType = init.pointerType ?? 'touch'
        this.isPrimary = init.isPrimary ?? true
      }
    }
    window.PointerEvent = PointerEvent
  }
  MotionGlobalConfig.skipAnimations = true
})
afterAll(() => {
  MotionGlobalConfig.skipAnimations = false
})

const SUPPORT_STYLES = ['pulse', 'progress', 'ticket', 'editorial', 'sticker', 'chat', 'arcade', 'holo', 'receipt']
const DAY = 86400000

function slides() {
  return screen.getAllByRole('group', { hidden: true })
}
function shownIndex() {
  return slides().findIndex((slide) => !slide.hasAttribute('aria-hidden'))
}
const wait = (ms) => act(() => { vi.advanceTimersByTime(ms) })
const flush = () => act(async () => {})

beforeEach(() => {
  vi.useFakeTimers()
  // Day 20000: 20000 % 9 === 2, the gold ticket day, so the looks are tickets.
  vi.setSystemTime(new Date(DAY * 20000 + 3600000))
  store.user = { rollNumber: '24FMUCHH014040', name: 'Shaik Sameer', portalName: 'SHAIK SAMEER', authProvider: 'portal' }
  store.session = { token: 'tok' }
  api.submitFeedback.mockReset()
  api.submitFeedback.mockResolvedValue({ status: 'success' })
  document.documentElement.classList.remove('a75-touring')
})
afterEach(() => {
  vi.useRealTimers()
  delete window.matchMedia
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
})

describe('daily look for cards 2 and 3', () => {
  it('changes every day and repeats every 3 days', () => {
    const looks = Array.from({ length: 6 }, (_, day) => getSlotLookForDay(20000 + day))
    for (let i = 1; i < looks.length; i += 1) expect(looks[i]).not.toBe(looks[i - 1])
    expect(new Set(looks)).toEqual(new Set(SLOT_LOOKS))
    expect(looks[3]).toBe(looks[0])
  })

  it('uses the ticket look on the gold ticket day and the sticker board on the sticker day', () => {
    for (let day = 20000; day < 20018; day += 1) {
      const style = SUPPORT_STYLES[day % 9]
      if (style === 'ticket') expect(getSlotLookForDay(day)).toBe('ticket')
      if (style === 'sticker') expect(getSlotLookForDay(day)).toBe('sticker')
    }
  })

  it('renders every look for both cards', () => {
    for (const look of SLOT_LOOKS) {
      const { unmount } = render(
        <>
          <SlotInviteCard kind="event" look={look} />
          <SlotInviteCard kind="message" look={look} />
        </>,
      )
      const event = screen.getByRole('button', { name: 'Add your club event' })
      const message = screen.getByRole('button', { name: 'Write a message, signed or anonymous' })
      expect(event).toHaveAttribute('data-look', look)
      expect(message).toHaveAttribute('data-look', look)
      unmount()
    }
  })

  it('shows today\'s look in the slot', () => {
    render(<ContributionSlot />)
    expect(screen.getByRole('button', { name: 'Add your club event', hidden: true })).toHaveAttribute('data-look', 'ticket')
  })
})

describe('ContributionSlot', () => {
  it('starts on the contribution card and moves on every 5 seconds, looping', () => {
    render(<ContributionSlot />)
    expect(slides()).toHaveLength(3)
    expect(within(slides()[0]).getByTestId('support-card')).toBeInTheDocument()
    expect(shownIndex()).toBe(0)

    wait(HOLD_MS - 1)
    expect(shownIndex()).toBe(0)
    wait(1)
    expect(shownIndex()).toBe(1)
    // Each later card waits 5 s after its 0.6 s slide in.
    wait(HOLD_MS + SLIDE_MS - 1)
    expect(shownIndex()).toBe(1)
    wait(1)
    expect(shownIndex()).toBe(2)
    wait(HOLD_MS + SLIDE_MS)
    expect(shownIndex()).toBe(0)
  })

  it('keeps the card in view free of transforms and hides the others from taps and screen readers', () => {
    render(<ContributionSlot />)
    const [first, second, third] = slides()
    expect(first.style.transform).toBe('none')
    expect(second.style.transform).toBe('translateX(100%)')
    expect(third.style.transform).toBe('translateX(-100%)')
    expect(second).toHaveAttribute('inert')
    expect(second).toHaveAttribute('aria-hidden', 'true')

    wait(HOLD_MS)
    expect(second.style.transform).toBe('none')
    expect(first.style.transform).toBe('translateX(-100%)')
    expect(first.style.transition).toContain('transform')
    // The card that wraps round jumps; it must not fly across the slot.
    expect(third.style.transform).toBe('translateX(100%)')
    expect(third.style.transition).toBe('none')
  })

  it('holds while a finger is on it and gives the card 5 fresh seconds after', () => {
    render(<ContributionSlot />)
    const view = slides()[0].parentElement
    wait(HOLD_MS - 1000)
    fireEvent.pointerDown(view, { pointerId: 3, clientX: 100, clientY: 50 })
    wait(20000)
    expect(shownIndex()).toBe(0)
    fireEvent.pointerUp(view, { pointerId: 3, clientX: 100, clientY: 50 })
    wait(HOLD_MS - 1)
    expect(shownIndex()).toBe(0)
    wait(1)
    expect(shownIndex()).toBe(1)
  })

  it('holds while the app is in the background, then carries on', () => {
    render(<ContributionSlot />)
    wait(2000)
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    wait(30000)
    expect(shownIndex()).toBe(0)
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    wait(HOLD_MS - 2000)
    expect(shownIndex()).toBe(1)
  })

  it('holds during the walkthrough', async () => {
    render(<ContributionSlot />)
    document.documentElement.classList.add('a75-touring')
    await flush()
    wait(30000)
    expect(shownIndex()).toBe(0)
    document.documentElement.classList.remove('a75-touring')
    await flush()
    wait(HOLD_MS)
    expect(shownIndex()).toBe(1)
  })

  it('does not move by itself with reduce motion on, but the dots still work', () => {
    window.matchMedia = (query) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })
    render(<ContributionSlot />)
    wait(30000)
    expect(shownIndex()).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Show messages' }))
    expect(shownIndex()).toBe(2)
    expect(slides()[2].style.transition).toBe('none')
  })

  it('swipes to the next and previous card, and a swipe is not a tap', () => {
    render(<ContributionSlot />)
    const view = slides()[0].parentElement
    fireEvent.pointerDown(view, { pointerId: 1, clientX: 300, clientY: 60 })
    fireEvent.pointerMove(view, { pointerId: 1, clientX: 260, clientY: 62 })
    fireEvent.pointerMove(view, { pointerId: 1, clientX: 180, clientY: 63 })
    fireEvent.pointerUp(view, { pointerId: 1, clientX: 180, clientY: 63 })
    expect(shownIndex()).toBe(1)

    // The click that follows the swipe must not open the form.
    fireEvent.click(screen.getByRole('button', { name: 'Add your club event' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.pointerDown(view, { pointerId: 2, clientX: 100, clientY: 60 })
    fireEvent.pointerMove(view, { pointerId: 2, clientX: 140, clientY: 60 })
    fireEvent.pointerMove(view, { pointerId: 2, clientX: 220, clientY: 60 })
    fireEvent.pointerUp(view, { pointerId: 2, clientX: 220, clientY: 60 })
    expect(shownIndex()).toBe(0)
  })

  it('lets a mostly vertical drag scroll the page without moving the slot', () => {
    render(<ContributionSlot />)
    const view = slides()[0].parentElement
    fireEvent.pointerDown(view, { pointerId: 1, clientX: 200, clientY: 60 })
    fireEvent.pointerMove(view, { pointerId: 1, clientX: 190, clientY: 120 })
    fireEvent.pointerMove(view, { pointerId: 1, clientX: 120, clientY: 200 })
    fireEvent.pointerUp(view, { pointerId: 1, clientX: 120, clientY: 200 })
    expect(shownIndex()).toBe(0)
    expect(slides()[0].style.transform).toBe('none')
  })

  it('brings the contribution card back, still, when its thank-you sheet opens', async () => {
    render(<ContributionSlot />)
    wait(HOLD_MS)
    expect(shownIndex()).toBe(1)
    act(() => card.openThanks(true))
    await flush()
    expect(shownIndex()).toBe(0)
    expect(slides()[0].style.transform).toBe('none')
    expect(slides()[0].style.transition).toBe('none')
    wait(30000)
    expect(shownIndex()).toBe(0)
    act(() => card.openThanks(false))
    await flush()
    wait(HOLD_MS)
    expect(shownIndex()).toBe(1)
  })
})

describe('posting from cards 2 and 3', () => {
  function openCard(name) {
    render(<ContributionSlot />)
    fireEvent.click(screen.getByRole('button', { name: 'Show ' + (name === 'event' ? 'club events' : 'messages') }))
    fireEvent.click(screen.getByRole('button', { name: name === 'event' ? 'Add your club event' : 'Write a message, signed or anonymous' }))
    return screen.getByRole('dialog')
  }

  it('sends a club event to the team with the sender\'s name, and holds the slot meanwhile', async () => {
    const dialog = openCard('event')
    expect(within(dialog).getByText('Add your club event')).toBeInTheDocument()
    wait(30000)
    expect(shownIndex()).toBe(1)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Send event' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Add the club, the event and when it is.')
    expect(api.submitFeedback).not.toHaveBeenCalled()

    fireEvent.change(within(dialog).getByPlaceholderText('e.g. E-Cell'), { target: { value: '  E-Cell ' } })
    fireEvent.change(within(dialog).getByPlaceholderText('e.g. Pitch Night'), { target: { value: 'Pitch Night' } })
    fireEvent.change(within(dialog).getByPlaceholderText('Fri 26 Dec, 5 PM'), { target: { value: 'Fri 5 PM' } })
    fireEvent.change(within(dialog).getByPlaceholderText('Seminar Hall'), { target: { value: 'Hall B' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send event' }))
    await flush()

    expect(api.submitFeedback).toHaveBeenCalledWith(
      '[Club event] E-Cell · Pitch Night · When: Fri 5 PM · Where: Hall B · Roll: 24FMUCHH014040',
      'SHAIK SAMEER',
      'tok',
    )
    expect(screen.getByRole('dialog')).toHaveTextContent('Sent. Thank you!')
  })

  it('sends an anonymous message without a name', async () => {
    const dialog = openCard('message')
    fireEvent.click(within(dialog).getByLabelText('Anonymous'))
    expect(within(dialog).getByText('Your name is not sent with this message.')).toBeInTheDocument()
    fireEvent.change(within(dialog).getByPlaceholderText("Say what's on your mind"), { target: { value: 'The library AC is great now' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send message' }))
    await flush()
    expect(api.submitFeedback).toHaveBeenCalledWith('[Anonymous message] The library AC is great now', null, 'tok')
  })

  it('sends a signed message with the name, and shows the error if sending fails', async () => {
    api.submitFeedback.mockRejectedValueOnce(new Error('Unable to save feedback'))
    const dialog = openCard('message')
    expect(within(dialog).getByText('Sent as SHAIK SAMEER.')).toBeInTheDocument()
    fireEvent.change(within(dialog).getByPlaceholderText("Say what's on your mind"), { target: { value: 'Hello' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send message' }))
    await flush()
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Unable to save feedback')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send message' }))
    await flush()
    expect(api.submitFeedback).toHaveBeenLastCalledWith('[Message] Hello', 'SHAIK SAMEER', 'tok')
  })

  it('sends demo posts without a token or roll number', async () => {
    store.user = { rollNumber: 'DEMO123', name: 'Guest', authProvider: 'demo' }
    const dialog = openCard('event')
    fireEvent.change(within(dialog).getByPlaceholderText('e.g. E-Cell'), { target: { value: 'Music Club' } })
    fireEvent.change(within(dialog).getByPlaceholderText('e.g. Pitch Night'), { target: { value: 'Open mic' } })
    fireEvent.change(within(dialog).getByPlaceholderText('Fri 26 Dec, 5 PM'), { target: { value: 'Today' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send event' }))
    await flush()
    expect(api.submitFeedback).toHaveBeenCalledWith('[Club event] Music Club · Open mic · When: Today', 'Guest', null)
  })
})

describe('post text', () => {
  it('keeps each field on one line and within its limit', () => {
    const text = buildEventPost({ club: 'A\n\nB', title: 'x'.repeat(200), when: ' now ', where: '', details: '' }, '')
    expect(text).toBe(`[Club event] A B · ${'x'.repeat(80)} · When: now`)
    expect(buildMessagePost({ text: ' hi ', anonymous: false })).toBe('[Message] hi')
  })
})
