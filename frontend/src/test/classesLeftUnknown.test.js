import { describe, expect, it } from 'vitest'
import { calculatePrediction, enrichSubjectsWithPercentage } from '../utils/calculations'

describe('unknown planned total', () => {
  it('keeps classesLeft unknown instead of 0 and does not cap to-attend', () => {
    // LCM 0/2 and PM 0/3 with no planned total from the portal
    const subjects = enrichSubjectsWithPercentage([
      { id: 'lcm', totalClasses: 2, attendedClasses: 0, totalSessions: null, remainingClasses: null },
      { id: 'pm', totalClasses: 3, attendedClasses: 0, totalSessions: null, remainingClasses: null },
    ])
    expect(subjects[0].classesLeft).toBeNull()
    // (0 + x) / (5 + x) >= 0.75 -> x = 15
    expect(calculatePrediction(subjects, 75).toAttend).toBe(15)
  })

  it('still caps to-attend when remaining classes are known', () => {
    const subjects = enrichSubjectsWithPercentage([
      { id: 'lcm', totalClasses: 2, attendedClasses: 0, totalSessions: 30, remainingClasses: 4 },
    ])
    expect(subjects[0].classesLeft).toBe(4)
    expect(calculatePrediction(subjects, 75).toAttend).toBe(4)
  })

  it('treats a known 0 remaining as 0', () => {
    const [s] = enrichSubjectsWithPercentage([{ totalClasses: 30, attendedClasses: 10, remainingClasses: 0 }])
    expect(s.classesLeft).toBe(0)
  })
})
