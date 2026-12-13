import { describe, expect, it } from 'vitest'
import { buildBunkySteps } from '../components/common/bunky/bunkySteps'

const base = { overall: 76.9, target: 75, canMiss: 3, toAttend: 0, riskiest: { name: 'English', percentage: 70 } }

describe('buildBunkySteps', () => {
  it('quotes the student’s own numbers when they are safe', () => {
    const steps = buildBunkySteps(base)
    const overall = steps.find((s) => s.id === 'overall')
    expect(overall.mood).toBe('happy')
    expect(overall.title).toContain('76.9%')
    expect(overall.text).toContain('skip 3 classes')
    expect(steps[0].id).toBe('hello')
    expect(steps.at(-1).id).toBe('bye')
  })

  it('gets worried below the target and says how many classes to attend', () => {
    const overall = buildBunkySteps({ ...base, overall: 71, canMiss: 0, toAttend: 4 }).find((s) => s.id === 'overall')
    expect(overall.mood).toBe('worried')
    expect(overall.text).toContain('next 4 classes')
  })

  it('calls out the riskiest subject only when it is below target', () => {
    expect(buildBunkySteps(base).find((s) => s.id === 'subjects').title).toContain('English is at 70%')
    const fine = buildBunkySteps({ ...base, riskiest: { name: 'English', percentage: 82 } }).find((s) => s.id === 'subjects')
    expect(fine.mood).toBe('happy')
  })

  it('drops the subjects step with no subjects, and uses desktop targets', () => {
    expect(buildBunkySteps({ ...base, riskiest: null }).some((s) => s.id === 'subjects')).toBe(false)
    const desktop = buildBunkySteps({ ...base, isDesktop: true })
    const phone = buildBunkySteps(base)
    // Desktop shows the same dashboard cards as the phone, so the same steps
    expect(desktop.map((s) => s.id)).toEqual(phone.map((s) => s.id))
    expect(desktop.find((s) => s.id === 'target').target).toBe('[data-walkthrough="target-card"]')
    expect(desktop.find((s) => s.id === 'overall').target).toBe('[data-walkthrough="attendance-ring"]')
    // Only the tab bar differs: top bar on desktop, bottom bar on phones
    expect(desktop.find((s) => s.id === 'tabs').target).toBe('[data-walkthrough^="desktop-nav-"]')
    expect(phone.find((s) => s.id === 'tabs').target).toBe('[data-walkthrough^="nav-"]')
  })

  it('uses singular class for one', () => {
    expect(buildBunkySteps({ ...base, canMiss: 1 }).find((s) => s.id === 'overall').text).toContain('skip 1 class ')
  })
})
