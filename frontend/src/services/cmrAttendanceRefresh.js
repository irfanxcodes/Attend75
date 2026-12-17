import { fetchAttendance } from './attendanceApi'

export const CMR_FOREGROUND_REFRESH_COOLDOWN_MS = 60_000

/**
 * Session validation already forces DHONDI's profile to refresh. This follow-up
 * attendance request reads that freshly populated backend cache and returns the
 * rows to the browser instead of restoring an older local snapshot.
 */
export async function fetchRestoredCmrAttendance(session) {
  if (session?.collegeId !== 'cmr' || !session?.token) return null
  return fetchAttendance({
    token: session.token,
    semesterId: session.selectedSemester,
    programId: session.selectedProgram,
    forceRefresh: false,
  })
}

export function shouldRefreshCmrAttendanceOnForeground({
  collegeId,
  lastRefreshAt,
  now = Date.now(),
}) {
  return collegeId === 'cmr'
    && Number.isFinite(lastRefreshAt)
    && now - lastRefreshAt >= CMR_FOREGROUND_REFRESH_COOLDOWN_MS
}
