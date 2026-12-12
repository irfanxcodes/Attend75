import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import CollegeSelector from '../components/auth/CollegeSelector'
import BrandLockup from '../components/brand/BrandLockup'
import { getAllColleges } from '../colleges/registry'


describe('college selection and branding', () => {
  it('shows both released choices and returns the selected college id', () => {
    const onSelect = vi.fn()
    render(<CollegeSelector colleges={getAllColleges()} onSelect={onSelect} />)

    expect(screen.getByRole('heading', { name: 'Select your college' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /CMR Engineering College/i }))
    expect(onSelect).toHaveBeenCalledWith('cmr')
  })

  it('keeps the legacy brand by default and switches only when requested', () => {
    const { rerender } = render(<h1><BrandLockup /></h1>)
    expect(screen.getByRole('heading', { name: 'Attend75 × ICFAI' })).toBeInTheDocument()

    rerender(<h1><BrandLockup collegeId="cmr" /></h1>)
    expect(screen.getByRole('heading', { name: 'Attend75 × CMR' })).toBeInTheDocument()
  })
})
