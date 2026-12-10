import { describe, expect, it } from 'vitest'
import { compactTimeAgo, isStale, timeAgo } from '../utils/timeAgo'

const NOW = Date.parse('2026-12-09T12:00:00Z')

describe('timeAgo', () => {
  it('reads server timestamps without a Z as UTC', () => {
    expect(timeAgo('2026-12-09T11:59:40', NOW)).toBe('just now')
    expect(timeAgo('2026-12-09T11:48:00', NOW)).toBe('12 min ago')
    expect(timeAgo('2026-12-09T09:00:00', NOW)).toBe('3 h ago')
    expect(timeAgo('2026-12-07T11:00:00', NOW)).toBe('2 d ago')
  })
  it('accepts timestamps that already carry a zone and handles empty input', () => {
    expect(timeAgo('2026-12-09T11:48:00Z', NOW)).toBe('12 min ago')
    expect(timeAgo('2026-12-09T17:18:00+05:30', NOW)).toBe('12 min ago')
    expect(timeAgo(null, NOW)).toBe('')
    expect(timeAgo('not a date', NOW)).toBe('')
  })
})

describe('isStale', () => {
  it('flags numbers older than three days, or never saved', () => {
    expect(isStale('2026-12-09T09:00:00', 3, NOW)).toBe(false)
    expect(isStale('2026-12-06T11:00:00', 3, NOW)).toBe(true)
    expect(isStale(null, 3, NOW)).toBe(true)
  })
})

describe('compactTimeAgo', () => {
  it('reads naive backend timestamps as UTC, not local time', () => {
    // Without the "Z" fix, an admin browser east of UTC (e.g. IST, +5:30)
    // would read a timestamp from 40 seconds ago as being in the future,
    // producing a negative/zero-clamped or wildly wrong "ago" value.
    expect(compactTimeAgo('2026-12-09T11:59:40', NOW)).toBe('just now')
    expect(compactTimeAgo('2026-12-09T11:48:00', NOW)).toBe('12m ago')
    expect(compactTimeAgo('2026-12-09T09:00:00', NOW)).toBe('3h ago')
    expect(compactTimeAgo('2026-12-07T11:00:00', NOW)).toBe('2d ago')
  })
  it('accepts timestamps that already carry a zone and handles empty input', () => {
    expect(compactTimeAgo('2026-12-09T11:48:00Z', NOW)).toBe('12m ago')
    expect(compactTimeAgo('2026-12-09T17:18:00+05:30', NOW)).toBe('12m ago')
    expect(compactTimeAgo(null, NOW)).toBe('')
    expect(compactTimeAgo('not a date', NOW)).toBe('')
  })
})
