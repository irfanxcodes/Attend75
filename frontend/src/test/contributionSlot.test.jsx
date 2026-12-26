import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MotionGlobalConfig } from 'framer-motion'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ user: null, session: null }))
vi.mock('../hooks/useAppStore', () => ({
  default: () => ({ state: { session: store.session, user: store.user } }),
}))
const api = vi.hoisted(() => ({ fetchLivePosts: vi.fn(), sendDashboardPost: vi.fn() }))
vi.mock('../services/dashboardPostsApi', () => api)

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
import { resetLivePostsCache } from '../components/support/useLivePosts'
import {
  HOLD_MS,
  SLIDE_MS,
  SLOT_LOOKS,
  eventProblem,
  formatTimeSlot,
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
  resetLivePostsCache()
  // By default nothing is live and the fetch never settles, so the tests
  // that do not care about posts see the invite cards.
  api.fetchLivePosts.mockReset()
  api.fetchLivePosts.mockReturnValue(new Promise(() => {}))
  api.sendDashboardPost.mockReset()
  api.sendDashboardPost.mockResolvedValue({ id: 1, status: 'pending' })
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

// Day 20000 is Fri 4 Oct 2024 (see beforeEach); the event is the next day.
const EVENT = {
  id: 7,
  kind: 'event',
  club: 'Music Club',
  title: 'Open Mic Night',
  date: '2024-10-05',
  startTime: '17:00',
  endTime: '19:30',
  place: 'Seminar Hall',
  details: 'Bring your guitar.',
  showUntil: new Date(DAY * 20001 + 20 * 3600000).toISOString(),
}
const MESSAGE = { id: 9, kind: 'message', text: 'The library AC is great now', anonymous: true, name: null, postedAt: null }

function showCard(name) {
  fireEvent.click(screen.getByRole('button', { name: 'Show ' + (name === 'event' ? 'club events' : 'messages') }))
}

function openForm(name) {
  render(<ContributionSlot />)
  showCard(name)
  fireEvent.click(screen.getByRole('button', { name: name === 'event' ? 'Add your club event' : 'Write a message, signed or anonymous' }))
  return screen.getByRole('dialog')
}

function fillEvent(dialog, overrides = {}) {
  const values = { club: 'Music Club', title: 'Open Mic Night', date: '2024-10-05', from: '17:00', to: '19:30', where: 'Seminar Hall', ...overrides }
  fireEvent.change(within(dialog).getByPlaceholderText('Your Club'), { target: { value: values.club } })
  fireEvent.change(within(dialog).getByPlaceholderText('e.g. Pitch Night'), { target: { value: values.title } })
  fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: values.date } })
  fireEvent.change(within(dialog).getByLabelText('From'), { target: { value: values.from } })
  fireEvent.change(within(dialog).getByLabelText(/^To/), { target: { value: values.to } })
  fireEvent.change(within(dialog).getByPlaceholderText('e.g. Seminar Hall'), { target: { value: values.where } })
}

describe('sending a club event or a message for approval', () => {
  it('asks for the club, date, time slot and how long it shows, then sends it for approval', async () => {
    const dialog = openForm('event')
    expect(within(dialog).getByText('Add your club event')).toBeInTheDocument()
    expect(within(dialog).getByText(/checks it first\. Once approved, it shows on every student/)).toBeInTheDocument()
    // The slot holds while the form is open.
    wait(30000)
    expect(shownIndex()).toBe(1)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for approval' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Add the club name.')
    expect(api.sendDashboardPost).not.toHaveBeenCalled()

    fillEvent(dialog)
    // By default it shows until the event ends.
    expect(within(dialog).getByText('Shows until Sat 5 Oct, 7:30 PM once approved.')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for approval' }))
    await flush()

    expect(api.sendDashboardPost).toHaveBeenCalledWith('tok', 'event', {
      club: 'Music Club',
      title: 'Open Mic Night',
      date: '2024-10-05',
      startTime: '17:00',
      endTime: '19:30',
      place: 'Seminar Hall',
      details: null,
      showUntil: new Date('2024-10-05T19:30').toISOString(),
    })
    expect(screen.getByRole('dialog')).toHaveTextContent('Sent for approval')
  })

  it('lets the student pick their own show-until time', async () => {
    const dialog = openForm('event')
    fillEvent(dialog, { to: '' })
    fireEvent.click(within(dialog).getByLabelText('Pick a time'))
    const until = within(dialog).getByLabelText('Show it until', { selector: 'input' })
    // Prefilled with the end of the event day, since there is no end time.
    expect(until).toHaveValue('2024-10-05T23:59')
    fireEvent.change(until, { target: { value: '2024-10-05T12:00' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for approval' }))
    await flush()
    expect(api.sendDashboardPost).toHaveBeenCalledWith('tok', 'event', expect.objectContaining({
      endTime: null,
      showUntil: new Date('2024-10-05T12:00').toISOString(),
    }))
  })

  it('checks the time slot and the show-until time', () => {
    const base = { club: 'A', title: 'B', date: '2024-10-05', startTime: '17:00', endTime: '', untilMode: 'end', until: '' }
    const now = new Date('2024-10-04T10:00').getTime()
    expect(eventProblem(base, now)).toBeNull()
    expect(eventProblem({ ...base, date: '2024-10-03' }, now)).toBe('The event date has already passed.')
    expect(eventProblem({ ...base, startTime: '' }, now)).toBe('Add the start time.')
    expect(eventProblem({ ...base, endTime: '16:00' }, now)).toBe('The end time should be after the start time.')
    expect(eventProblem({ ...base, date: '2024-10-04', endTime: '09:00', startTime: '08:00' }, now)).toBe('This event has already ended.')
    expect(eventProblem({ ...base, untilMode: 'pick', until: '2024-10-04T09:00' }, now)).toBe('The show-until time should be later than now.')
    expect(eventProblem({ ...base, untilMode: 'pick', until: '2025-01-01T09:00' }, now)).toBe('It can show for at most 60 days.')
    // 60 days ahead, until late that day, is fine; a day later is not.
    expect(eventProblem({ ...base, date: '2024-12-03', untilMode: 'pick', until: '2024-12-03T23:59' }, now)).toBeNull()
    expect(eventProblem({ ...base, date: '2024-12-04' }, now)).toBe('Events can be at most 60 days away.')
    expect(formatTimeSlot('11:00', '13:30')).toBe('11 AM – 1:30 PM')
    expect(formatTimeSlot('17:00', '19:30')).toBe('5–7:30 PM')
    expect(formatTimeSlot('09:15', '')).toBe('9:15 AM')
  })

  it('sends an anonymous message without a name', async () => {
    const dialog = openForm('message')
    fireEvent.click(within(dialog).getByLabelText('Anonymous'))
    expect(within(dialog).getByText("Your name won't be shown or saved with this message.")).toBeInTheDocument()
    fireEvent.change(within(dialog).getByPlaceholderText("Say what's on your mind"), { target: { value: '  The library AC is great now ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for approval' }))
    await flush()
    expect(api.sendDashboardPost).toHaveBeenCalledWith('tok', 'message', { text: 'The library AC is great now', anonymous: true })
  })

  it('sends a signed message, and shows the error if sending fails', async () => {
    api.sendDashboardPost.mockRejectedValueOnce(new Error('You have 3 posts waiting for the team.'))
    const dialog = openForm('message')
    expect(within(dialog).getByText('Shown as SHAIK SAMEER.')).toBeInTheDocument()
    fireEvent.change(within(dialog).getByPlaceholderText("Say what's on your mind"), { target: { value: 'Hello' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for approval' }))
    await flush()
    expect(within(dialog).getByRole('alert')).toHaveTextContent('You have 3 posts waiting for the team.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send for approval' }))
    await flush()
    expect(api.sendDashboardPost).toHaveBeenLastCalledWith('tok', 'message', { text: 'Hello', anonymous: false })
  })

  it('asks guests to log in instead of posting', () => {
    store.user = { rollNumber: 'DEMO123', name: 'Guest', authProvider: 'demo' }
    render(
      <MemoryRouter initialEntries={['/app/dashboard']}>
        <Routes>
          <Route path="/app/dashboard" element={<ContributionSlot />} />
          <Route path="/login" element={<p>Login page</p>} />
        </Routes>
      </MemoryRouter>,
    )
    showCard('event')
    fireEvent.click(screen.getByRole('button', { name: 'Add your club event' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Log in to add your club event')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Log in' }))
    expect(screen.getByText('Login page')).toBeInTheDocument()
    expect(api.sendDashboardPost).not.toHaveBeenCalled()
    expect(api.fetchLivePosts).toHaveBeenCalledWith({ token: null, collegeId: 'icfai' })
  })
})

describe('approved posts on the cards', () => {
  async function renderWith(posts) {
    api.fetchLivePosts.mockResolvedValue(posts)
    render(<ContributionSlot />)
    await flush()
  }

  it('shows the approved event and message instead of the invites', async () => {
    await renderWith({ event: EVENT, message: MESSAGE })
    expect(api.fetchLivePosts).toHaveBeenCalledWith({ token: 'tok', collegeId: 'icfai' })
    const event = screen.getByRole('button', { name: /^Club event: Open Mic Night, Music Club, Sat 5 Oct · 5–7:30 PM/, hidden: true })
    expect(event).toHaveAttribute('data-live')
    expect(event).toHaveTextContent('Open Mic Night')
    const message = screen.getByRole('button', { name: 'Anonymous message: The library AC is great now', hidden: true })
    expect(message).toHaveTextContent('The library AC is great now')
    expect(screen.queryByRole('button', { name: 'Add your club event', hidden: true })).toBeNull()
  })

  it('opens the event in full, with a way to add your own', async () => {
    await renderWith({ event: EVENT, message: null })
    showCard('event')
    fireEvent.click(screen.getByRole('button', { name: /^Club event: Open Mic Night/ }))
    await flush()
    const dialog = screen.getByRole('dialog')
    for (const text of ['Music Club', 'Open Mic Night', 'Sat 5 Oct', '5–7:30 PM', 'Seminar Hall', 'Bring your guitar.']) {
      expect(dialog).toHaveTextContent(text)
    }
    fireEvent.click(within(dialog).getByRole('button', { name: '+ Add your club event' }))
    expect(within(screen.getByRole('dialog')).getByPlaceholderText('Your Club')).toBeInTheDocument()
  })

  it('opens an anonymous message without a name', async () => {
    await renderWith({ event: null, message: MESSAGE })
    showCard('message')
    fireEvent.click(screen.getByRole('button', { name: /^Anonymous message:/ }))
    await flush()
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Anonymous note')
    expect(dialog).toHaveTextContent('The library AC is great now')
  })

  it('goes back to the invite once the event is past its show-until time', async () => {
    await renderWith({ event: { ...EVENT, showUntil: new Date(DAY * 20000 + 1800000).toISOString() }, message: null })
    expect(screen.getByRole('button', { name: 'Add your club event', hidden: true })).not.toHaveAttribute('data-live')
  })

  it('renders an approved event and message in every look', () => {
    for (const look of SLOT_LOOKS) {
      const { unmount } = render(
        <>
          <SlotInviteCard kind="event" look={look} post={EVENT} />
          <SlotInviteCard kind="message" look={look} post={{ ...MESSAGE, anonymous: false, name: 'SHAIK SAMEER' }} />
        </>,
      )
      expect(screen.getByRole('button', { name: /^Club event: Open Mic Night/ })).toHaveTextContent('Open Mic Night')
      const message = screen.getByRole('button', { name: 'Message from SHAIK SAMEER: The library AC is great now' })
      expect(message).toHaveTextContent('SHAIK SAMEER')
      unmount()
    }
  })
})
