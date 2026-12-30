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

const icfaiOnly = getAllColleges()

describe('college selection', () => {
  it('opens ICFAI directly because it is the only college', () => {
    expect(resolveInitialCollegeSelection({ storage: storageWith(), enabledColleges: icfaiOnly })).toEqual({
      collegeId: 'icfai',
      needsSelection: false,
      canChangeCollege: false,
    })
  })

  it('keeps the legacy remembered-login keys for ICFAI', () => {
    expect(rememberedLoginIdKey('icfai')).toBe('attend75.rememberedLoginId')
    expect(rememberedProfileKey('icfai')).toBe('attend75.rememberedProfile')
  })

  it('stores an ICFAI choice and refuses a college that does not exist', () => {
    const storage = storageWith()
    persistCollegeSelection('icfai', { storage, enabledColleges: icfaiOnly })
    expect(storage.getItem(SELECTED_COLLEGE_KEY)).toBe('icfai')
    expect(() => persistCollegeSelection('unknown', { storage, enabledColleges: icfaiOnly })).toThrow('Unknown college')
  })
})
