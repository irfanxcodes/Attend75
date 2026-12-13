import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'


describe('CMR first-time login experience', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.stubEnv('VITE_CMR_ENABLED', 'true')
    vi.resetModules()
  })

  afterEach(() => {
    localStorage.clear()
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('keeps a legacy ICFAI student on the unchanged login screen', async () => {
    localStorage.setItem('attend75.rememberedLoginId', 'ROLL1')
    const [{ default: Login }, { AppStateProvider }] = await Promise.all([
      import('../pages/Login'),
      import('../store/AppStateProvider'),
    ])

    render(
      <AppStateProvider>
        <MemoryRouter><Login /></MemoryRouter>
      </AppStateProvider>,
    )

    expect(screen.queryByRole('heading', { name: 'Select your college' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Attend75 × ICFAI' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change college' })).toBeInTheDocument()
    expect(screen.getByText('ROLL1')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Change college' }))
    expect(screen.getByRole('heading', { name: 'Select your college' })).toBeInTheDocument()
  })

  it('asks once, then shows A75 XCMR with a mobile-number login', async () => {
    const [{ default: Login }, { AppStateProvider }] = await Promise.all([
      import('../pages/Login'),
      import('../store/AppStateProvider'),
    ])

    render(
      <AppStateProvider>
        <MemoryRouter><Login /></MemoryRouter>
      </AppStateProvider>,
    )

    expect(screen.getByRole('heading', { name: 'Select your college' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /CMR Engineering College/i }))

    expect(screen.getByRole('heading', { name: 'Attend75 × CMR' })).toBeInTheDocument()
    expect(screen.getByLabelText('Registered mobile number')).toHaveAttribute('inputmode', 'numeric')
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change college' })).toBeInTheDocument()
    expect(localStorage.getItem('attend75.selectedCollege')).toBe('cmr')
  })
})
