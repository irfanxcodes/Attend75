import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import AdminSidebar from '../components/admin/AdminSidebar'
import FeedbackPage from '../components/admin/FeedbackPage'
import AdminLogin from '../pages/admin/AdminLogin'

describe('responsive admin console', () => {
  it('keeps the navigation off-canvas on mobile and opens it as a drawer', () => {
    const { container, rerender } = render(
      <AdminSidebar activeSection="dashboard" feedbackCount={3} onNavigate={() => {}} onLogout={() => {}} />,
    )

    const aside = container.querySelector('aside')
    expect(aside.className).toContain('-translate-x-full')
    expect(aside.className).toContain('lg:translate-x-0')
    expect(screen.queryByText('Retention & Cohorts')).toBeNull()

    rerender(
      <AdminSidebar activeSection="dashboard" isOpen onClose={() => {}} onNavigate={() => {}} onLogout={() => {}} />,
    )
    expect(container.querySelector('aside').className).toContain('translate-x-0')
    expect(screen.getAllByLabelText('Close admin navigation')).toHaveLength(2)
  })

  it('does not show the unused Retention section in admin navigation', () => {
    render(<AdminSidebar activeSection="dashboard" onNavigate={() => {}} onLogout={() => {}} />)
    expect(screen.queryByText('Retention & Cohorts')).toBeNull()
  })

  it('shows only real feedback metrics and working actions', () => {
    render(
      <FeedbackPage
        feedback={[{ id: 'fb1', user_name: 'Student', message: 'The dashboard is not working', status: 'new', timestamp: new Date().toISOString() }]}
        totalCount={1}
        unreadCount={1}
        onRefresh={() => {}}
        isLoading={false}
      />,
    )

    expect(screen.getByText('Today')).toBeTruthy()
    expect(screen.getAllByText('Unread').length).toBeGreaterThan(0)
    expect(screen.getByText('Bug Ratio')).toBeTruthy()
    expect(screen.queryByText('Avg Response')).toBeNull()
    expect(screen.queryByText(/coming soon/i)).toBeNull()
    expect(screen.queryByText('★★★★★')).toBeNull()
    expect(screen.queryByText(/Export/i)).toBeNull()
    expect(screen.queryByText('Mark read')).toBeNull()
    expect(screen.getByText('↻ Refresh')).toBeTruthy()
  })

  it('does not prefill the admin username', () => {
    render(
      <MemoryRouter>
        <AdminLogin />
      </MemoryRouter>,
    )
    expect(screen.getByPlaceholderText('Enter admin username')).toHaveValue('')
  })
})
