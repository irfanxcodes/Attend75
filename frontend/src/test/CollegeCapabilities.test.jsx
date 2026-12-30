import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { getCollegeConfig } from '../colleges/registry'
import SubjectRow from '../components/dashboard/SubjectRow'
import DesktopNav from '../components/layout/DesktopNav'
import { CapabilityRoute } from '../routes/AppRoutes'
import { AppStateProvider } from '../store/AppStateProvider'

vi.mock('../hooks/useCircleWaiting', () => ({ default: () => 0 }))

function sessionFor(capabilityOverrides = {}) {
  const college = getCollegeConfig('icfai')
  return {
    id: 'STUDENT1',
    rollNumber: 'STUDENT1',
    name: 'Student',
    portalName: 'Student',
    token: 'token',
    collegeId: 'icfai',
    capabilities: { ...college.capabilities, ...capabilityOverrides },
  }
}

function withCapabilities(ui, capabilityOverrides = {}, path = '/app/dashboard') {
  return render(
    <AppStateProvider initialSession={sessionFor(capabilityOverrides)}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </AppStateProvider>,
  )
}

describe('college capability guards', () => {
  it('shows only supported navigation', async () => {
    withCapabilities(<DesktopNav />, { studyTools: false, notices: false })
    await waitFor(() => expect(screen.getByText('History')).toBeInTheDocument())
    expect(screen.getByText('Home')).toBeInTheDocument()
    expect(screen.getByText('Marks')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Me' })).toBeInTheDocument()
    expect(screen.queryByText('Notices')).not.toBeInTheDocument()
    expect(screen.queryByText('Study')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Arcade' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Attend75\s*×\s*ICFAI/i })).toBeInTheDocument()
  })

  it('allows the history route when the calendar is supported', async () => {
    withCapabilities(
      <Routes>
        <Route
          path="/app/history"
          element={<CapabilityRoute capability="attendanceHistory"><div>history-calendar</div></CapabilityRoute>}
        />
        <Route path="/app/dashboard" element={<div>dashboard-safe</div>} />
      </Routes>,
      {},
      '/app/history',
    )
    await waitFor(() => expect(screen.getByText('history-calendar')).toBeInTheDocument())
    expect(screen.queryByText('dashboard-safe')).not.toBeInTheDocument()
  })

  it('sends students away from a route their college does not support', async () => {
    withCapabilities(
      <Routes>
        <Route
          path="/app/history"
          element={<CapabilityRoute capability="attendanceHistory"><div>history-calendar</div></CapabilityRoute>}
        />
        <Route path="/app/dashboard" element={<div>dashboard-safe</div>} />
      </Routes>,
      { attendanceHistory: false },
      '/app/history',
    )
    await waitFor(() => expect(screen.getByText('dashboard-safe')).toBeInTheDocument())
    expect(screen.queryByText('history-calendar')).not.toBeInTheDocument()
  })

  it('hides faculty-mail actions when faculty contacts are not supported', async () => {
    window.scrollTo = vi.fn()
    withCapabilities(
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
      { facultyContacts: false },
    )
    fireEvent.click(screen.getByRole('button', { expanded: false }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /mail faculty/i })).not.toBeInTheDocument())
  })
})
