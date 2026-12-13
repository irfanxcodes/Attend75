import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  getCircleRequests: vi.fn(),
  getCircleSummary: vi.fn(),
  decideCircleRequest: vi.fn(),
  grantCircleAccess: vi.fn(),
}))
vi.mock('../services/adminApi', () => api)

import CircleAccessPage from '../components/admin/CircleAccessPage'

const SUMMARY = {
  pending: 2, approved: 5, rejected: 1, newRequests24h: 2, approvedLast7d: 3, estimatedRevenueInr: 245, priceInr: 49,
  friendPairs: 4, studentsInACircle: 6, friendRequestsWaiting: 3, friendRequestsDeclined: 1,
}
const ROW = {
  rollNumber: '24BBA001', studentName: 'Asha Rao', program: 'BBA', semester: 'Semester - V', lastSeenAt: '2026-12-09T09:00:00',
  payerName: 'ASHA R RAO', utrReference: 'T2612090001', utrAlsoUsedBy: [], status: 'pending',
  requestedAt: '2026-12-09T10:00:00', decidedAt: null, friends: 0, requestsSent: 0, requestsReceived: 0,
}

describe('Admin Friend Circle page', () => {
  beforeEach(() => {
    Object.values(api).forEach((fn) => fn.mockReset())
    api.getCircleSummary.mockResolvedValue(SUMMARY)
    api.getCircleRequests.mockResolvedValue({ requests: [ROW] })
  })

  it('shows the payer name, transaction id, queue and estimated income', async () => {
    render(<CircleAccessPage />)
    expect(await screen.findByText('ASHA R RAO')).toBeTruthy()
    expect(screen.getByText('T2612090001')).toBeTruthy()
    expect(await screen.findByText('₹245')).toBeTruthy()
    expect(screen.getByText('Waiting for you')).toBeTruthy()
    expect(api.getCircleRequests).toHaveBeenCalledWith('pending', '', 'icfai')
  })

  it('warns when another student used the same transaction id', async () => {
    api.getCircleRequests.mockResolvedValue({ requests: [{ ...ROW, utrAlsoUsedBy: ['24BBA777'] }] })
    render(<CircleAccessPage />)
    expect(await screen.findByText(/Same transaction ID also used by 24BBA777/)).toBeTruthy()
  })

  it('approves a request and refreshes the list', async () => {
    api.decideCircleRequest.mockResolvedValue({})
    render(<CircleAccessPage />)
    fireEvent.click(await screen.findByText('Approve'))
    await waitFor(() => expect(api.decideCircleRequest).toHaveBeenCalledWith('24BBA001', 'approved', 'icfai'))
    await waitFor(() => expect(api.getCircleRequests.mock.calls.length).toBeGreaterThan(1))
  })

  it('searches by name, roll number or UTR', async () => {
    render(<CircleAccessPage />)
    await screen.findByText('ASHA R RAO')
    fireEvent.change(screen.getByPlaceholderText('Search name, roll number or UTR'), { target: { value: 'T2612' } })
    await waitFor(() => expect(api.getCircleRequests).toHaveBeenCalledWith('pending', 'T2612', 'icfai'))
  })

  it('grants access by roll number for someone who paid on Instagram', async () => {
    api.grantCircleAccess.mockResolvedValue({ rollNumber: '24BBA002', status: 'approved' })
    render(<CircleAccessPage />)
    await screen.findByText('ASHA R RAO')
    fireEvent.change(screen.getByPlaceholderText('Roll number'), { target: { value: '24bba002' } })
    fireEvent.change(screen.getByPlaceholderText('Name on payment (optional)'), { target: { value: 'Bilal' } })
    fireEvent.click(screen.getByText('Grant access'))
    await waitFor(() => expect(api.grantCircleAccess).toHaveBeenCalledWith('24bba002', 'Bilal', 'icfai'))
    expect(await screen.findByText('Access granted to 24BBA002.')).toBeTruthy()
  })

  it('shows the isolated CMR queue when the console is on CMR', async () => {
    render(<CircleAccessPage collegeId="cmr" />)
    await screen.findByText('ASHA R RAO')
    await waitFor(() => expect(api.getCircleSummary).toHaveBeenCalledWith('cmr'))
    await waitFor(() => expect(api.getCircleRequests).toHaveBeenCalledWith('pending', '', 'cmr'))
    expect(api.getCircleRequests).not.toHaveBeenCalledWith('pending', '', 'icfai')
  })

  it('shows the server message when a grant fails', async () => {
    api.grantCircleAccess.mockRejectedValue(new Error('No student with that roll number has logged in yet.'))
    render(<CircleAccessPage />)
    await screen.findByText('ASHA R RAO')
    fireEvent.change(screen.getByPlaceholderText('Roll number'), { target: { value: 'GHOST' } })
    fireEvent.click(screen.getByText('Grant access'))
    expect(await screen.findByText('No student with that roll number has logged in yet.')).toBeTruthy()
  })
})
