import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

const navigate = vi.fn()

vi.mock('react-router-dom', () => ({
  useNavigate: () => navigate,
}))

import Loading from '../pages/Loading'

it('opens the dashboard immediately without an artificial timer', () => {
  vi.useFakeTimers()
  render(<Loading />)

  expect(navigate).toHaveBeenCalledWith('/dashboard', { replace: true })
  expect(vi.getTimerCount()).toBe(0)
  vi.useRealTimers()
})
