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

export function sessionsLabel(chapter) {
  if (!chapter?.sessions) return null
  const value = String(chapter.sessions)
  return /[-,–]/.test(value) ? `Sessions ${value}` : `Session ${value}`
}
