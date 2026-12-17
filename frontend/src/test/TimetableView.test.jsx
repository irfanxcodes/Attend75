import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TimetableView from '../components/history/TimetableView'
import { AppStateProvider } from '../store/AppStateProvider'
import { fetchTimetable } from '../services/noticesApi'

vi.mock('../services/noticesApi', () => ({
  API_BASE_URL: 'https://api.attend75.xyz',
  fetchTimetable: vi.fn(),
  fetchTimetableCandidates: vi.fn(),
  refreshNotices: vi.fn(),
  selectTimetable: vi.fn(),
  setTimetableSection: vi.fn(),
  uploadTimetablePdf: vi.fn(),
}))

const SESSION = {
  id: '24FMUCHH014059',
  rollNumber: '24FMUCHH014059',
  name: 'Student',
  token: 'session-token',
  collegeId: 'icfai',
  selectedSemester: 'semester-6',
}

describe('TimetableView weekly count', () => {
  beforeEach(() => {
    sessionStorage.clear()
    vi.clearAllMocks()
  })

  it('derives the count from displayed classes instead of stale metadata', async () => {
    fetchTimetable.mockResolvedValue({
      noticeTitle: 'Semester-6 Time Table',
      noticeDate: '2026-12-17',
      totalClasses: 0,
      schedule: {
        Monday: [{
          day: 'Monday',
          time: '12:20 – 1:10 PM',
          course: 'IBDA',
          section: 'L',
          faculty: 'Kalepu Rajesh',
          room: 'BB-9',
        }],
      },
    })

    render(
      <AppStateProvider initialSession={SESSION}>
        <TimetableView token="session-token" />
      </AppStateProvider>,
    )

    await waitFor(() => expect(screen.getByText('IBDA')).toBeInTheDocument())
    expect(screen.getByText('1 class/week')).toBeInTheDocument()
    expect(screen.queryByText('0 classes/week')).not.toBeInTheDocument()
  })
})
