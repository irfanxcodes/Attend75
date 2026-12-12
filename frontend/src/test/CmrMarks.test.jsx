import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCollegeConfig } from '../colleges/registry'
import Marks from '../pages/Marks'
import { AppStateProvider } from '../store/AppStateProvider'
import { fetchConsolidatedMarks, fetchGradeList } from '../services/attendanceApi'

vi.mock('../services/attendanceApi', () => ({
  fetchConsolidatedMarks: vi.fn(),
  fetchGradeList: vi.fn(),
  isSessionExpiredError: vi.fn(() => false),
}))

vi.mock('../services/sessionPersistence', () => ({
  loadMarksSnapshot: vi.fn(() => null),
  persistMarksSnapshot: vi.fn(),
}))

const CMR_SESSION = {
  id: '24CMR0001',
  rollNumber: '24CMR0001',
  name: 'CMR Student',
  token: 'cmr-token',
  collegeId: 'cmr',
  capabilities: getCollegeConfig('cmr').capabilities,
  semesters: [{ id: 'term-1', label: 'I Year I Semester' }],
  selectedSemester: 'term-1',
}

describe('CMR marks capabilities', () => {
  beforeEach(() => {
    fetchConsolidatedMarks.mockResolvedValue({
      subjects: [{
        subject_code: 'CS101',
        subject_name: 'Programming',
        components: [{ name: 'Mid I', value: '20', numeric_value: 20 }],
        total: 20,
        max_total: 60,
      }],
    })
    fetchGradeList.mockClear()
  })

  it('loads internal marks without requesting or showing CGPA', async () => {
    render(
      <AppStateProvider initialSession={CMR_SESSION}>
        <MemoryRouter><Marks /></MemoryRouter>
      </AppStateProvider>,
    )

    await waitFor(() => expect(fetchConsolidatedMarks).toHaveBeenCalled())
    expect(fetchGradeList).not.toHaveBeenCalled()
    expect(screen.queryByText('CGPA')).not.toBeInTheDocument()
    expect(screen.getByText('CS101')).toBeInTheDocument()
  })
})
