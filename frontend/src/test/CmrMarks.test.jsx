import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCollegeConfig } from '../colleges/registry'
import Marks from '../pages/Marks'
import { AppStateProvider } from '../store/AppStateProvider'
import { fetchConsolidatedMarks, fetchGradeList, fetchMidExaminations } from '../services/attendanceApi'

vi.mock('../services/attendanceApi', () => ({
  fetchConsolidatedMarks: vi.fn(),
  fetchGradeList: vi.fn(),
  fetchMidExaminations: vi.fn(),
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
    fetchMidExaminations.mockResolvedValue({
      exams: [{ id: 'a'.repeat(32), title: 'III B.TECH I SEM R22 MID II' }],
      selected_exam: 'a'.repeat(32),
      title: 'III B.TECH I SEM R22 MID II',
      subjects: [{
        subject_code: 'CS101',
        subject_name: 'Programming',
        components: [
          { name: 'Mid Exam', value: '20/30', numeric_value: 20, max_value: 30 },
          { name: 'Assignment', value: '8/10', numeric_value: 8, max_value: 10 },
        ],
        total: 28,
        max_total: 40,
        marks_published: true,
        exam_date_time: '10 October, 2026 10:00 AM-11:30 AM',
        evaluator: 'Evaluator One',
      }],
    })
    fetchConsolidatedMarks.mockClear()
    fetchGradeList.mockClear()
  })

  it('shows CMR mid marks, assignment, schedule and evaluator without CGPA', async () => {
    render(
      <AppStateProvider initialSession={CMR_SESSION}>
        <MemoryRouter><Marks /></MemoryRouter>
      </AppStateProvider>,
    )

    await waitFor(() => expect(fetchMidExaminations).toHaveBeenCalled())
    expect(fetchConsolidatedMarks).not.toHaveBeenCalled()
    expect(fetchGradeList).not.toHaveBeenCalled()
    expect(screen.queryByText('CGPA')).not.toBeInTheDocument()
    expect(screen.getByText('Mid Examinations')).toBeInTheDocument()
    expect(screen.getByText('CS101')).toBeInTheDocument()
    expect(screen.getByText('20/30')).toBeInTheDocument()
    expect(screen.getByText('8/10')).toBeInTheDocument()
    expect(screen.getByText(/Evaluator: Evaluator One/)).toBeInTheDocument()
    expect(screen.getByText(/10 October, 2026/)).toBeInTheDocument()
  })
})
