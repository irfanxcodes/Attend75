import { describe, expect, it } from 'vitest'
import { cellMatchesRoll, findPersonalRows, looksLikeStudentList, parseAsciiTables } from '../components/notices/personalRows'

// Same shape the backend stores (clean_text collapses runs of spaces).
const SEATING = `BBA S1(2030) ET Exam seating arrangement
Date: 05-12-2026 Time: 10:00 AM
+ -- + -- + -- + -- +
| S.No | Roll No | Name | Room No |
+ -- + -- + -- + -- +
| 1 | 24BBA001 | ASHA KUMARI | 204 |
| 2 | 24BBA002 | RAHUL VERMA | 204 |
| 3 | 24BBA003 | DEMO STUDENT | 205 |
+ -- + -- + -- + -- +
Students must carry their ID card.
+ -- + -- + -- + -- +
| 41 | 24BBA041 | PRIYA SHAH | 301 |
| 42 | 24BBA042 | KARAN RAO | 301 |
+ -- + -- + -- + -- +`

describe('parseAsciiTables', () => {
  it('splits tables and spots the header separator', () => {
    const tables = parseAsciiTables(SEATING)
    expect(tables).toHaveLength(2)
    expect(tables[0].headerSeparated).toBe(true)
    expect(tables[0].rows[0]).toEqual(['S.No', 'Roll No', 'Name', 'Room No'])
    expect(tables[1].rows).toHaveLength(2)
  })
})

describe('findPersonalRows', () => {
  it('returns only the student row, labelled by the header', () => {
    const { matches, rowCount } = findPersonalRows(SEATING, { rollNumber: '24bba003' })
    expect(rowCount).toBe(5)
    expect(matches).toHaveLength(1)
    expect(matches[0].matchedBy).toBe('roll')
    expect(matches[0].fields).toEqual([
      { label: 'S.No', value: '3', kind: 'serial' },
      { label: 'Roll No', value: '24BBA003', kind: 'roll' },
      { label: 'Name', value: 'DEMO STUDENT', kind: 'name' },
      { label: 'Room No', value: '205', kind: 'primary' },
    ])
  })

  it('reuses the header for continuation pages without one', () => {
    const { matches } = findPersonalRows(SEATING, { rollNumber: '24BBA042' })
    expect(matches[0].fields.find((f) => f.kind === 'primary')).toEqual({ label: 'Room No', value: '301', kind: 'primary' })
  })

  it('falls back to an exact name match only when the roll is absent', () => {
    expect(findPersonalRows(SEATING, { rollNumber: '99XYZ999', name: 'Demo Student' }).matches[0].matchedBy).toBe('name')
    expect(findPersonalRows(SEATING, { rollNumber: '99XYZ999', name: 'Demo' }).matches).toHaveLength(0)
  })

  it('does not match a roll that is only a prefix of another', () => {
    expect(findPersonalRows(SEATING, { rollNumber: '24BBA00' }).matches).toHaveLength(0)
  })

  it('handles notices without tables', () => {
    expect(findPersonalRows('Plain notice text', { rollNumber: '24BBA001' })).toEqual({ matches: [], tableCount: 0, rowCount: 0 })
  })
})

describe('cellMatchesRoll', () => {
  it('matches lists and ranges', () => {
    expect(cellMatchesRoll('24BBA001, 24BBA007', '24BBA007')).toBe(true)
    expect(cellMatchesRoll('24BBA001 - 24BBA060', '24BBA045')).toBe(true)
    expect(cellMatchesRoll('24BBA001 TO 24BBA060', '24BBA061')).toBe(false)
    expect(cellMatchesRoll('24BBA001-060', '24BBA030')).toBe(true)
    expect(cellMatchesRoll('24BCO001 - 24BCO060', '24BBA030')).toBe(false)
  })
})

describe('looksLikeStudentList', () => {
  it('recognises seating-style titles', () => {
    expect(looksLikeStudentList('BBA S1(2030) ET Exam seating arrangement_05-12-26_UI_M')).toBe(true)
    expect(looksLikeStudentList('Exam Sitting Arrangements')).toBe(true)
    expect(looksLikeStudentList('Fee payment reminder')).toBe(false)
  })
})
