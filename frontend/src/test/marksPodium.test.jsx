import { describe, expect, it } from 'vitest'
import {
  componentMax,
  componentPct,
  endTermNeeded,
  internalOutOf60,
  internalsComplete,
  passStatus,
  rankSubjects,
  shortComponentName,
  latestVsAverage,
  testProgress,
  weightedAverage,
} from '../components/marks/marksUtils'

const comp = (name, numericValue, maxValue = null) => ({ name, numericValue, maxValue, value: String(numericValue) })
const FM = {
  total: 53.2,
  maxTotal: 60,
  units: '4',
  components: [comp('CP - I', 5), comp('CP - II', 5), comp('NCP - I', 12), comp('NCP - II', 17.2), comp('NCP - III', 14)],
}
const CCFA = {
  total: 33,
  maxTotal: 60,
  units: '4',
  components: [comp('CP - I', 3), comp('CP - II', 4), comp('NCP - I', 10), comp('NCP - II', 8), comp('NCP - III', 8)],
}

describe('component helpers', () => {
  it('uses the IBS maximums: CP 5, NCP I 15, NCP II 20, NCP III 15', () => {
    expect(shortComponentName('NCP - III')).toBe('NCP III')
    expect(componentMax(comp('CP - I', 3))).toBe(5)
    expect(componentMax(comp('CP - II', 3))).toBe(5)
    expect(componentMax(comp('NCP - I', 8))).toBe(15)
    expect(componentMax(comp('NCP - II', 8))).toBe(20)
    expect(componentMax(comp('NCP - III', 8))).toBe(15)
    expect(componentMax(comp('NCP - II', 8, 25))).toBe(25)
    expect(componentPct(comp('NCP - II', 10))).toBe(50)
    expect(componentPct(comp('CP - I', null))).toBeNull()
  })
})

describe('pass calculator', () => {
  it('marks 40+ internals as pass secured', () => {
    const fm = passStatus(FM)
    expect(fm.secured).toBe(true)
    expect(fm.paper).toBe(0)
  })
  it('29 internals needs 11/40, i.e. 28/100 in the paper', () => {
    const s = passStatus({ total: 29, maxTotal: 60, components: [] })
    expect(s.secured).toBe(false)
    expect(s.scaled).toBe(11)
    expect(s.paper).toBe(28)
  })
  it('rounds the paper mark up for fractional internals', () => {
    expect(passStatus({ total: 28.6, maxTotal: 60 }).paper).toBe(29) // 11.4 x 2.5 = 28.5
    expect(passStatus({ total: 32, maxTotal: 60 }).paper).toBe(20) // 8 x 2.5 = 20
  })
  it('gives paper marks for higher totals and flags impossible ones', () => {
    expect(endTermNeeded(CCFA).map((t) => [t.paper, t.possible])).toEqual([[18, true], [68, true], [105, false], [143, false]])
  })
  it('rescales internals that are not out of 60', () => {
    expect(internalOutOf60({ total: 15, maxTotal: 30 })).toBe(30)
  })
  it('knows when some tests are still unmarked', () => {
    expect(internalsComplete(FM)).toBe(true)
    expect(internalsComplete({ components: [comp('CP - I', 4), comp('NCP - I', null)] })).toBe(false)
  })
})

describe('latestVsAverage', () => {
  it('compares the latest test with the average of earlier ones', () => {
    // CSCL-like: CP I unknown max (8 > 5) is skipped; NCP I 80%, NCP II 39%, NCP III 87%
    const cscl = [comp('CP - I', 8), comp('NCP - I', 12), comp('NCP - II', 7.8), comp('NCP - III', 13)]
    const r = latestVsAverage(cscl)
    expect(r.direction).toBe('up')
    expect(r.latest.name).toBe('NCP III')
    expect(Math.round(r.average)).toBe(60)
    expect(latestVsAverage([comp('CP - I', 4)]).direction).toBe('steady')
  })
})

describe('test progress and pass state', () => {
  const cscl = { total: 40.8, maxTotal: 60, components: [comp('CP - I', 8), comp('NCP - I', 12), comp('NCP - II', 7.8), comp('NCP - III', 13)] }
  it('does not show "8 of 5": unknown max when the mark is above the default', () => {
    expect(componentMax(comp('CP - I', 8))).toBeNull()
  })
  it('is only secured once all five tests are in', () => {
    expect(testProgress(cscl)).toMatchObject({ marked: 4, missing: ['CP II'], complete: false })
    expect(passStatus(cscl)).toMatchObject({ secured: false, onTrack: true })
    expect(passStatus(FM)).toMatchObject({ secured: true, onTrack: false })
  })
  it('counts null marks as not uploaded', () => {
    const partial = { total: 20, maxTotal: 60, components: [comp('CP - I', 5), comp('NCP - I', 15), comp('CP - II', null)] }
    expect(testProgress(partial).marked).toBe(2)
    expect(passStatus(partial)).toMatchObject({ secured: false, onTrack: false, paper: 50 })
  })
})

describe('rankSubjects', () => {
  it('ranks by total, keeps colours by original order and separates pending', () => {
    const { ranked, pending } = rankSubjects([
      { subjectCode: 'CCFA', marks: CCFA },
      { subjectCode: 'X', marks: null },
      { subjectCode: 'FM', marks: FM },
    ])
    expect(ranked.map((s) => [s.subjectCode, s.rank])).toEqual([['FM', 1], ['CCFA', 2]])
    expect(ranked[1].color).toBe('#8EC5FF')
    expect(pending.map((s) => s.subjectCode)).toEqual(['X'])
    expect(Math.round(weightedAverage(ranked))).toBe(72)
  })
})
