import { describe, expect, it } from 'vitest'
import {
  DEFAULT_COLLEGE_ID,
  collegeSupports,
  getAllColleges,
  getCollegeConfig,
  getLoginEnabledColleges,
  resolveCollegeCapabilities,
} from './registry'


describe('college registry foundation', () => {
  it('keeps every missing legacy college value on ICFAI', () => {
    expect(DEFAULT_COLLEGE_ID).toBe('icfai')
    expect(getCollegeConfig()).toMatchObject({ id: 'icfai', brandLabel: 'A75 XIF', loginEnabled: true })
    expect(getCollegeConfig('')).toMatchObject({ id: 'icfai', loginLabel: 'Roll number' })
  })

  it('defines CMR separately but keeps it hidden during foundation work', () => {
    const cmr = getCollegeConfig('cmr')
    expect(cmr).toMatchObject({ id: 'cmr', brandLabel: 'A75 XCMR', loginEnabled: false })
    expect(cmr.capabilities).toMatchObject({
      attendance: true,
      marks: true,
      attendanceHistory: false,
      streak: false,
      facultyContacts: false,
      grades: false,
      calendar: false,
      notices: false,
      studyTools: false,
      friendCircle: true,
      arcade: true,
      pushNotifications: false,
      googleLinking: false,
    })
    expect(getLoginEnabledColleges().map((college) => college.id)).toEqual(['icfai'])
    expect(getAllColleges().map((college) => college.id)).toEqual(['icfai', 'cmr'])
  })

  it('normalizes backend snake-case capabilities for route and navigation guards', () => {
    const capabilities = resolveCollegeCapabilities('cmr', {
      attendance: true,
      marks: true,
      attendance_history: false,
      faculty_contacts: false,
      friend_circle: false,
    })

    expect(collegeSupports(capabilities, 'marks')).toBe(true)
    expect(collegeSupports(capabilities, 'attendanceHistory')).toBe(false)
    expect(collegeSupports(capabilities, 'facultyContacts')).toBe(false)
    expect(collegeSupports(capabilities, 'friendCircle')).toBe(false)
  })

  it('does not silently route an unknown college to ICFAI', () => {
    expect(() => getCollegeConfig('unknown')).toThrow('Unknown college')
  })
})
