import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../hooks/useAppStore', () => ({
  default: () => ({ state: { session: { token: 'tok' }, attendance: { subjects: [] } } }),
}))
const handoutApi = vi.hoisted(() => ({
  getHandout: vi.fn(),
  getHandoutStatus: vi.fn(),
  uploadHandout: vi.fn(),
  createHandoutFromText: vi.fn(),
}))
const lessonApi = vi.hoisted(() => ({ getAvailableChapters: vi.fn() }))
vi.mock('../services/handoutApi', () => handoutApi)
vi.mock('../services/lessonApi', () => lessonApi)

import SubjectDetail from '../pages/SubjectDetail'
import { pickSubjectTheme, SUBJECT_THEMES } from '../components/subject/subjectTheme'

const HANDOUT = {
  subject_name: 'Business Environment',
  program: 'BBA',
  semester: 2,
  course_description: 'External factors that influence business operations.',
  instructor_name: 'Dr. Rao',
  uploaded_by_label: 'you',
  modules: [
    {
      number: 1,
      title: 'Introduction to Business Environment',
      chapters: [
        { title: 'Meaning Scope and Character', sessions: '1', topics: ['Meaning', 'Scope'] },
        { title: 'Environmental Scanning', sessions: '2' },
      ],
    },
    { number: 2, title: 'Economic Environment', chapters: [{ title: 'Economic Systems', sessions: '3' }] },
  ],
}
const LESSONS = [{ chapter_key: 'meaning-scope-and-character', script_id: 'scr-1' }]

function Where() {
  const loc = useLocation()
  return <p data-testid="where">{loc.pathname}{loc.search}</p>
}

function renderSubject(subjectId) {
  return render(
    <MemoryRouter initialEntries={[`/app/study/${subjectId}`]}>
      <Routes>
        <Route path="/app/study/:subjectId" element={<SubjectDetail />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

// Subject ids known to land on each theme (checked by the first test).
const DECK_ID = 'dbms'
const NOTEBOOK_ID = 'be'

describe('subject theme assignment', () => {
  it('is stable per subject, ignores case, and uses both themes', () => {
    expect(pickSubjectTheme(DECK_ID)).toBe('deck')
    expect(pickSubjectTheme(NOTEBOOK_ID)).toBe('notebook')
    expect(pickSubjectTheme('DBMS')).toBe(pickSubjectTheme('dbms'))
    expect(pickSubjectTheme('be')).toBe(pickSubjectTheme('be'))
    const seen = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(pickSubjectTheme))
    expect([...seen].sort()).toEqual([...SUBJECT_THEMES].sort())
  })
})

describe('SubjectDetail themes', () => {
  beforeEach(() => {
    handoutApi.getHandout.mockResolvedValue(HANDOUT)
    lessonApi.getAvailableChapters.mockResolvedValue(LESSONS)
  })

  it('renders the Study Deck with the ready chapter on top and starts its lesson', async () => {
    const { container } = renderSubject(DECK_ID)
    expect(await screen.findByText('Study deck')).toBeTruthy()
    expect(container.querySelector('[data-theme="deck"]')).toBeTruthy()
    expect(screen.getByLabelText('Card 1 of 2: Meaning Scope and Character')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Study' }))
    expect(screen.getByTestId('where').textContent).toBe('/app/study/dbms/scr-1/workspace')
  })

  it('flips to the next card and sends its upload to the chapter upload page', async () => {
    renderSubject(DECK_ID)
    fireEvent.click(await screen.findByLabelText('Next card'))
    expect(await screen.findByLabelText('Card 2 of 2: Environmental Scanning')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Add handout/ }))
    const where = screen.getByTestId('where').textContent
    expect(where).toContain('/app/study/dbms/upload?')
    expect(where).toContain('chapterTitle=Environmental+Scanning')
    expect(where).toContain('chapterKey=environmental-scanning')
  })

  it('renders the Notebook checklist and routes ready and missing chapters correctly', async () => {
    const { container } = renderSubject(NOTEBOOK_ID)
    expect(await screen.findByText(/my notes/)).toBeTruthy()
    expect(container.querySelector('[data-theme="notebook"]')).toBeTruthy()
    expect(screen.getByText('1 of 2 ready')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Start lesson: Meaning Scope and Character'))
    expect(screen.getByTestId('where').textContent).toBe('/app/study/be/scr-1/workspace')
  })

  it('switches units in the Notebook and offers the one-handout upload', async () => {
    renderSubject(NOTEBOOK_ID)
    fireEvent.click(await screen.findByRole('button', { name: /Unit 2/ }))
    expect(await screen.findByLabelText('Add handout for Economic Systems')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Upload one handout for the whole unit'))
    expect(screen.getByTestId('where').textContent).toBe('/app/study/be/upload?masterUpload=true')
  })
})
