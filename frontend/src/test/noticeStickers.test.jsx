import { describe, expect, it } from 'vitest'
import {
  computeCounts,
  daysUntil,
  dueLabel,
  filterNotices,
  isDueSoon,
  pickHeroNotice,
} from '../components/notices/stickerUtils'

const NOW = new Date('2026-12-07T12:00:00')
const inDays = (n) => new Date(NOW.getTime() + n * 24 * 60 * 60 * 1000).toISOString()
const ago = (n) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000).toISOString()

const fee = { noticeId: 1, title: 'Fee installment', category: 'Fee', deadline: inDays(3), portalDate: ago(0), isRead: false, bookmarked: false }
const examOld = { noticeId: 2, title: 'Exam timetable', category: 'Exam', deadline: null, portalDate: ago(1), isRead: false, bookmarked: false }
const hall = { noticeId: 3, title: 'Hall ticket', category: 'Exam', deadline: inDays(5), portalDate: ago(1), isRead: false, bookmarked: false }
const sip = { noticeId: 4, title: 'SIP registration', category: 'Internship', deadline: inDays(8), portalDate: ago(2), isRead: true, bookmarked: true }
const remedial = { noticeId: 5, title: 'Remedial classes', category: 'Academic', deadline: null, portalDate: ago(5), isRead: true, bookmarked: false }
const ALL = [fee, examOld, hall, sip, remedial]

describe('daysUntil / dueLabel', () => {
  it('counts whole days, handles today and overdue', () => {
    expect(daysUntil(inDays(3), NOW)).toBe(3)
    expect(dueLabel({ deadline: inDays(3) }, NOW)).toBe('3 DAYS')
    expect(dueLabel({ deadline: inDays(1) }, NOW)).toBe('1 DAY')
    expect(dueLabel({ deadline: inDays(0) }, NOW)).toBe('TODAY')
    expect(dueLabel({ deadline: ago(2) }, NOW)).toBe('OVERDUE')
    expect(dueLabel({}, NOW)).toBeNull()
  })
})

describe('isDueSoon', () => {
  it('is true within the window and false after it or when past', () => {
    expect(isDueSoon(fee, NOW)).toBe(true)
    expect(isDueSoon(sip, NOW)).toBe(true)
    expect(isDueSoon({ deadline: inDays(30) }, NOW)).toBe(false)
    expect(isDueSoon({ deadline: ago(1) }, NOW)).toBe(false)
  })
})

describe('pickHeroNotice', () => {
  it('prefers the unread notice with the closest deadline', () => {
    expect(pickHeroNotice(ALL, NOW)).toBe(fee)
  })
  it('falls back to dated, then unread, then first', () => {
    expect(pickHeroNotice([hall, sip], NOW)).toBe(hall)
    expect(pickHeroNotice([remedial, examOld], NOW)).toBe(examOld)
    expect(pickHeroNotice([remedial], NOW)).toBe(remedial)
    expect(pickHeroNotice([], NOW)).toBeNull()
  })
})

describe('computeCounts', () => {
  it('counts due soon, saved, unread and categories', () => {
    const c = computeCounts(ALL, NOW)
    expect(c.all).toBe(5)
    expect(c.dueSoon).toBe(3)
    expect(c.saved).toBe(1)
    expect(c.unread).toBe(3)
    expect(c.byCategory.Exam).toBe(2)
  })
})

describe('filterNotices', () => {
  it('filters due soon, saved, category and search', () => {
    expect(filterNotices(ALL, 'due', '', NOW).map((n) => n.noticeId)).toEqual([1, 3, 4])
    expect(filterNotices(ALL, 'saved', '', NOW)).toEqual([sip])
    expect(filterNotices(ALL, 'Exam', '', NOW)).toEqual([examOld, hall])
    expect(filterNotices(ALL, 'all', 'hall', NOW)).toEqual([hall])
    expect(filterNotices(ALL, 'all', '  ', NOW)).toEqual(ALL)
  })
})
