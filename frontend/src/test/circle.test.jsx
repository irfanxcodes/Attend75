import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../hooks/useAppStore', () => ({
  default: () => ({ state: { session: { token: 'tok' } } }),
}))

const api = vi.hoisted(() => ({
  getCircleStatus: vi.fn(),
  getCircle: vi.fn(),
  discoverPeople: vi.fn(),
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

  it('lets a free student accept a request without paying', async () => {
    api.getCircleStatus.mockResolvedValue(status('none'))
    api.getCircle.mockResolvedValue(overview())
    api.respondToRequest.mockResolvedValue({})
    renderPage()
    fireEvent.click(await screen.findByLabelText('Accept Esha Verma'))
    await waitFor(() => expect(api.respondToRequest).toHaveBeenCalledWith({ token: 'tok', rollNumber: 'S005', accept: true }))
    expect(screen.queryByText('Yeah, I have made the payment')).toBeNull()
    expect(screen.getByText(/that person can see your attendance/)).toBeTruthy()
  })

  it('lets a free student decline without paying', async () => {
    api.getCircleStatus.mockResolvedValue(status('none'))
    api.getCircle.mockResolvedValue(overview())
    api.respondToRequest.mockResolvedValue({})
    renderPage()
    fireEvent.click(await screen.findByLabelText('Decline Esha Verma'))
    await waitFor(() => expect(api.respondToRequest).toHaveBeenCalledWith({ token: 'tok', rollNumber: 'S005', accept: false }))
  })

  it('searches for free but asks a free student to pay before sending a request', async () => {
    api.getCircleStatus.mockResolvedValue(status('none'))
    api.getCircle.mockResolvedValue(overview({ incoming: [] }))
    api.discoverPeople.mockResolvedValue([{ id: 'p_S002', name: 'Bilal Khan', relation: 'none', classmate: true }])
    renderPage()
    const box = await screen.findByPlaceholderText('Search anyone by name')
    fireEvent.change(box, { target: { value: 'b' } })
    await new Promise((r) => setTimeout(r, 400))
    expect(api.discoverPeople).not.toHaveBeenCalled()   // needs two letters
    fireEvent.change(box, { target: { value: 'bil' } })
    fireEvent.click(await screen.findByText('Add'))
    expect(await screen.findByText(/Unlock Friend Circle to send Bilal Khan a request/)).toBeTruthy()
    expect(screen.getByText('Yeah, I have made the payment')).toBeTruthy()
    expect(api.sendFriendRequest).not.toHaveBeenCalled()
  })

  it('sends a request straight away for a paid student', async () => {
    api.getCircleStatus.mockResolvedValue(status('approved'))
    api.getCircle.mockResolvedValue(overview({ locked: false, incoming: [] }))
    api.discoverPeople.mockResolvedValue([{ id: 'p_S002', name: 'Bilal Khan', relation: 'none', classmate: true }])
    api.sendFriendRequest.mockResolvedValue({})
    renderPage()
    fireEvent.change(await screen.findByPlaceholderText('Search anyone by name'), { target: { value: 'bil' } })
    fireEvent.click(await screen.findByText('Add'))
    await waitFor(() => expect(api.sendFriendRequest).toHaveBeenCalledWith({ token: 'tok', personId: 'p_S002' }))
    expect(screen.queryByText(/Unlock Friend Circle to send/)).toBeNull()
  })

  it('shows the payment card if the server refuses a send the page thought was allowed', async () => {
    api.getCircleStatus.mockResolvedValue(status('approved'))   // stale: access was revoked meanwhile
    api.getCircle.mockResolvedValue(overview({ locked: false, incoming: [] }))
    api.discoverPeople.mockResolvedValue([{ id: 'p_S002', name: 'Bilal Khan', relation: 'none', classmate: true }])
    api.sendFriendRequest.mockRejectedValue(Object.assign(new Error('Unlock Friend Circle to send friend requests.'), { status: 403 }))
    renderPage()
    fireEvent.change(await screen.findByPlaceholderText('Search anyone by name'), { target: { value: 'bil' } })
    fireEvent.click(await screen.findByText('Add'))
    expect(await screen.findByText(/Unlock Friend Circle to send Bilal Khan a request/)).toBeTruthy()
  })

  it('lets a free student accept from the search results too', async () => {
    api.getCircleStatus.mockResolvedValue(status('none'))
    api.getCircle.mockResolvedValue(overview({ incoming: [] }))
    api.discoverPeople.mockResolvedValue([{ id: 'p_S005', name: 'Esha Verma', relation: 'incoming', classmate: false }])
    api.respondToRequest.mockResolvedValue({})
    renderPage()
    fireEvent.change(await screen.findByPlaceholderText('Search anyone by name'), { target: { value: 'esh' } })
    fireEvent.click(await screen.findByText('Accept'))
    await waitFor(() => expect(api.respondToRequest).toHaveBeenCalledWith({ token: 'tok', personId: 'p_S005', accept: true }))
    expect(api.sendFriendRequest).not.toHaveBeenCalled()
  })

  it('searches everyone at the college and marks your batch', async () => {
    api.getCircleStatus.mockResolvedValue(status('approved'))
    api.getCircle.mockResolvedValue(overview({ locked: false, incoming: [] }))
    api.discoverPeople.mockResolvedValue([
      { id: 'p_1', name: 'Sana Rao', relation: 'none', group: 'batch', classmate: true },
      { id: 'p_2', name: 'Sana Ali', relation: 'none', group: null, classmate: false },
    ])
    renderPage()
    expect(await screen.findByText('Type at least 2 letters to search everyone at your college.')).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText('Search anyone by name'), { target: { value: 'sana' } })
    expect(await screen.findByText('Sana Ali')).toBeTruthy()
    expect(screen.getByText('PEOPLE')).toBeTruthy()
    expect(screen.getAllByText('Your batch')).toHaveLength(1)
    expect(screen.getByText('Sana Rao').parentElement.textContent).toContain('Your batch')
    expect(screen.getByText('Sana Ali').parentElement.textContent).toBe('Sana Ali')
    expect(screen.queryByText('Your class')).toBeNull()
  })
  it('tells your section apart from the rest of your batch', async () => {
    api.getCircleStatus.mockResolvedValue(status('approved'))
    api.getCircle.mockResolvedValue(overview({ locked: false, incoming: [] }))
    api.discoverPeople.mockResolvedValue([
      { id: 'p_1', name: 'Sameer Ali', relation: 'none', group: 'section', classmate: true },
      { id: 'p_2', name: 'Sameer Khan', relation: 'none', group: 'batch', classmate: true },
      { id: 'p_3', name: 'Sameer Pasha', relation: 'none', group: null, classmate: false },
    ])
    renderPage()
    fireEvent.change(await screen.findByPlaceholderText('Search anyone by name'), { target: { value: 'sameer' } })
    expect(await screen.findByText('Sameer Pasha')).toBeTruthy()
    expect(screen.getByText('Sameer Ali').parentElement.textContent).toBe('Sameer AliYour section')
    expect(screen.getByText('Sameer Khan').parentElement.textContent).toBe('Sameer KhanYour batch')
    expect(screen.getByText('Sameer Pasha').parentElement.textContent).toBe('Sameer Pasha')
  })
  it('marks your class at CMR, and reads the older classmate flag', async () => {
    api.getCircleStatus.mockResolvedValue(status('approved'))
    api.getCircle.mockResolvedValue(overview({ locked: false, incoming: [] }))
    api.discoverPeople.mockResolvedValue([
      { id: 'p_1', name: 'Ravi Teja', relation: 'none', group: 'class', classmate: true },
      { id: 'p_2', name: 'Ravi Kumar', relation: 'none', classmate: true },
    ])
    renderPage()
    fireEvent.change(await screen.findByPlaceholderText('Search anyone by name'), { target: { value: 'ravi' } })
    expect(await screen.findByText('Ravi Kumar')).toBeTruthy()
    expect(screen.getAllByText('Your class')).toHaveLength(2)
  })
  it('says when nobody with that name has used Attend75', async () => {
    api.getCircleStatus.mockResolvedValue(status('none'))
    api.getCircle.mockResolvedValue(overview({ incoming: [] }))
    api.discoverPeople.mockResolvedValue([])
    renderPage()
    fireEvent.change(await screen.findByPlaceholderText('Search anyone by name'), { target: { value: 'zz' } })
    expect(await screen.findByText('Nobody with that name has used Attend75 yet.')).toBeTruthy()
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

describe('Friend list freshness', () => {
  it('shows when each friend\'s number was last saved and flags old ones', async () => {
    const recent = new Date(Date.now() - 2 * 3600 * 1000).toISOString().replace('Z', '')
    const old = new Date(Date.now() - 6 * 86400 * 1000).toISOString().replace('Z', '')
    api.getCircleStatus.mockResolvedValue({ access: 'approved', incomingRequests: 0, priceInr: 49 })
    api.getCircle.mockResolvedValue({
      locked: false, friendCount: 3, incoming: [], outgoing: [],
      friends: [
        { rollNumber: 'S1', name: 'Fresh Friend', attendancePercent: 80, updatedAt: recent },
        { rollNumber: 'S2', name: 'Old Friend', attendancePercent: 70, updatedAt: old },
        { rollNumber: 'S3', name: 'New Friend', attendancePercent: null, updatedAt: null },
      ],
    })
    window.localStorage.setItem('attend75.circleIntroSeen', '1')
    render(<MemoryRouter><Circle /></MemoryRouter>)
    fireEvent.click(await screen.findByText('My circle'))
    expect(await screen.findByText('Updated 2 h ago')).toBeTruthy()
    expect(screen.getByText(/Updated 6 d ago · refreshes when they open the app/)).toBeTruthy()
    expect(screen.getByText(/No attendance saved yet · refreshes when they open the app/)).toBeTruthy()
  })
})
