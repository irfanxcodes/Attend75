import { describe, expect, it } from 'vitest'
import { getAllColleges } from './registry'
import {
  SELECTED_COLLEGE_KEY,
  persistCollegeSelection,
  rememberedLoginIdKey,
  rememberedProfileKey,
  resolveInitialCollegeSelection,
} from './selection'

function storageWith(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  }
}

const bothColleges = getAllColleges()

describe('first-time college selection', () => {
  it('keeps legacy ICFAI automatic while offering an optional switch', () => {
    const storage = storageWith({ 'attend75.rememberedLoginId': 'ROLL1' })

    expect(resolveInitialCollegeSelection({ storage, enabledColleges: bothColleges })).toEqual({
      collegeId: 'icfai',
      needsSelection: false,
      canChangeCollege: true,
    })
  })

  it('asks a genuinely new browser to select once', () => {
    const storage = storageWith()

    expect(resolveInitialCollegeSelection({ storage, enabledColleges: bothColleges })).toEqual({
      collegeId: null,
      needsSelection: true,
      canChangeCollege: true,
    })
  })

  it('restores an explicit CMR choice and stores college-scoped remembered keys', () => {
    const storage = storageWith()
    persistCollegeSelection('cmr', { storage, enabledColleges: bothColleges })

    expect(storage.getItem(SELECTED_COLLEGE_KEY)).toBe('cmr')
    expect(resolveInitialCollegeSelection({ storage, enabledColleges: bothColleges })).toEqual({
      collegeId: 'cmr',
      needsSelection: false,
      canChangeCollege: true,
    })
    expect(rememberedLoginIdKey('icfai')).toBe('attend75.rememberedLoginId')
    expect(rememberedLoginIdKey('cmr')).toBe('attend75.rememberedLoginId:cmr')
    expect(rememberedProfileKey('cmr')).toBe('attend75.rememberedProfile:cmr')
  })

  it('keeps the current ICFAI login when CMR is not released', () => {
    const storage = storageWith()
    const icfaiOnly = bothColleges.filter((college) => college.id === 'icfai')

    expect(resolveInitialCollegeSelection({ storage, enabledColleges: icfaiOnly })).toEqual({
      collegeId: 'icfai',
      needsSelection: false,
      canChangeCollege: false,
    })
    expect(() => persistCollegeSelection('cmr', { storage, enabledColleges: icfaiOnly }))
      .toThrow('College is not enabled')
  })
})
