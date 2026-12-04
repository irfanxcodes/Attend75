import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const loginMock = vi.fn()

vi.mock('../hooks/useAppStore', () => ({
  default: () => ({
    actions: {
      setAuthSession: vi.fn(),
      setAttendanceData: vi.fn(),
    },
  }),
}))

vi.mock('../services/attendanceApi', () => ({
  login: (...args) => loginMock(...args),
  loginWithFirebase: vi.fn(),
  linkFirebaseCredentials: vi.fn(),
  isFirebaseAuthError: () => false,
  isPortalCredentialError: () => false,
}))

vi.mock('../services/firebaseAuth', () => ({
  signInWithGoogleAndGetIdToken: vi.fn(),
  signOutFirebaseUser: vi.fn(),
}))

import Login from '../pages/Login'

describe('Login credential handling', () => {
  beforeEach(() => {
    localStorage.clear()
    loginMock.mockReset()
  })

  it('restores only the login ID and deletes any legacy saved password', () => {
    localStorage.setItem('attend75.rememberedLoginId', 'ROLL1')
    localStorage.setItem('attend75.rememberedPassword', 'plaintext-password')

    render(<MemoryRouter><Login /></MemoryRouter>)

    expect(screen.getByPlaceholderText('Roll number')).toHaveValue('ROLL1')
    expect(screen.getByPlaceholderText('Enter your password')).toHaveValue('')
    expect(localStorage.getItem('attend75.rememberedPassword')).toBeNull()
    expect(loginMock).not.toHaveBeenCalled()
  })
})
