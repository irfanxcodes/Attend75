import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { getCollegeConfig } from '../colleges/registry'
import SubjectRow from '../components/dashboard/SubjectRow'
import Sidebar from '../components/layout/Sidebar'
import { CapabilityRoute } from '../routes/AppRoutes'
import { AppStateProvider } from '../store/AppStateProvider'

vi.mock('../hooks/useCircleWaiting', () => ({ default: () => 0 }))

function sessionFor(collegeId) {
  const college = getCollegeConfig(collegeId)
  return {
    id: 'STUDENT1',
    rollNumber: 'STUDENT1',
    name: 'Student',
    portalName: 'Student',
    token: 'token',
    collegeId,
    capabilities: college.capabilities,
  }
}

function withCollege(ui, collegeId = 'cmr', path = '/app/dashboard') {
  return render(
    <AppStateProvider initialSession={sessionFor(collegeId)}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </AppStateProvider>,
  )
}

describe('college capability guards', () => {
  it('shows only supported navigation for CMR', async () => {
    withCollege(<Sidebar isCollapsed={false} onToggleCollapse={() => {}} />)

    await waitFor(() => expect(screen.getByText('History')).toBeInTheDocument())
    expect(screen.getByText('Dashboard')).toBeInTheDocument()
    expect(screen.getByText('Marks')).toBeInTheDocument()
    expect(screen.getByText('Profile')).toBeInTheDocument()
    expect(screen.getByText('Feed')).toBeInTheDocument()
    expect(screen.queryByText('Notices')).not.toBeInTheDocument()
    expect(screen.queryByText('Study')).not.toBeInTheDocument()
    expect(screen.getByText('Arcade')).toBeInTheDocument()
    expect(screen.getByText('Friend Circle')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /A\s*75\s*×\s*CMR/i })).toBeInTheDocument()
  })

  it('allows the CMR history route now that its calendar is supported', async () => {
    withCollege(
      <Routes>
        <Route
          path="/app/history"
          element={<CapabilityRoute capability="attendanceHistory"><div>history-calendar</div></CapabilityRoute>}
        />
        <Route path="/app/dashboard" element={<div>dashboard-safe</div>} />
      </Routes>,
      'cmr',
      '/app/history',
    )

    await waitFor(() => expect(screen.getByText('history-calendar')).toBeInTheDocument())
    expect(screen.queryByText('dashboard-safe')).not.toBeInTheDocument()
  })

  it('hides faculty-mail actions for CMR subjects', async () => {
    window.scrollTo = vi.fn()
    withCollege(
      <SubjectRow
        subject={{
          id: 'CS101',
          name: 'Programming',
          shortName: 'CS101',
          percentage: 50,
          attendedClasses: 5,
          totalClasses: 10,
          classesLeft: 10,
          maxPossiblePercentage: 75,
        }}
        selectedTarget={75}
        isDemo={false}
      />,
    )

    fireEvent.click(screen.getByRole('button', { expanded: false }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /mail faculty/i })).not.toBeInTheDocument())
  })
})
