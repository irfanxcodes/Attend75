import { describe, expect, it } from 'vitest'
import { prettifyNoticeTitle } from '../components/notices/noticeTitle'
import { findRowContext } from '../components/notices/personalRows'

describe('prettifyNoticeTitle', () => {
  it('turns a portal filename into a title plus facts', () => {
    const t = prettifyNoticeTitle('BBA S5(2028) ET Exam seating arrangement_27-11-26_OM_M')
    expect(t.title).toBe('Exam seating arrangement')
    expect(t.program).toBe('BBA')
    expect(t.semester).toBe(5)
    expect(t.batch).toBe('2028')
    expect(t.exam).toBe('End-term')
    expect(t.date.getFullYear()).toBe(2026)
    expect(t.date.getMonth()).toBe(10)
    expect(t.date.getDate()).toBe(27)
    expect(t.changed).toBe(true)
  })

  it('leaves ordinary titles alone', () => {
    const t = prettifyNoticeTitle('Holiday on account of Diwali')
    expect(t.title).toBe('Holiday on account of Diwali')
    expect(t.changed).toBe(false)
    expect(t.program).toBeNull()
  })

  it('handles mid-term codes and other programs', () => {
    const t = prettifyNoticeTitle('BA-LLB(Hons) S3 MT Room allotment')
    expect(t.program).toBe('BA-LLB(Hons)')
    expect(t.semester).toBe(3)
    expect(t.exam).toBe('Mid-term')
    expect(t.title).toBe('Room allotment')
  })

  it('falls back to the raw title when nothing readable is left', () => {
    const t = prettifyNoticeTitle('BBA S5_27-11-26')
    expect(t.title).toBe('BBA S5 27-11-26')
  })
})

describe('findRowContext', () => {
  const text = [
    '+------+----------------+-------+',
    '| S.No | Roll No        | Room  |',
    '+------+----------------+-------+',
    '| 1    | 24FMUCHH010100 | 204   |',
    '| 2    | 24FMUCHH010101 | 204   |',
    '| 3    | 24FMUCHH010102 | 204   |',
    '| 4    | 24FMUCHH010103 | 205   |',
    '+------+----------------+-------+',
  ].join('\n')

  it('returns the header and rows around the student', () => {
    const ctx = findRowContext(text, { rollNumber: '24fmuchh010102' }, 1)
    expect(ctx.header).toEqual(['S.No', 'Roll No', 'Room'])
    expect(ctx.rows.map((r) => r[0])).toEqual(['2', '3', '4'])
    expect(ctx.matchIndex).toBe(1)
  })

  it('returns null when the student is not listed', () => {
    expect(findRowContext(text, { rollNumber: '24FMUCHH999999' })).toBeNull()
  })
})
