// Helpers for the S5 flashcard-deck Study page.
//
// A "card" is a concept that the review queue says is due (struggling or
// review due). A "deck" is one subject: all its ready chapters together.

export const DECK_COLORS = ['#8EC5FF', '#C4B0FF', '#FFB45E', '#7CF0B8', '#FF8A8A', '#FFE14D', '#FF9FD0', '#9DE7FF']

// Self-rating scores sent to /review-complete. The backend maps
// >= 0.5 to "understood" (review again in 3 days) and < 0.5 to
// "struggling" (review again tomorrow).
export const REVIEW_SCORES = { gotIt: 0.6, again: 0.2 }

const DONE = new Set(['understood', 'mastered'])
const STATUS_ORDER = { struggling: 0, review_due: 1 }

export function toSubjectId(subject) {
  const abbr = String(subject?.shortName || subject?.id || '').trim().toLowerCase()
  if (abbr.length <= 6) return abbr
  return abbr.replace(/[^a-z]/g, '') || abbr
}

export function subjectCode(subject) {
  const short = String(subject?.shortName || '').trim()
  if (short) return short.toUpperCase()
  const words = String(subject?.name || '').trim().split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase()
  return words.map((w) => w[0]).join('').toUpperCase().slice(0, 5)
}

/**
 * Build one deck per subject.
 * @param subjects attendance subjects
 * @param chaptersBySubject { [subjectId]: AvailableChapter[] }
 * @param curriculumByUpload { [uploadId]: { concepts: [{ student_status }] } }
 * @param queueByUpload { [uploadId]: ReviewItem[] }
 */
export function buildDecks(subjects, chaptersBySubject = {}, curriculumByUpload = {}, queueByUpload = {}) {
  return (subjects || []).map((subject, index) => {
    const subjectId = toSubjectId(subject)
    const chapters = chaptersBySubject[subjectId] || []
    let total = 0
    let done = 0
    let due = 0
    chapters.forEach((ch) => {
      const concepts = curriculumByUpload[ch.upload_id]?.concepts
      if (Array.isArray(concepts) && concepts.length) {
        total += concepts.length
        done += concepts.filter((c) => DONE.has(c.student_status)).length
      } else {
        total += Number(ch.concept_count) || 0
      }
      due += (queueByUpload[ch.upload_id] || []).length
    })
    return {
      subjectId,
      code: subjectCode(subject),
      name: String(subject?.name || '').trim(),
      color: DECK_COLORS[index % DECK_COLORS.length],
      chapters: chapters.length,
      total,
      done,
      due,
      pct: total ? Math.round((done / total) * 100) : 0,
    }
  })
}

/** All due cards across subjects: struggling first, then most overdue. */
export function buildDueCards(decks, chaptersBySubject = {}, queueByUpload = {}) {
  const cards = []
  decks.forEach((deck) => {
    ;(chaptersBySubject[deck.subjectId] || []).forEach((ch) => {
      ;(queueByUpload[ch.upload_id] || []).forEach((item) => {
        cards.push({
          conceptId: item.concept_id,
          title: item.concept_title,
          status: item.status,
          nextReviewAt: item.next_review_at || null,
          subjectId: deck.subjectId,
          code: deck.code,
          color: deck.color,
          chapterTitle: ch.chapter_title,
          scriptId: ch.script_id,
        })
      })
    })
  })
  const seen = new Set()
  return cards
    .filter((c) => (seen.has(c.conceptId) ? false : seen.add(c.conceptId)))
    .sort((a, b) => {
      const s = (STATUS_ORDER[a.status] ?? 2) - (STATUS_ORDER[b.status] ?? 2)
      if (s) return s
      return String(a.nextReviewAt || '9999').localeCompare(String(b.nextReviewAt || '9999'))
    })
}

/** Update decks locally after rating a card. */
export function applyRating(decks, card, rating) {
  return decks.map((deck) => {
    if (deck.subjectId !== card.subjectId) return deck
    const done = rating === 'gotIt' ? Math.min(deck.total, deck.done + 1) : deck.done
    return { ...deck, due: Math.max(0, deck.due - 1), done, pct: deck.total ? Math.round((done / deck.total) * 100) : 0 }
  })
}

/** Short answer text for the back of a card. */
export function cardBack(concept) {
  if (!concept) return ''
  const text = String(concept.definition || concept.explanation || '').replace(/\s+/g, ' ').trim()
  if (text.length <= 240) return text
  const cut = text.slice(0, 240)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 160 ? cut.lastIndexOf(' ') : 240)}…`
}
