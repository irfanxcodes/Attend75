import { describe, expect, it } from 'vitest'
import { REVIEW_SCORES, applyRating, buildDecks, buildDueCards, cardBack, toSubjectId } from '../components/study/studyDecks'

const SUBJECTS = [
  { id: 'fm', name: 'Financial Management', shortName: 'FM' },
  { id: 'ob', name: 'Organizational Behaviour', shortName: 'OB' },
]
const CHAPTERS = {
  fm: [
    { upload_id: 'u1', chapter_title: 'Cost of capital', script_id: 's1', concept_count: 4 },
    { upload_id: 'u2', chapter_title: 'Capital budgeting', script_id: 's2', concept_count: 6 },
  ],
  ob: [],
}
const CURRICULA = {
  u1: { concepts: [{ student_status: 'mastered' }, { student_status: 'understood' }, { student_status: 'struggling' }, { student_status: 'review_due' }] },
  // u2 curriculum failed to load -> falls back to concept_count
}
const QUEUES = {
  u1: [
    { concept_id: 'c3', concept_title: 'WACC', status: 'review_due', next_review_at: '2026-12-01T00:00:00' },
    { concept_id: 'c4', concept_title: 'Cost of equity', status: 'struggling', next_review_at: '2026-12-05T00:00:00' },
  ],
  u2: [{ concept_id: 'c9', concept_title: 'NPV', status: 'review_due', next_review_at: '2026-11-20T00:00:00' }],
}

describe('buildDecks', () => {
  it('sums cards, learned and due per subject', () => {
    const [fm, ob] = buildDecks(SUBJECTS, CHAPTERS, CURRICULA, QUEUES)
    expect(fm).toMatchObject({ subjectId: 'fm', code: 'FM', chapters: 2, total: 10, done: 2, due: 3, pct: 20 })
    expect(ob).toMatchObject({ subjectId: 'ob', chapters: 0, total: 0, due: 0, pct: 0 })
    expect(fm.color).not.toBe(ob.color)
  })
})

describe('buildDueCards', () => {
  it('puts struggling first, then the most overdue', () => {
    const decks = buildDecks(SUBJECTS, CHAPTERS, CURRICULA, QUEUES)
    const cards = buildDueCards(decks, CHAPTERS, QUEUES)
    expect(cards.map((c) => c.conceptId)).toEqual(['c4', 'c9', 'c3'])
    expect(cards[1]).toMatchObject({ code: 'FM', chapterTitle: 'Capital budgeting', scriptId: 's2', subjectId: 'fm' })
  })
})

describe('applyRating', () => {
  it('drops the due count and counts Got it as learned', () => {
    const decks = buildDecks(SUBJECTS, CHAPTERS, CURRICULA, QUEUES)
    const card = { subjectId: 'fm' }
    expect(applyRating(decks, card, 'gotIt')[0]).toMatchObject({ due: 2, done: 3, pct: 30 })
    expect(applyRating(decks, card, 'again')[0]).toMatchObject({ due: 2, done: 2, pct: 20 })
  })
  it('sends scores that land on understood / struggling', () => {
    expect(REVIEW_SCORES.gotIt).toBeGreaterThanOrEqual(0.5)
    expect(REVIEW_SCORES.gotIt).toBeLessThan(0.8)
    expect(REVIEW_SCORES.again).toBeLessThan(0.5)
  })
})

describe('helpers', () => {
  it('keeps the subject id the page already used', () => {
    expect(toSubjectId({ shortName: 'FM' })).toBe('fm')
    expect(toSubjectId({ id: 'IMIL-2026' })).toBe('imil')
  })
  it('prefers the definition and shortens long text', () => {
    expect(cardBack({ definition: 'Short.', explanation: 'Long' })).toBe('Short.')
    const long = cardBack({ explanation: 'word '.repeat(80) })
    expect(long.length).toBeLessThanOrEqual(241)
    expect(long.endsWith('…')).toBe(true)
    expect(cardBack(null)).toBe('')
  })
})
