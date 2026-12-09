// Find the logged-in student's own row(s) in tables inside a notice.
//
// The backend stores PDF tables as ASCII tables inside `cleanedText`:
//   +------+----------+--------------+------+
//   | S.No | Roll No  | Name         | Room |
//   +------+----------+--------------+------+
//   | 1    | 24BBA001 | Asha Kumari  | 204  |
//   +------+----------+--------------+------+
// Each PDF page gives its own table, so continuation pages often have no
// header row; those reuse the last header with the same number of columns.

const MAX_MATCHES = 8

export function normalizeId(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

function splitRow(line) {
  const trimmed = line.trim()
  return trimmed.slice(1, -1).split('|').map((cell) => cell.trim())
}

function isTableLine(trimmed) {
  return (trimmed.startsWith('+') && trimmed.endsWith('+')) || (trimmed.startsWith('|') && trimmed.endsWith('|'))
}

/** Parse every ASCII table in the text into { rows, hasHeaderSeparator }. */
export function parseAsciiTables(text) {
  const tables = []
  let current = null
  for (const line of String(text || '').split('\n')) {
    const trimmed = line.trim()
    if (!isTableLine(trimmed)) {
      if (current) { tables.push(current); current = null }
      continue
    }
    if (!current) current = { rows: [], separatorsAfter: [] }
    if (trimmed.startsWith('+')) {
      current.separatorsAfter.push(current.rows.length)
    } else {
      current.rows.push(splitRow(trimmed))
    }
  }
  if (current) tables.push(current)
  return tables
    .filter((t) => t.rows.length)
    .map((t) => ({ rows: t.rows, headerSeparated: t.separatorsAfter.includes(1) && t.rows.length > 1 }))
}

/** A header row has labels, not data: no cell with three or more digits in a row. */
export function looksLikeHeader(row) {
  const filled = row.filter(Boolean)
  return filled.length > 0 && filled.every((cell) => !/\d{3,}/.test(cell))
}

function splitRoll(roll) {
  const m = normalizeId(roll).match(/^(.*?)(\d+)$/)
  return m ? { prefix: m[1], number: Number(m[2]), width: m[2].length } : null
}

/** True when a cell holds the roll number itself, a list containing it, or a range covering it. */
export function cellMatchesRoll(cell, roll) {
  const target = normalizeId(roll)
  if (!target || !cell) return false
  const tokens = String(cell).toUpperCase().split(/[\s,;/]+/).map(normalizeId).filter(Boolean)
  if (normalizeId(cell) === target || tokens.includes(target)) return true

  // Ranges such as "24BBA001 - 24BBA060" or "24BBA001 TO 24BBA060"
  const range = String(cell).toUpperCase().match(/([A-Z0-9]+)\s*(?:-|–|TO)\s*([A-Z0-9]+)/)
  if (!range) return false
  const me = splitRoll(target)
  const from = splitRoll(range[1])
  if (!me || !from || from.prefix !== me.prefix) return false
  let to = splitRoll(range[2])
  // "24BBA001-060" style: the end may be just digits
  if (to && !to.prefix) to = { ...to, prefix: from.prefix }
  if (!to || to.prefix !== me.prefix) return false
  return me.number >= from.number && me.number <= to.number
}

function cellMatchesName(cell, name) {
  const target = normalizeId(name)
  return target.length > 5 && normalizeId(cell) === target
}

const ROLL_LABEL = /roll|regn|reg\.?\s*no|enrol|hall\s*ticket|ht\s*no|admission/i
const NAME_LABEL = /name/i
const SERIAL_LABEL = /^(s\.?\s*no\.?|sl\.?\s*no\.?|sr\.?\s*no\.?|#)$/i
const PRIMARY_LABEL = /room|class\s*room|hall|venue|block|seat|bench|floor|lab|location/i

/** What a column holds, from its header label: serial, roll, name, primary (room/seat...) or other. */
export function columnKind(label) {
  const text = String(label || '').trim()
  if (SERIAL_LABEL.test(text)) return 'serial'
  if (ROLL_LABEL.test(text)) return 'roll'
  if (NAME_LABEL.test(text)) return 'name'
  if (PRIMARY_LABEL.test(text)) return 'primary'
  return 'other'
}

function toFields(header, row) {
  return row.map((value, i) => {
    const label = (header && header[i]) || `Column ${i + 1}`
    return { label, value, kind: columnKind(label) }
  }).filter((f) => f.value)
}

/**
 * Rows in the notice's tables that belong to this student.
 * Matches by roll number first; falls back to an exact full-name match only
 * when the roll number appears nowhere.
 * @returns {{ matches: {fields: {label:string, value:string, kind:string}[], matchedBy: 'roll'|'name'}[], tableCount: number, rowCount: number }}
 */
export function findPersonalRows(text, { rollNumber, name } = {}) {
  const tables = parseAsciiTables(text)
  if (!tables.length) return { matches: [], tableCount: 0, rowCount: 0 }

  const candidates = []
  let lastHeader = null
  for (const table of tables) {
    let header = null
    let dataRows = table.rows
    if ((table.headerSeparated || table.rows.length === 1) && looksLikeHeader(table.rows[0])) {
      header = table.rows[0]
      dataRows = table.rows.slice(1)
      lastHeader = header
    } else if (lastHeader && lastHeader.length === table.rows[0].length) {
      header = lastHeader
    }
    for (const row of dataRows) candidates.push({ header, row })
  }
  const rowCount = candidates.length
  if (!rollNumber && !name) return { matches: [], tableCount: tables.length, rowCount }

  const byRoll = rollNumber
    ? candidates.filter(({ row }) => row.some((cell) => cellMatchesRoll(cell, rollNumber)))
    : []
  const picked = byRoll.length
    ? byRoll.map((c) => ({ ...c, matchedBy: 'roll' }))
    : candidates.filter(({ row }) => name && row.some((cell) => cellMatchesName(cell, name))).map((c) => ({ ...c, matchedBy: 'name' }))

  const matches = picked.slice(0, MAX_MATCHES).map(({ header, row, matchedBy }) => ({ fields: toFields(header, row), matchedBy }))
  return { matches, tableCount: tables.length, rowCount }
}

/**
 * The table around the student's first matching row, for showing it in
 * context: up to `around` rows above and below, plus the header.
 * @returns {{ header: string[]|null, rows: string[][], matchIndex: number } | null}
 */
export function findRowContext(text, { rollNumber, name } = {}, around = 3) {
  let lastHeader = null
  let nameHit = null
  for (const table of parseAsciiTables(text)) {
    let header = null
    let dataRows = table.rows
    if ((table.headerSeparated || table.rows.length === 1) && looksLikeHeader(table.rows[0])) {
      header = table.rows[0]
      dataRows = table.rows.slice(1)
      lastHeader = header
    } else if (lastHeader && lastHeader.length === table.rows[0].length) {
      header = lastHeader
    }
    const slice = (index) => {
      const start = Math.max(0, index - around)
      return { header, rows: dataRows.slice(start, index + around + 1), matchIndex: index - start }
    }
    const byRoll = rollNumber ? dataRows.findIndex((row) => row.some((cell) => cellMatchesRoll(cell, rollNumber))) : -1
    if (byRoll >= 0) return slice(byRoll)
    if (!nameHit && name) {
      const byName = dataRows.findIndex((row) => row.some((cell) => cellMatchesName(cell, name)))
      if (byName >= 0) nameHit = slice(byName)
    }
  }
  return nameHit
}

/** Notices that are usually lists of students (seating, allotments, etc.). */
export function looksLikeStudentList(title) {
  return /seat|sitting|room\s*allot|allotment|hall\s*ticket|venue|roll\s*no|list of students|detained|eligib/i.test(String(title || ''))
}
