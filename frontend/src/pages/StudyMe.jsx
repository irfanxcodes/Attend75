import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LogIn, Sparkles } from 'lucide-react'
import { MotionConfig } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import DeckGrid from '../components/study/DeckGrid'
import FlashcardStack from '../components/study/FlashcardStack'
import { REVIEW_SCORES, applyRating, buildDecks, buildDueCards, toSubjectId } from '../components/study/studyDecks'
import { ReviewSession } from '../components/workspace/ReviewSession'
import useAppStore from '../hooks/useAppStore'
import { fireAndForgetStudyMeEvent, fetchSubjectRequestCounts } from '../services/studyMeAnalytics'
import { completeReview, getAvailableChapters, getChapterCurriculum, getConcept, getReviewQueue } from '../services/lessonApi'

function StudyMe() {
  const navigate = useNavigate()
  const hasTrackedOpenRef = useRef(false)
  const {
    state: { user, session, attendance },
  } = useAppStore()
  const isAuthenticated = user.isAuthenticated
  const enrolledSubjects = useMemo(() => attendance?.subjects || [], [attendance?.subjects])

  const [chaptersBySubject, setChaptersBySubject] = useState({})
  const [curriculumByUpload, setCurriculumByUpload] = useState({})
  const [queueByUpload, setQueueByUpload] = useState({})
  const [isLoading, setIsLoading] = useState(true)
  const [liveCounts, setLiveCounts] = useState({})

  const [ratings, setRatings] = useState({}) // conceptId -> 'gotIt' | 'again'
  const [flippedId, setFlippedId] = useState(null)
  const [conceptCache, setConceptCache] = useState({})
  const [loadingIds, setLoadingIds] = useState(() => new Set())
  const [quizCard, setQuizCard] = useState(null)

  // 1. Chapters per subject, then curriculum (progress) and review queue (due cards) per chapter
  const subjectIdsKey = useMemo(() => enrolledSubjects.map(toSubjectId).join('|'), [enrolledSubjects])
  useEffect(() => {
    if (!session.token || !subjectIdsKey) return undefined
    let cancelled = false
    void (async () => {
      const chapterResults = await Promise.all(subjectIdsKey.split('|').map(async (subjectId) => {
        try {
          return [subjectId, (await getAvailableChapters({ token: session.token, subjectId })) || []]
        } catch {
          return [subjectId, []]
        }
      }))
      const chapters = Object.fromEntries(chapterResults)
      const uploads = Object.values(chapters).flat().map((ch) => ch.upload_id).filter(Boolean)
      const [curricula, queues] = await Promise.all([
        Promise.all(uploads.map((uploadId) => getChapterCurriculum({ token: session.token, uploadId }).then((v) => [uploadId, v]).catch(() => [uploadId, null]))),
        Promise.all(uploads.map((uploadId) => getReviewQueue({ token: session.token, uploadId }).then((v) => [uploadId, v || []]).catch(() => [uploadId, []]))),
      ])
      if (cancelled) return
      setChaptersBySubject(chapters)
      setCurriculumByUpload(Object.fromEntries(curricula))
      setQueueByUpload(Object.fromEntries(queues))
      setRatings({})
      setIsLoading(false)
    })()
    return () => { cancelled = true }
  }, [session.token, subjectIdsKey])

  // 2. Decks and the due-card stack, minus cards already rated this visit
  const { decks, cards, reviewed } = useMemo(() => {
    const base = buildDecks(enrolledSubjects, chaptersBySubject, curriculumByUpload, queueByUpload)
    const due = buildDueCards(base, chaptersBySubject, queueByUpload)
    const rated = due.filter((c) => ratings[c.conceptId])
    return {
      decks: rated.reduce((acc, c) => applyRating(acc, c, ratings[c.conceptId]), base),
      cards: due.filter((c) => !ratings[c.conceptId]),
      reviewed: rated.length,
    }
  }, [enrolledSubjects, chaptersBySubject, curriculumByUpload, queueByUpload, ratings])

  useEffect(() => {
    if (!session.token) return
    fetchSubjectRequestCounts(session.token)
      .then((counts) => setLiveCounts(counts || {}))
      .catch(() => {})
  }, [session.token])

  useEffect(() => {
    if (hasTrackedOpenRef.current || !session.token) return
    hasTrackedOpenRef.current = true
    fireAndForgetStudyMeEvent({
      eventType: 'studyme_opened',
      token: session.token,
      userName: user.portalName || user.name || user.rollNumber || user.id,
      subjectName: null,
    })
  }, [session.token, user.id, user.name, user.portalName, user.rollNumber])

  const loadConcept = useCallback((card) => {
    if (conceptCache[card.conceptId] || loadingIds.has(card.conceptId)) return
    setLoadingIds((prev) => new Set(prev).add(card.conceptId))
    getConcept({ token: session.token, conceptId: card.conceptId })
      .then((concept) => setConceptCache((prev) => ({ ...prev, [card.conceptId]: concept })))
      .catch(() => setConceptCache((prev) => ({ ...prev, [card.conceptId]: null })))
      .finally(() => setLoadingIds((prev) => { const next = new Set(prev); next.delete(card.conceptId); return next }))
  }, [conceptCache, loadingIds, session.token])

  const handleFlip = (card) => {
    setFlippedId((current) => (current === card.conceptId ? null : card.conceptId))
    loadConcept(card)
  }

  const removeCard = (card, rating) => {
    setRatings((prev) => ({ ...prev, [card.conceptId]: rating }))
    setFlippedId(null)
  }

  const handleRate = (card, rating) => {
    completeReview({ token: session.token, conceptId: card.conceptId, score: REVIEW_SCORES[rating] }).catch(() => {})
    removeCard(card, rating)
  }

  const interestedById = useMemo(() => Object.fromEntries(enrolledSubjects.map((s) => {
    const id = toSubjectId(s)
    return [id, liveCounts[id] || liveCounts[s.shortName] || 0]
  })), [enrolledSubjects, liveCounts])

  const hasAnyLessons = decks.some((d) => d.chapters > 0)
  const showDecks = isAuthenticated && enrolledSubjects.length > 0
  const loading = isLoading && Boolean(session.token) && showDecks

  return (
    <MotionConfig reducedMotion="user">
      <section className="space-y-4 pb-4">
        <header>
          <h1 className="font-['Space_Grotesk'] text-2xl font-bold text-[#F7F4FF]">Study</h1>
          <p className="mt-0.5 text-[11px] text-[#CFC5E8]">
            {loading ? 'Shuffling your cards…' : hasAnyLessons ? (cards.length ? `${cards.length} card${cards.length === 1 ? '' : 's'} due today` : 'All caught up for today') : 'Lessons built from your slides'}
          </p>
        </header>

        {!isAuthenticated && (
          <div className="a75-card rounded-2xl p-4">
            <p className="text-sm font-semibold text-[#F7F4FF]">See your semester subjects</p>
            <p className="mt-1 text-xs text-[#CFC5E8]">Log in to view StudyMe content tailored to your actual subjects.</p>
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="a75-press mt-3 flex items-center gap-2 rounded-full bg-[#FF916C] px-4 py-2 text-xs font-semibold text-[#1D183E]"
            >
              <LogIn className="h-3.5 w-3.5" strokeWidth={2} />
              Log in
            </button>
          </div>
        )}

        {loading ? (
          <div className="mx-3 h-64 animate-pulse rounded-2xl bg-white/10" aria-label="Loading cards" />
        ) : null}

        {showDecks && !loading && hasAnyLessons ? (
          <FlashcardStack
            cards={cards}
            reviewed={reviewed}
            conceptCache={conceptCache}
            loadingIds={loadingIds}
            flippedId={flippedId}
            onFlip={handleFlip}
            onRate={handleRate}
            onOpenLesson={(card) => navigate(`/app/study/${card.subjectId}/${card.scriptId}/workspace`)}
            onQuiz={setQuizCard}
          />
        ) : null}

        {showDecks && !loading && !hasAnyLessons ? (
          <div className="a75-card flex items-start gap-3 rounded-2xl p-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FF916C]/15">
              <Sparkles className="h-4 w-4 text-[#FFB23E]" strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-sm font-bold text-[#F7F4FF]">Upload your first chapter</p>
              <p className="mt-1 text-xs leading-relaxed text-[#CFC5E8]">
                Pick a deck below and upload your slides or notes. StudyMe turns them into lessons and review cards.
              </p>
            </div>
          </div>
        ) : null}

        {showDecks && !loading ? (
          <div>
            <div className="mb-3 flex items-center justify-between px-0.5">
              <h2 className="font-mono text-[11px] font-bold tracking-[0.14em] text-[#CFC5E8]">DECKS</h2>
              <span className="font-mono text-[11px] text-[#9F9AB5]">{decks.length}</span>
            </div>
            <DeckGrid decks={decks} interestedById={interestedById} onOpen={(deck) => navigate(`/app/study/${deck.subjectId}`)} />
          </div>
        ) : null}
      </section>

      {quizCard ? (
        <div className="fixed inset-0 z-[110] flex flex-col bg-[#211E40]">
          <ReviewSession
            token={session.token}
            conceptId={quizCard.conceptId}
            conceptTitle={quizCard.title}
            onClose={() => setQuizCard(null)}
            onComplete={(score) => {
              const card = quizCard
              setQuizCard(null)
              removeCard(card, score >= 0.5 ? 'gotIt' : 'again')
            }}
          />
        </div>
      ) : null}
    </MotionConfig>
  )
}

export default StudyMe
