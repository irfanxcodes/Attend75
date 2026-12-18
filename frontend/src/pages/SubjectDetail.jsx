/**
 * SubjectDetail: loads a subject's handout and lessons, then renders it in one of two
 * themes (Study Deck or Notebook). Each subject always gets the same theme, and the
 * loading, empty and processing screens use that theme too.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence } from 'framer-motion'
import useAppStore from '../hooks/useAppStore'
import { uploadHandout, getHandout, getHandoutStatus } from '../services/handoutApi'
import { getAvailableChapters, getChapterCurriculum } from '../services/lessonApi'
import StudyDeckView from '../components/subject/StudyDeckView'
import NotebookView from '../components/subject/NotebookView'
import NoHandoutSheet from '../components/subject/NoHandoutSheet'
import { SubjectEmpty, SubjectLoading, SubjectProcessing } from '../components/subject/SubjectStates'
import { conceptProgressFrom, pickSubjectTheme } from '../components/subject/subjectTheme'
import { lessonDestination } from '../utils/lessonDestination'

const POLL_MS = 3000

// ── Main ──────────────────────────────────────────────────────────────────────
export default function SubjectDetail() {
  const { subjectId } = useParams()
  const navigate = useNavigate()
  const { state: { session, attendance } } = useAppStore()
  const token = session?.token

  const [handout, setHandout] = useState(null)
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState(null)
  const [availableChapters, setAvailableChapters] = useState([])
  const [activeModuleIndex, setActiveModuleIndex] = useState(0)
  const [showNoHandoutSheet, setShowNoHandoutSheet] = useState(false)
  const [conceptProgress, setConceptProgress] = useState({}) // upload_id -> { opened, total }
  const pollRef = useRef(null)
  const theme = pickSubjectTheme(subjectId)

  const subjectDisplay = attendance?.subjects?.find(s =>
    (s.shortName || s.id || '').toLowerCase() === subjectId.toLowerCase()
  )
  const subjectName = handout?.subject_name || subjectDisplay?.name || subjectId.toUpperCase()

  const stopPoll = () => { if (pollRef.current) clearInterval(pollRef.current) }

  const loadHandout = useCallback(async () => {
    if (!token) return
    try {
      const [h, chapters] = await Promise.all([
        getHandout({ token, subjectId }),
        getAvailableChapters({ token, subjectId }),
      ])
      setHandout(h)
      setAvailableChapters(chapters || [])
    } catch {
      setHandout(null)
    } finally {
      setLoading(false)
    }
  }, [token, subjectId])

  useEffect(() => { loadHandout(); return stopPoll }, [loadHandout])

  // How many concepts the student has opened in each ready lesson. Best effort:
  // a failed request just leaves that lesson without a progress line.
  useEffect(() => {
    const uploadIds = [...new Set(availableChapters.map(ch => ch.upload_id).filter(Boolean))]
    if (!token || uploadIds.length === 0) return undefined
    let cancelled = false
    Promise.all(uploadIds.map(uploadId =>
      getChapterCurriculum({ token, uploadId })
        .then(curriculum => [uploadId, conceptProgressFrom(curriculum)])
        .catch(() => [uploadId, null]),
    )).then(entries => {
      if (cancelled) return
      setConceptProgress(Object.fromEntries(entries.filter(([, progress]) => progress)))
    })
    return () => { cancelled = true }
  }, [token, availableChapters])

  const handleFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const ext = file.name.split('.').pop().toLowerCase()
    if (!['pdf', 'docx', 'doc'].includes(ext)) { setError('Only PDF or DOCX files accepted'); return }
    if (file.size > 20 * 1024 * 1024) { setError('File too large — max 20MB'); return }
    setError(null); setUploading(true)
    try {
      const result = await uploadHandout({ token, subjectId, file })
      if (result.already_exists) { await loadHandout(); return }
      setProcessing(true)
      pollRef.current = setInterval(async () => {
        const s = await getHandoutStatus({ token, subjectId })
        if (s.status === 'ready') { stopPoll(); setProcessing(false); await loadHandout() }
        else if (s.status === 'failed') {
          stopPoll(); setProcessing(false)
          setError('Could not extract syllabus. Please ensure the file is a text-based PDF or DOCX.')
        }
      }, POLL_MS)
    } catch (err) { setError(err.message) }
    finally { setUploading(false) }
  }

  const getLesson = (chapterTitle) => {
    const slug = chapterTitle.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, '-').slice(0, 60)
    const exact = availableChapters.find(ch => ch.chapter_key === slug)
    if (exact) return exact
    const partial = availableChapters.find(ch => {
      const key = ch.chapter_key.replace(/-/g, ' ')
      const title = chapterTitle.toLowerCase().replace(/[^a-z0-9\s]/g, '')
      const words = title.split(' ').filter(w => w.length > 3)
      const matchCount = words.filter(w => key.includes(w)).length
      return matchCount >= 3 && matchCount >= words.length * 0.6
    })
    return partial || null
  }

  if (loading) return <SubjectLoading theme={theme} />

  const modules = handout?.modules || []
  const activeModule = modules[activeModuleIndex] || null

  // ── No handout yet ────────────────────────────────────────────────────────
  if (!handout && !processing) {
    return (
      <>
        <SubjectEmpty
          theme={theme}
          subjectName={subjectDisplay?.name || subjectId.toUpperCase()}
          onBack={() => navigate('/app/study')}
          onFile={handleFile}
          uploading={uploading}
          error={error}
          onNoHandout={() => setShowNoHandoutSheet(true)}
        />
        <AnimatePresence>
          {showNoHandoutSheet && (
            <NoHandoutSheet
              theme={theme}
              token={token}
              subjectId={subjectId}
              subjectName={subjectDisplay?.name || subjectId.toUpperCase()}
              onDismiss={() => setShowNoHandoutSheet(false)}
              onDone={(status) => {
                setShowNoHandoutSheet(false)
                if (status === 'ready') {
                  loadHandout()
                } else {
                  setProcessing(true)
                  pollRef.current = setInterval(async () => {
                    const s = await getHandoutStatus({ token, subjectId })
                    if (s.status === 'ready') { stopPoll(); setProcessing(false); loadHandout() }
                    else if (s.status === 'failed') {
                      stopPoll(); setProcessing(false)
                      setError('Could not extract syllabus from pasted text. Try again or build manually.')
                    }
                  }, POLL_MS)
                }
              }}
            />
          )}
        </AnimatePresence>
      </>
    )
  }
  // ── Processing ────────────────────────────────────────────────────────────
  if (processing) {
    return <SubjectProcessing theme={theme} subjectName={subjectName} onBack={() => navigate('/app/study')} />
  }
  // ── Main layout ───────────────────────────────────────────────────────────
  const allChapterTitles = modules.flatMap(m => m.chapters || []).map(ch => ch.title)
  const readyByModule = modules.map(m => (m.chapters || []).filter(ch => getLesson(ch.title)).length)
  const items = (activeModule?.chapters || []).map(ch => {
    const lesson = getLesson(ch.title)
    return { chapter: ch, lesson, progress: lesson ? conceptProgress[lesson.upload_id] || null : null }
  })

  // Unit-level lesson: a matched chapter lesson, or an "orphan" master upload whose
  // custom key doesn't match any handout chapter title (it still has a script_id).
  const moduleLesson = items.map(i => i.lesson).find(Boolean)
  const allMatchedKeys = new Set(
    modules.flatMap(m => m.chapters || []).map(ch => getLesson(ch.title)).filter(Boolean).map(l => l.chapter_key)
  )
  const unitLesson = moduleLesson
    || availableChapters.find(ch => ch.script_id && !allMatchedKeys.has(ch.chapter_key))
    || null

  const uploadChapter = (chapter) => {
    const chapterKey = chapter.title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, '')
      .replace(/\s+/g, '-')
      .slice(0, 60)
    const params = new URLSearchParams({
      chapterTitle: chapter.title,
      chapterKey,
      validTitles: JSON.stringify(allChapterTitles.length ? allChapterTitles : [chapter.title]),
    })
    navigate(`/app/study/${subjectId}/upload?${params}`)
  }

  const viewProps = {
    subjectName,
    metaLine: [
      handout.program,
      handout.semester ? `Sem ${handout.semester}` : null,
      handout.credits ? `${handout.credits} credits` : null,
      handout.subject_code || null,
    ].filter(Boolean).join(' · '),
    description: handout.course_description || '',
    instructor: handout.instructor_name || '',
    uploadedBy: handout.uploaded_by_label
      ? (handout.uploaded_by_label === 'you' ? 'You' : handout.uploaded_by_label)
      : '',
    modules,
    activeIndex: activeModuleIndex,
    onSelectModule: setActiveModuleIndex,
    items,
    readyByModule,
    unitLesson,
    unitProgress: unitLesson ? conceptProgress[unitLesson.upload_id] || null : null,
    onBack: () => navigate('/app/study'),
    onStart: (lesson) => navigate(lessonDestination(subjectId, lesson)),
    onUpload: uploadChapter,
    onEditChapters: () => {
      const params = new URLSearchParams({ validTitles: JSON.stringify(allChapterTitles) })
      navigate(`/app/study/${subjectId}/upload?${params}`)
    },
    onMasterUpload: () => navigate(`/app/study/${subjectId}/upload?masterUpload=true`),
    onReupload: handleFile,
    uploading,
    error,
  }

  return theme === 'notebook'
    ? <NotebookView {...viewProps} />
    : <StudyDeckView {...viewProps} />
}
