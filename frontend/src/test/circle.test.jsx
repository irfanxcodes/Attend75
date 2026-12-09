import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../hooks/useAppStore', () => ({
  default: () => ({ state: { session: { token: 'tok' } } }),
}))

const api = vi.hoisted(() => ({
  getCircleStatus: vi.fn(),
  getCircle: vi.fn(),
  discoverClassmates: vi.fn(),
  sendFriendRequest: vi.fn(),
  respondToRequest: vi.fn(),
  removeFriend: vi.fn(),
  requestCircleAccess: vi.fn(),
}))
vi.mock('../services/circleApi', () => api)

import Circle from '../pages/Circle'

const REQUEST = { rollNumber: 'S005', name: 'Esha Verma' }
const overview = (over = {}) => ({ locked: true, friendCount: 0, friends: [], incoming: [REQUEST], outgoing: [], ...over })
const status = (access) => ({ access, incomingRequests: 1, priceInr: 49 })

function renderPage() {
  return render(<MemoryRouter><Circle /></MemoryRouter>)
}

describe('Friend Circle', () => {
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset())
    window.scrollTo = vi.fn()
    window.localStorage.setItem('attend75.circleIntroSeen', '1')
  })

  it('asks a free student to pay when they press Accept, and does not accept', async () => {
    api.getCircleStatus.mockResolvedValue(status('none'))
    api.getCircle.mockResolvedValue(overview())
    renderPage()
    fireEvent.click(await screen.findByLabelText('Accept Esha Verma'))
    expect(await screen.findByText(/Unlock Friend Circle to accept Esha Verma/)).toBeTruthy()
    expect(screen.getByText('Yeah, I have made the payment')).toBeTruthy()
    expect(api.respondToRequest).not.toHaveBeenCalled()
  })

  it('lets a free student decline without paying', async () => {
    api.getCircleStatus.mockResolvedValue(status('none'))
    api.getCircle.mockResolvedValue(overview())
    api.respondToRequest.mockResolvedValue({})
    renderPage()
    fireEvent.click(await screen.findByLabelText('Decline Esha Verma'))
    await waitFor(() => expect(api.respondToRequest).toHaveBeenCalledWith({ token: 'tok', rollNumber: 'S005', accept: false }))
  })

  it('accepts straight away for a paid student', async () => {
    api.getCircleStatus.mockResolvedValue(status('approved'))
    api.getCircle.mockResolvedValue(overview({ locked: false }))
    api.respondToRequest.mockResolvedValue({})
    renderPage()
    fireEvent.click(await screen.findByLabelText('Accept Esha Verma'))
    await waitFor(() => expect(api.respondToRequest).toHaveBeenCalledWith({ token: 'tok', rollNumber: 'S005', accept: true }))
    expect(screen.queryByText(/Unlock Friend Circle to accept/)).toBeNull()
  })

  it('searches for free, only after two letters, and sends a request', async () => {
    api.getCircleStatus.mockResolvedValue(status('none'))
    api.getCircle.mockResolvedValue(overview({ incoming: [] }))
    api.discoverClassmates.mockResolvedValue([{ rollNumber: 'S002', name: 'Bilal Khan', relation: 'none' }])
    api.sendFriendRequest.mockResolvedValue({})
    renderPage()
    const box = await screen.findByPlaceholderText('Search a classmate by name')
    fireEvent.change(box, { target: { value: 'b' } })
    await new Promise((r) => setTimeout(r, 400))
    expect(api.discoverClassmates).not.toHaveBeenCalled()
    fireEvent.change(box, { target: { value: 'bil' } })
    fireEvent.click(await screen.findByText('Add'))
    await waitFor(() => expect(api.sendFriendRequest).toHaveBeenCalledWith({ token: 'tok', rollNumber: 'S002' }))
  })

  it('hides friends\' attendance behind the paywall until unlocked', async () => {
    api.getCircleStatus.mockResolvedValue(status('none'))
    api.getCircle.mockResolvedValue(overview({ incoming: [], friendCount: 2 }))
    renderPage()
    fireEvent.click(await screen.findByText('My circle'))
    expect(await screen.findByText(/2 friends are in your circle/)).toBeTruthy()
    expect(screen.queryByText('Overall attendance')).toBeNull()
  })
})

describe('Friend Circle help line', () => {
  it('points students to Instagram on the payment card and the waiting card', async () => {
    api.getCircleStatus.mockResolvedValue({ access: 'pending', incomingRequests: 0, priceInr: 49 })
    api.getCircle.mockResolvedValue({ locked: true, friendCount: 0, friends: [], incoming: [], outgoing: [] })
    window.localStorage.setItem('attend75.circleIntroSeen', '1')
    window.scrollTo = vi.fn()
    render(<MemoryRouter><Circle /></MemoryRouter>)
    fireEvent.click(await screen.findByText('My circle'))
    expect(await screen.findByText('Waiting for approval')).toBeTruthy()
    const link = screen.getByText('Instagram')
    expect(link.getAttribute('href')).toContain('instagram.com')
    expect(link.parentElement.textContent).toContain('if you need a personal assistant')
  })
})

describe('Friend Circle rejection and request alerts', () => {
  it('tells a rejected student to message Instagram if they really paid', async () => {
    api.getCircleStatus.mockResolvedValue({ access: 'rejected', incomingRequests: 0, priceInr: 49 })
    api.getCircle.mockResolvedValue({ locked: true, friendCount: 0, friends: [], incoming: [], outgoing: [] })
    window.localStorage.setItem('attend75.circleIntroSeen', '1')
    render(<MemoryRouter><Circle /></MemoryRouter>)
    fireEvent.click(await screen.findByText('My circle'))
    expect(await screen.findByText(/We could not find your payment/)).toBeTruthy()
    expect(screen.getByText(/If you did make the payment, reach out to us on/)).toBeTruthy()
    expect(screen.getAllByText('Instagram')[0].getAttribute('href')).toContain('instagram.com')
    expect(screen.getByText('Yeah, I have made the payment')).toBeTruthy()   // can submit again
  })
})
