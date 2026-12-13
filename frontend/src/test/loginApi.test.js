import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { login, revokeSession } from '../services/attendanceApi'
import {
  loadAttendanceSnapshot,
  loadPersistedSession,
  persistAttendanceSnapshot,
  persistSession,
} from '../services/sessionPersistence'

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn().mockResolvedValue(body),
  }
}

describe('login API security contract', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('starts only when login is called, polls, and never uses parse/login', async () => {
    fetch
      .mockResolvedValueOnce(jsonResponse({ status: 'pending', job_id: 'job-1' }, 202))
      .mockResolvedValueOnce(jsonResponse({
        status: 'success',
        data: {
          token: 'token-1',
          roll_number: 'ROLL1',
          student_name: 'Student',
          session_expires_at: '2030-01-01T00:00:00Z',
          attendance: [],
        },
      }))

    expect(fetch).not.toHaveBeenCalled()
    const promise = login({ username: 'roll1', password: ' password with spaces ' })
    await vi.advanceTimersByTimeAsync(0)
    const session = await promise

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(session.token).toBe('token-1')
    expect(session.expiresAt).toBe('2030-01-01T00:00:00Z')
    expect(fetch.mock.calls[0][1].body).toContain(' password with spaces ')
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({
      roll_number: 'roll1',
      college_id: 'icfai',
    })
    expect(fetch.mock.calls.map(([url]) => String(url)).some((url) => url.includes('/parse/login'))).toBe(false)
  })

  it('sends CMR explicitly and keeps backend capabilities on the session', async () => {
    fetch
      .mockResolvedValueOnce(jsonResponse({ status: 'pending', job_id: 'job-cmr' }, 202))
      .mockResolvedValueOnce(jsonResponse({
        status: 'success',
        data: {
          token: 'token-cmr',
          college_id: 'cmr',
          roll_number: '24CMR0001',
          student_name: 'CMR Student',
          session_expires_at: '2030-01-01T00:00:00Z',
          attendance: [],
          capabilities: {
            attendance: true,
            marks: true,
            attendance_history: false,
            faculty_contacts: false,
            grades: false,
            notices: false,
          },
        },
      }))

    const promise = login({ username: '9000000000', password: 'secret', collegeId: 'cmr' })
    await vi.advanceTimersByTimeAsync(0)
    const session = await promise

    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({
      roll_number: '9000000000',
      college_id: 'cmr',
    })
    expect(session).toMatchObject({
      collegeId: 'cmr',
      rollNumber: '24CMR0001',
      capabilities: {
        attendance: true,
        marks: true,
        attendanceHistory: false,
        facultyContacts: false,
        grades: false,
        notices: false,
      },
    })
  })

  it('polls immediately, then uses a short interval before backing off', async () => {
    fetch
      .mockResolvedValueOnce(jsonResponse({ status: 'pending', job_id: 'job-fast' }, 202))
      .mockResolvedValueOnce(jsonResponse({ status: 'pending' }))
      .mockResolvedValueOnce(jsonResponse({
        status: 'success',
        data: {
          token: 'token-fast',
          roll_number: 'ROLL1',
          session_expires_at: '2030-01-01T00:00:00Z',
          attendance: [],
        },
      }))

    const promise = login({ username: 'roll1', password: 'password' })
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(499)
    expect(fetch).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(1)
    await expect(promise).resolves.toMatchObject({ token: 'token-fast' })
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('cancels the backend job when the caller aborts', async () => {
    fetch
      .mockResolvedValueOnce(jsonResponse({ status: 'pending', job_id: 'job-cancel' }, 202))
      .mockResolvedValueOnce(jsonResponse({ status: 'success', cancelled: true }))

    const controller = new AbortController()
    const promise = login({ username: 'roll1', password: 'password' }, { signal: controller.signal })
    await Promise.resolve()
    await Promise.resolve()
    controller.abort()

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
    await Promise.resolve()
    expect(fetch.mock.calls.some(([url, options]) =>
      String(url).includes('/login/jobs/job-cancel') && options?.method === 'DELETE'
    )).toBe(true)
  })

  it('revokes the current backend token', async () => {
    fetch.mockResolvedValueOnce(jsonResponse({ status: 'success', data: { revoked: true } }))

    await expect(revokeSession('token-1')).resolves.toEqual({ revoked: true })
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/session/logout'),
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ token: 'token-1' }) }),
    )
  })
})

describe('server-issued session expiry', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2029-12-31T23:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    localStorage.clear()
  })

  it('persists and loads the server expiry without inventing savedAt', () => {
    persistSession({
      token: 'token-1',
      expiresAt: '2030-01-01T00:00:00Z',
      rollNumber: 'ROLL1',
      authProvider: 'guest',
    })

    const raw = localStorage.getItem('attend75.persistedSession')
    expect(raw).toContain('2030-01-01T00:00:00Z')
    expect(raw).not.toContain('savedAt')
    expect(loadPersistedSession()).toMatchObject({
      token: 'token-1',
      expiresAt: '2030-01-01T00:00:00Z',
      collegeId: 'icfai',
    })
  })

  it('keeps CMR persisted sessions and snapshots isolated from ICFAI', () => {
    persistSession({
      token: 'cmr-token',
      expiresAt: '2030-01-01T00:00:00Z',
      rollNumber: 'SAME1',
      authProvider: 'guest',
      collegeId: 'cmr',
    })
    persistAttendanceSnapshot(
      { subjects: [{ id: 'cmr-subject' }] },
      { rollNumber: 'SAME1', collegeId: 'cmr' },
    )

    expect(loadPersistedSession()).toMatchObject({ token: 'cmr-token', collegeId: 'cmr' })
    expect(loadAttendanceSnapshot({ rollNumber: 'SAME1', collegeId: 'cmr' })?.subjects)
      .toEqual([{ id: 'cmr-subject' }])
    expect(loadAttendanceSnapshot({ rollNumber: 'SAME1', collegeId: 'icfai' })).toBeNull()
  })

  it('removes expired and legacy sessions', () => {
    localStorage.setItem('attend75.persistedSession', JSON.stringify({ token: 'old', savedAt: Date.now() }))
    expect(loadPersistedSession()).toBeNull()
    expect(localStorage.getItem('attend75.persistedSession')).toBeNull()

    localStorage.setItem('attend75.persistedSession', JSON.stringify({
      token: 'expired', expiresAt: '2020-01-01T00:00:00Z',
    }))
    expect(loadPersistedSession()).toBeNull()
  })
})
