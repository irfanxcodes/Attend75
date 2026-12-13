import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getCollegeConfig } from '../colleges/registry'
import History from '../pages/History'
import { fetchAttendanceHistory } from '../services/attendanceApi'
import { AppStateProvider } from '../store/AppStateProvider'

vi.mock('../services/attendanceApi', () => ({
  fetchAttendanceHistory: vi.fn(),
  fetchAttendanceStreak: vi.fn(),
  fetchFacultyContacts: vi.fn(),
  isSessionExpiredError: vi.fn(() => false),
  trackFeatureUsageEvent: vi.fn(),
}))

const CMR_SESSION = {
  id: '24CMR0001',
  rollNumber: '24CMR0001',
  name: 'CMR Student',
  token: 'cmr-token',
  collegeId: 'cmr',
  capabilities: getCollegeConfig('cmr').capabilities,
  selectedSemester: 'term-1',
}

describe('CMR class history calendar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date(2027, 0, 3, 10, 0, 0))
    fetchAttendanceHistory.mockResolvedValue({
      historyByDate: {
        '2027-01-04': [
          {
            date: '2027-01-04',
            subject: 'DAA',
            code: 'DAA',
            faculty: 'RAMANA REDDY',
            room: 'C-304',
            status: 'Scheduled',
            attended: null,
            startTime: '09:10',
            endTime: '10:10',
            start: '2027-01-04T09:10:00',
          },
        ],
        '2027-01-05': [
          {
            date: '2027-01-05',
            subject: 'WT',
            code: 'WT',
            faculty: 'SRAVANI',
            room: 'C-304',
            status: 'Present',
            attended: true,
            startTime: '10:10',
            endTime: '11:00',
            start: '2027-01-05T10:10:00',
          },
        ],
      },
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('shows CMR timetable details and an honest empty-day state', async () => {
    render(
      <AppStateProvider initialSession={CMR_SESSION}>
        <MemoryRouter><History /></MemoryRouter>
      </AppStateProvider>,
    )

    await waitFor(() => expect(fetchAttendanceHistory).toHaveBeenCalledWith({
      token: 'cmr-token',
      semesterId: 'term-1',
      programId: null,
    }))

    expect(screen.getByText('Class history')).toBeInTheDocument()
    expect(await screen.findByText('DAA')).toBeInTheDocument()
    expect(screen.getByText('RAMANA REDDY')).toBeInTheDocument()
    expect(screen.getAllByText('C-304').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Upcoming').length).toBeGreaterThan(0)
    expect(screen.getByText('Attendance has not been published yet')).toBeInTheDocument()
    expect(screen.getByText('1 class')).toBeInTheDocument()
    const previousWeek = screen.getByRole('button', { name: 'Previous week' })
    const nextWeek = screen.getByRole('button', { name: 'Next week' })
    expect(previousWeek).toBeInTheDocument()
    expect(screen.getByText('Jan 3 – 9, 2027')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Week agenda' }))
    expect(screen.getByText('WT')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Day view' })).toBeInTheDocument()

    fireEvent.click(nextWeek)
    expect(screen.getByText('Jan 10 – 16, 2027')).toBeInTheDocument()
    expect(screen.getByText('Nothing scheduled')).toBeInTheDocument()

    fireEvent.click(previousWeek)
    expect(screen.getByText('Jan 3 – 9, 2027')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Today' }))

    fireEvent.click(screen.getByRole('button', { name: /Sunday, January 3, 0 classes/i }))
    expect(screen.getByText('Nothing scheduled')).toBeInTheDocument()
    expect(screen.getByText('CMR has not listed any classes for this day.')).toBeInTheDocument()
  })
})
