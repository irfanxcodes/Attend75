import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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

function renderLogin() {
  return render(<MemoryRouter><Login /></MemoryRouter>)
}

describe('Login credential handling', () => {
  beforeEach(() => {
    localStorage.clear()
    loginMock.mockReset()
  })

  it('restores only the login ID and deletes any legacy saved password', () => {
    localStorage.setItem('attend75.rememberedLoginId', 'ROLL1')
    localStorage.setItem('attend75.rememberedPassword', 'plaintext-password')

    renderLogin()

    expect(screen.getByText('ROLL1')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Enter your password')).toHaveValue('')
    expect(localStorage.getItem('attend75.rememberedPassword')).toBeNull()
    expect(loginMock).not.toHaveBeenCalled()
  })
})

describe('Login screen', () => {
  beforeEach(() => {
    localStorage.clear()
    loginMock.mockReset()
  })

  it('shows the A75 × ICFAI lockup without the old tagline', () => {
    renderLogin()
    expect(screen.getByRole('heading', { level: 1, name: 'Attend75 × ICFAI' })).toBeInTheDocument()
    expect(screen.queryByText(/study companion for IBS/i)).toBeNull()
  })

  it('keeps the form while the portal checks the details, with no skeleton', async () => {
    let rejectLogin
    loginMock.mockImplementation(() => new Promise((_resolve, reject) => { rejectLogin = reject }))
    renderLogin()

    fireEvent.change(screen.getByPlaceholderText('Roll number'), { target: { value: '25BBA0142' } })
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText('Checking your details...')).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading your dashboard' })).toBeNull()

    rejectLogin(Object.assign(new Error('Incorrect password. Please try again.'), { code: 'INCORRECT_PASSWORD' }))
    await waitFor(() => expect(screen.getByPlaceholderText('Enter your password')).toHaveAttribute('aria-invalid', 'true'))
    expect(screen.queryByRole('status', { name: 'Loading your dashboard' })).toBeNull()
  })

  it('shows the dashboard skeleton once the portal accepts the details, and Cancel returns to the form', async () => {
    loginMock.mockImplementation((_form, { signal, onAuthenticated }) => new Promise((_resolve, reject) => {
      onAuthenticated()
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
    }))
    renderLogin()

    fireEvent.change(screen.getByPlaceholderText('Roll number'), { target: { value: '25BBA0142' } })
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), { target: { value: 'secret' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('status', { name: 'Loading your dashboard' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('status', { name: 'Loading your dashboard' })).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByPlaceholderText('Enter your password')).toHaveValue('secret')
  })

  it('has a "Keep me signed in" switch that is on by default', () => {
    renderLogin()
    const toggle = screen.getByRole('switch', { name: 'Keep me signed in' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'false')
  })

  it.each([
    ['sends keepSignedIn by default', false, true],
    ['sends keepSignedIn off when the student turns it off', true, false],
  ])('%s', async (_name, turnOff, expected) => {
    loginMock.mockImplementation(() => new Promise(() => {}))
    renderLogin()
    if (turnOff) fireEvent.click(screen.getByRole('switch', { name: 'Keep me signed in' }))
    fireEvent.change(screen.getByPlaceholderText('Roll number'), { target: { value: '25BBA0142' } })
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), { target: { value: 'secret' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(loginMock).toHaveBeenCalled())
    expect(loginMock.mock.calls[0][0]).toMatchObject({ username: '25BBA0142', keepSignedIn: expected })
  })

  it('shows a welcome-back card with name and last attendance for a remembered student', () => {
    localStorage.setItem('attend75.rememberedLoginId', '25BBA0142')
    localStorage.setItem(
      'attend75.rememberedProfile',
      JSON.stringify({ rollNumber: '25BBA0142', name: 'IBRAN ANSARI', overallPercentage: 78.4, syncedAt: Date.now() }),
    )

    renderLogin()

    expect(screen.getByText('Welcome back')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Ibran.')
    expect(screen.getByText('78.4%')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Roll number')).toBeNull()
    expect(screen.getByRole('button', { name: 'Unlock dashboard' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Use another account' }))
    expect(screen.getByPlaceholderText('Roll number')).toHaveValue('')
  })

  it('puts an empty roll number error under that field and moves the cursor there', async () => {
    renderLogin()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    const input = screen.getByPlaceholderText('Roll number')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your roll number.')
    expect(input.closest('.group').className).toContain('animate-shake')
    await waitFor(() => expect(input).toHaveFocus())
    expect(loginMock).not.toHaveBeenCalled()
  })

  it('puts a wrong password error from the portal under the password field', async () => {
    loginMock.mockRejectedValue(Object.assign(new Error('Incorrect password. Please try again.'), { code: 'INCORRECT_PASSWORD' }))
    renderLogin()

    fireEvent.change(screen.getByPlaceholderText('Roll number'), { target: { value: '25BBA0142' } })
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    const password = screen.getByPlaceholderText('Enter your password')
    await waitFor(() => expect(password).toHaveAttribute('aria-invalid', 'true'))
    expect(screen.queryByRole('status', { name: 'Loading your dashboard' })).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('Incorrect password. Please try again.')
    expect(screen.getByPlaceholderText('Roll number')).not.toHaveAttribute('aria-invalid')
    await waitFor(() => expect(password).toHaveFocus())

    fireEvent.change(password, { target: { value: 'wrong2' } })
    expect(password).not.toHaveAttribute('aria-invalid')
  })
})
