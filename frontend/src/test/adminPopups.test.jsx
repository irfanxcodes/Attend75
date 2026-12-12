import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../components/common/InstallBanner', () => ({ default: () => <div>install-popup</div> }))
vi.mock('../components/common/IOSInstallGuide', () => ({ default: () => <div>ios-install-popup</div> }))
vi.mock('../components/common/CollegeInterestWidget', () => ({ default: () => <div>college-popup</div> }))
vi.mock('../components/common/NotificationPromptBanner', () => ({ default: () => <div>notify-popup</div> }))

import StudentPopups from '../components/common/StudentPopups'
import { AppStateProvider } from '../store/AppStateProvider'
import { getCollegeConfig } from '../colleges/registry'
import { isAdminPath } from '../utils/adminPath'

const popups = ['install-popup', 'ios-install-popup', 'college-popup', 'notify-popup']
const at = (path, initialSession = null) => render(
  <AppStateProvider initialSession={initialSession}>
    <MemoryRouter initialEntries={[path]}><StudentPopups /></MemoryRouter>
  </AppStateProvider>,
)

describe('student popups', () => {
  it.each(['/bunk', '/bunk/login', '/bunk-monitor'])('are hidden on the admin page %s', (path) => {
    at(path)
    popups.forEach((text) => expect(screen.queryByText(text)).toBeNull())
  })

  it.each(['/app/dashboard', '/login', '/'])('still show for students on %s', (path) => {
    at(path)
    popups.forEach((text) => expect(screen.getByText(text)).toBeTruthy())
  })

  it('does not offer ICFAI interest or push prompts to CMR students', () => {
    at('/app/dashboard', {
      id: '24CMR0001',
      rollNumber: '24CMR0001',
      name: 'CMR Student',
      token: 'cmr-token',
      collegeId: 'cmr',
      capabilities: getCollegeConfig('cmr').capabilities,
    })

    expect(screen.getByText('install-popup')).toBeTruthy()
    expect(screen.getByText('ios-install-popup')).toBeTruthy()
    expect(screen.queryByText('college-popup')).toBeNull()
    expect(screen.queryByText('notify-popup')).toBeNull()
  })

  it('does not treat lookalike student paths as admin', () => {
    expect(isAdminPath('/bunker')).toBe(false)
    expect(isAdminPath('/app/bunk')).toBe(false)
  })
})
