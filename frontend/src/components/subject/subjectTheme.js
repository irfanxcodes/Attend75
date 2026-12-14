// Each subject keeps one look forever: the same subject id always maps to the same theme.
export const SUBJECT_THEMES = ['deck', 'notebook']

export function pickSubjectTheme(subjectId = '') {
  const key = String(subjectId).trim().toLowerCase()
  let hash = 0
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0
  }
  return SUBJECT_THEMES[Math.abs(hash) % SUBJECT_THEMES.length]
}

// "Business Environment" -> ["Business", "Environment"] so the last word can be styled differently.
export function splitTitle(name = '') {
  const words = String(name).trim().split(/\s+/).filter(Boolean)
  if (words.length < 2) return [words.join(' '), '']
  return [words.slice(0, -1).join(' '), words[words.length - 1]]
}

export function pad2(n) {
  return String(n).padStart(2, '0')
}

// Colours and fonts shared by the empty, loading and processing screens and the
// "no handout" sheet, so they match the subject's Study Deck or Notebook view.
export const THEME_STYLES = {
  deck: {
    bg: '#1B2A3A',
    bgImage: 'radial-gradient(520px 420px at 50% 45%, #2A4058, transparent 70%)',
    text: '#F3EBDD',
    muted: 'rgba(243,235,221,0.6)',
    faint: 'rgba(243,235,221,0.25)',
    paper: '#F7F1E5',
    ink: '#1B2A3A',
    accent: '#F2A65A',
    error: '#FF9C8A',
    sheet: '#22344A',
    field: 'rgba(243,235,221,0.07)',
    fieldBorder: 'rgba(243,235,221,0.16)',
    option: '#2A4058',
    buttonBg: '#F2A65A',
    buttonText: '#1B2A3A',
    serif: '"Instrument Serif", Georgia, serif',
    hand: 'Caveat, "Comic Sans MS", cursive',
    mono: '"JetBrains Mono", ui-monospace, monospace',
  },
  notebook: {
    bg: '#FBF8F1',
    bgImage: 'repeating-linear-gradient(transparent 0 31px, rgba(156,194,224,0.4) 31px 32px)',
    text: '#23211C',
    muted: '#7A7468',
    faint: 'rgba(35,33,28,0.15)',
    paper: '#FBF8F1',
    ink: '#23211C',
    accent: '#2B6CB0',
    error: '#E04A3A',
    sheet: '#FBF8F1',
    field: '#FFFFFF',
    fieldBorder: 'rgba(35,33,28,0.18)',
    option: '#FFFFFF',
    buttonBg: '#23211C',
    buttonText: '#FBF8F1',
    serif: 'Fraunces, Georgia, serif',
    hand: 'Caveat, "Comic Sans MS", cursive',
    mono: '"JetBrains Mono", ui-monospace, monospace',
  },
}

// Concept progress for one lesson, from GET /studyme/chapters/:upload_id/curriculum.
// A concept counts as opened once the student has looked at it (any status but "unseen").
export function conceptProgressFrom(curriculum) {
  const concepts = curriculum?.concepts || []
  const total = curriculum?.total_concepts ?? concepts.length
  if (!total) return null
  const opened = concepts.filter((c) => c.student_status && c.student_status !== 'unseen').length
  return { opened: Math.min(opened, total), total }
}

// Opened/total concepts across the distinct lessons in a list of items.
export function sumProgress(items) {
  const seen = new Map()
  items.forEach(({ lesson, progress }) => { if (lesson && progress) seen.set(lesson.upload_id || lesson.script_id, progress) })
  if (seen.size === 0) return null
  let opened = 0
  let total = 0
  seen.forEach((p) => { opened += p.opened; total += p.total })
  return { opened, total }
}

export function sessionsLabel(chapter) {
  if (!chapter?.sessions) return null
  const value = String(chapter.sessions)
  return /[-,–]/.test(value) ? `Sessions ${value}` : `Session ${value}`
}
