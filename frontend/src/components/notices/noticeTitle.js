// Turn raw portal filenames into readable notice titles.
//
//   "BBA S5(2028) ET Exam seating arrangement_27-11-26_OM_M"
//   → { title: "Exam seating arrangement", program: "BBA", semester: 5,
//       batch: "2028", exam: "End-term", date: 2026-11-27 }

const PROGRAM = /^(BBA[\s-]?LLB(?:\s?\(HONS\))?|BA[\s-]?LLB(?:\s?\(HONS\))?|B\.?\s?TECH|M\.?\s?TECH|BBA|MBA|BCA|MCA|B\.?\s?COM|M\.?\s?COM|B\.?\s?SC|M\.?\s?SC|B\.?\s?DES|LLB|LLM|PHD|BHM)(?=[\s(_-]|$)/i
const SEMESTER = /\bS(?:EM(?:ESTER)?)?[\s.-]?(\d{1,2})\b(?:\s*\((\d{4})\))?/i
const EXAM = /\b(ETE?|MTE?|END[\s-]?TERM|MID[\s-]?TERM)\b/i
const DATE = /\b(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d{2})\b/

function parseDate(match) {
  if (!match) return null
  const day = Number(match[1])
  const month = Number(match[2])
  let year = Number(match[3])
  if (year < 100) year += 2000
  if (day < 1 || day > 31 || month < 1 || month > 12) return null
  const date = new Date(year, month - 1, day)
  return date.getMonth() === month - 1 ? date : null
}

function examLabel(code) {
  if (!code) return null
  return /^M/i.test(code) ? 'Mid-term' : 'End-term'
}

/**
 * @returns {{ title: string, raw: string, changed: boolean, program: string|null,
 *   semester: number|null, batch: string|null, exam: string|null, date: Date|null }}
 */
export function prettifyNoticeTitle(rawTitle) {
  const raw = String(rawTitle || '').trim()
  const result = { title: raw, raw, changed: false, program: null, semester: null, batch: null, exam: null, date: null }
  if (!raw) return result

  // Text after the first underscore is usually a date and uploader codes.
  const [head, ...tail] = raw.split('_')
  let core = head
  for (const part of [head, ...tail]) {
    const parsed = parseDate(part.match(DATE))
    if (parsed) { result.date = parsed; break }
  }
  core = core.replace(DATE, ' ')

  const program = core.match(PROGRAM)
  if (program) {
    result.program = program[1].toUpperCase().replace(/\s+/g, ' ').replace('(HONS)', '(Hons)')
    core = core.slice(program[0].length)
  }
  const semester = core.match(SEMESTER)
  if (semester) {
    result.semester = Number(semester[1])
    result.batch = semester[2] || null
    core = core.replace(semester[0], ' ')
  }
  const exam = core.match(EXAM)
  if (exam) {
    result.exam = examLabel(exam[1])
    // Keep "End term" when it is part of the sentence, drop bare codes like "ET".
    if (exam[1].length <= 3) core = core.replace(exam[0], ' ')
  }

  core = core.replace(/\s+/g, ' ').replace(/^[\s\-–:,.()]+|[\s\-–:,(]+$/g, '').trim()
  if (core.length < 4) core = raw.replace(/_/g, ' ').trim()
  result.title = core.charAt(0).toUpperCase() + core.slice(1)
  result.changed = result.title !== raw
  return result
}
