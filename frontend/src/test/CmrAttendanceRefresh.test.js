import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchAttendance } from '../services/attendanceApi'
import {
  CMR_FOREGROUND_REFRESH_COOLDOWN_MS,
  fetchRestoredCmrAttendance,
  shouldRefreshCmrAttendanceOnForeground,
} from '../services/cmrAttendanceRefresh'

vi.mock('../services/attendanceApi', () => ({
  fetchAttendance: vi.fn(),
}))

describe('CMR attendance refresh lifecycle', () => {
  beforeEach(() => vi.clearAllMocks())

  it('reads refreshed CMR attendance during persisted-session restoration', async () => {
    fetchAttendance.mockResolvedValue({ attendanceData: { subjects: [{ id: 'fresh' }] } })

    const result = await fetchRestoredCmrAttendance({
      token: 'cmr-token',
      collegeId: 'cmr',
      selectedSemester: 'term-2',
      selectedProgram: null,
    })

    expect(fetchAttendance).toHaveBeenCalledWith({
      token: 'cmr-token',
      semesterId: 'term-2',
      programId: null,
      forceRefresh: false,
    })
    expect(result.attendanceData.subjects[0].id).toBe('fresh')
  })

  it('does not change the ICFAI restoration path', async () => {
    await expect(fetchRestoredCmrAttendance({ token: 'if-token', collegeId: 'icfai' })).resolves.toBeNull()
    expect(fetchAttendance).not.toHaveBeenCalled()
  })

  it('refreshes a foregrounded CMR app only after the cooldown', () => {
    const lastRefreshAt = 1_000
    expect(shouldRefreshCmrAttendanceOnForeground({
      collegeId: 'cmr',
      lastRefreshAt,
      now: lastRefreshAt + CMR_FOREGROUND_REFRESH_COOLDOWN_MS - 1,
    })).toBe(false)
    expect(shouldRefreshCmrAttendanceOnForeground({
      collegeId: 'cmr',
      lastRefreshAt,
      now: lastRefreshAt + CMR_FOREGROUND_REFRESH_COOLDOWN_MS,
    })).toBe(true)
    expect(shouldRefreshCmrAttendanceOnForeground({
      collegeId: 'icfai',
      lastRefreshAt,
      now: lastRefreshAt + CMR_FOREGROUND_REFRESH_COOLDOWN_MS,
    })).toBe(false)
  })
})
