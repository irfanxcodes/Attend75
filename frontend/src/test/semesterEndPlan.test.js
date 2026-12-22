import { describe, expect, it } from 'vitest'
import { calculatePrediction, calculateSubjectPlan, enrichSubjectsWithPercentage } from '../utils/calculations'

const subject = (attended, conducted, remainingClasses) =>
  enrichSubjectsWithPercentage([{ attendedClasses: attended, totalClasses: conducted, remainingClasses }])[0]

describe('semester-end plan when classes left is known', () => {
  it('LCM 0/2 with 46 left: attend 36, can miss 10 (shows Can miss)', () => {
    const plan = calculateSubjectPlan(subject(0, 2, 46), 75)
    expect(plan.toAttend).toBe(36)
    expect(plan.canMiss).toBe(10)
    expect(plan.showCanMiss).toBe(true)
  })

  it('shows To attend when every remaining class is needed', () => {
    // 32/45 with 3 left: needs 36 of 48 -> attend 4 > 3 left -> cannot reach
    const short = calculateSubjectPlan(subject(32, 45, 3), 75)
    expect(short.cannotReach).toBe(true)
    // 33/45 with 3 left: needs 36 -> attend all 3, can miss 0
    const tight = calculateSubjectPlan(subject(33, 45, 3), 75)
    expect(tight.toAttend).toBe(3)
    expect(tight.canMiss).toBe(0)
    expect(tight.showCanMiss).toBe(false)
  })

  it('follows the selected target', () => {
    // 80% of 48 = 38.4 -> 39 needed
    const plan = calculateSubjectPlan(subject(0, 2, 46), 80)
    expect(plan.toAttend).toBe(39)
    expect(plan.canMiss).toBe(7)
  })

  it('overall sums per-subject numbers and shows Can miss', () => {
    const subjects = [subject(0, 2, 46), subject(0, 3, 45)]
    const prediction = calculatePrediction(subjects, 75)
    expect(prediction.semesterEnd).toBe(true)
    expect(prediction.canMiss).toBe(10 + 9)
    expect(prediction.showCanMiss).toBe(true)
  })
})

describe('TBD subjects keep the current method', () => {
  it('uses the running formula when classes left is unknown', () => {
    const plan = calculateSubjectPlan(subject(0, 2, null), 75)
    expect(plan.semesterEnd).toBe(false)
    expect(plan.toAttend).toBe(6) // 6/8 = 75%
    expect(plan.showCanMiss).toBe(false)
  })

  it('overall falls back to the current method if any subject is TBD', () => {
    const prediction = calculatePrediction([subject(0, 2, 46), subject(0, 6, null)], 75)
    expect(prediction.semesterEnd).toBe(false)
    expect(prediction.toAttend).toBe(24) // 0/8 -> 24 in a row
  })
})
