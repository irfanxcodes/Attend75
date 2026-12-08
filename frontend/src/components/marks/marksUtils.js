// Helpers for the X1 podium Marks page.
//
// IBS marks scheme (confirmed by the user):
// - Internals are out of 60: CP I 5, CP II 5, NCP I 15, NCP II 20 (mid exam,
//   already scaled on the portal), NCP III 15.
// - The end-term paper is written out of 100 and scaled to 40.
// - Pass mark is 40 out of 100 (internals + scaled end-term).

export const INTERNAL_MAX = 60
export const END_TERM_MAX = 40
export const END_TERM_PAPER_MAX = 100
export const PASS_MARK = 40
const PAPER_SCALE = END_TERM_PAPER_MAX / END_TERM_MAX // 2.5
export const END_TERM_TARGETS = [
  { key: 'pass', label: 'Pass', total: PASS_MARK },
  { key: '60', label: '60', total: 60 },
  { key: '75', label: '75', total: 75 },
  { key: '90', label: '90', total: 90 },
]
const DEFAULT_MAX = { 'CP I': 5, 'CP II': 5, 'NCP I': 15, 'NCP II': 20, 'NCP III': 15 }
/** The five internal tests, in portal order. */
export const INTERNAL_TESTS = Object.keys(DEFAULT_MAX)

export const SUBJECT_COLORS = ['#8EC5FF', '#C4B0FF', '#FFB45E', '#7CF0B8', '#FF8A8A', '#FFE14D', '#FF9FD0', '#9DE7FF']

export function subjectColor(index) {
  return SUBJECT_COLORS[((index % SUBJECT_COLORS.length) + SUBJECT_COLORS.length) % SUBJECT_COLORS.length]
}

/** "CP - I" -> "CP I", "NCP - III" -> "NCP III". */
export function shortComponentName(name) {
  return String(name || '').replace(/\s*-\s*/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase()
}

/**
 * Maximum for a test: the portal's value if sent, else the IBS default.
 * Returns null when the mark is above the default (the default can't be
 * right for that subject), so we never show something like "8 of 5".
 */
export function componentMax(component) {
  const explicit = Number(component?.maxValue)
  if (Number.isFinite(explicit) && explicit > 0) return explicit
  const fallback = DEFAULT_MAX[shortComponentName(component?.name)] ?? null
  const value = Number(component?.numericValue)
  if (fallback && Number.isFinite(value) && value > fallback) return null
  return fallback
}

function isMarked(component) {
  return component?.numericValue !== null && component?.numericValue !== undefined && Number.isFinite(Number(component.numericValue))
}

/** Percentage scored on one test, or null when it hasn't been marked. */
export function componentPct(component) {
  if (!isMarked(component)) return null
  const value = Number(component.numericValue)
  const max = componentMax(component)
  if (!max) return null
  return Math.max(0, Math.min(100, (value / max) * 100))
}

/** Internal total rescaled to the 60-mark scale. */
export function internalOutOf60(marks) {
  const total = Number(marks?.total) || 0
  const max = Number(marks?.maxTotal) || INTERNAL_MAX
  return (total / max) * INTERNAL_MAX
}

function round2(n) {
  return Math.round(n * 100) / 100
}

/**
 * What the end-term needs to reach `targetTotal` out of 100.
 * `scaled` is out of 40, `paper` is the mark to write out of 100 (rounded up).
 * Both are 0 when internals already reach the target; `possible` is false when
 * even a full paper isn't enough.
 */
export function endTermFor(marks, targetTotal) {
  const scaled = Math.max(0, round2(targetTotal - internalOutOf60(marks)))
  const paper = Math.max(0, Math.ceil(round2(scaled * PAPER_SCALE) - 1e-9))
  return { scaled, paper, possible: scaled <= END_TERM_MAX }
}

/** Which of the five internal tests have a mark so far. */
export function testProgress(marks) {
  const markedNames = new Set(
    (marks?.components || []).filter(isMarked).map((c) => shortComponentName(c.name)),
  )
  const missing = INTERNAL_TESTS.filter((name) => !markedNames.has(name))
  const marked = INTERNAL_TESTS.length - missing.length
  return { marked, total: INTERNAL_TESTS.length, missing, complete: missing.length === 0 }
}

/**
 * Pass status. Teachers upload one test at a time, so a pass is only
 * "secured" once all five internal tests are in and internals are 40+.
 * - secured: all five in, internals >= 40
 * - onTrack: some tests missing, internals already >= 40
 * otherwise `paper` is the end-term mark needed (so far, if tests are missing).
 */
export function passStatus(marks) {
  const internal = internalOutOf60(marks)
  const progress = testProgress(marks)
  const above = internal >= PASS_MARK
  return {
    internal,
    progress,
    secured: above && progress.complete,
    onTrack: above && !progress.complete,
    ...endTermFor(marks, PASS_MARK),
  }
}

export function endTermNeeded(marks) {
  return END_TERM_TARGETS.map((target) => ({ ...target, ...endTermFor(marks, target.total) }))
}

/** True when all five internal tests have a mark. */
export function internalsComplete(marks) {
  return testProgress(marks).complete
}

/**
 * How the latest marked test compares with the average of the earlier ones
 * (in percent, ±5 points counts as steady). This is about form, not passing.
 */
export function latestVsAverage(components) {
  const marked = (components || [])
    .map((c) => ({ name: shortComponentName(c.name), pct: componentPct(c) }))
    .filter((c) => c.pct !== null)
  if (marked.length < 2) return { direction: 'steady', latest: marked[0] || null, average: null }
  const latest = marked[marked.length - 1]
  const earlier = marked.slice(0, -1)
  const average = earlier.reduce((sum, c) => sum + c.pct, 0) / earlier.length
  const diff = latest.pct - average
  const direction = diff > 5 ? 'up' : diff < -5 ? 'down' : 'steady'
  return { direction, latest, average }
}

/**
 * Rank subjects by internal total (highest first). Subjects without marks
 * go to `pending` in their original order.
 * @param {{subjectCode:string, subjectName:string, marks:object|null}[]} subjects
 */
export function rankSubjects(subjects) {
  const withColor = (subjects || []).map((s, i) => ({ ...s, color: subjectColor(i) }))
  const ranked = withColor
    .filter((s) => s.marks)
    .sort((a, b) => internalOutOf60(b.marks) - internalOutOf60(a.marks))
    .map((s, i) => ({ ...s, rank: i + 1 }))
  const pending = withColor.filter((s) => !s.marks)
  return { ranked, pending }
}

/** Credit-weighted internal average as a percentage. */
export function weightedAverage(ranked) {
  let weighted = 0
  let credits = 0
  ranked.forEach(({ marks }) => {
    const credit = Number(marks.units) || 1
    weighted += (internalOutOf60(marks) / INTERNAL_MAX) * 100 * credit
    credits += credit
  })
  return credits > 0 ? weighted / credits : null
}

export function formatMark(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '–'
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '')
}
