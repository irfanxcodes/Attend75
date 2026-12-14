import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
    expect(screen.getByText('ROLL1')).toBeInTheDocument()
    expect(screen.getByText(/Not at/)).toHaveTextContent('Not at ICFAI / IBS?')
    expect(screen.getByRole('button', { name: 'Switch college' })).toBeInTheDocument()
  })

  it('switches college from the bottom sheet and keeps each college\'s remembered ID', async () => {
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

    fireEvent.click(screen.getByRole('button', { name: 'Switch college' }))
    const sheet = screen.getByRole('dialog', { name: 'Switch college' })
    expect(within(sheet).getByRole('button', { name: /ICFAI \/ IBS/ })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(within(sheet).getByRole('button', { name: /CMR Engineering College/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByRole('heading', { name: 'Select your college' })).not.toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Attend75 × CMR' })).toBeInTheDocument()
    expect(screen.getByLabelText('Registered mobile number')).toHaveAttribute('inputmode', 'numeric')
    expect(localStorage.getItem('attend75.selectedCollege')).toBe('cmr')

    fireEvent.click(screen.getByRole('button', { name: 'Switch college' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /ICFAI \/ IBS/ }))
    expect(await screen.findByRole('heading', { name: 'Attend75 × ICFAI' })).toBeInTheDocument()
    expect(await screen.findByText('ROLL1')).toBeInTheDocument()
  })

  it('closes the sheet with Escape without changing college', async () => {
    localStorage.setItem('attend75.selectedCollege', 'cmr')
    const [{ default: Login }, { AppStateProvider }] = await Promise.all([
      import('../pages/Login'),
      import('../store/AppStateProvider'),
    ])

    render(
      <AppStateProvider>
        <MemoryRouter><Login /></MemoryRouter>
      </AppStateProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Switch college' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('heading', { name: 'Attend75 × CMR' })).toBeInTheDocument()
    expect(localStorage.getItem('attend75.selectedCollege')).toBe('cmr')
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
    expect(screen.getByRole('button', { name: 'Switch college' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change college' })).not.toBeInTheDocument()
    expect(localStorage.getItem('attend75.selectedCollege')).toBe('cmr')
  })
})
