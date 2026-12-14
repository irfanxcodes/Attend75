import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../hooks/useAppStore', () => ({
  default: () => ({ state: { session: { token: 'tok' }, attendance: { subjects: [{ id: 'be', name: 'Business Environment' }] } } }),
}))
const lessonApi = vi.hoisted(() => ({
  uploadChapterPdf: vi.fn(),
  getChapterStatus: vi.fn(),
  getAvailableChapters: vi.fn(),
  deleteChapter: vi.fn(),
  restoreChapter: vi.fn(),
}))
vi.mock('../services/lessonApi', () => lessonApi)

import ChapterUpload from '../pages/ChapterUpload'

const TITLES = ['Meaning and Scope', 'Environmental Scanning', 'Economic Systems']
const LESSONS = [
  { upload_id: 'u1', script_id: 's1', chapter_key: 'meaning-and-scope', chapter_title: 'Meaning and Scope', is_own_upload: true, concept_count: 11 },
  { upload_id: 'u2', script_id: 's2', chapter_key: 'job-analysis', chapter_title: 'Job Analysis', is_own_upload: false, uploaded_by_name: 'MANDOZAI', concept_count: 5 },
]

function Where() {
  const loc = useLocation()
  return <p data-testid="where">{loc.pathname}</p>
}

function renderUpload(subjectId, params) {
  const qs = new URLSearchParams(params).toString()
  return render(
    <MemoryRouter initialEntries={[`/app/study/${subjectId}/upload?${qs}`]}>
      <Routes>
        <Route path="/app/study/:subjectId/upload" element={<ChapterUpload />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

const pdf = () => new File(['x'], 'slides.pdf', { type: 'application/pdf' })
const chooseFile = (container) =>
  fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [pdf()] } })

describe('ChapterUpload', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    lessonApi.getAvailableChapters.mockResolvedValue(LESSONS)
  })

  it('uses the subject theme and lists lessons with uploader and concepts', async () => {
    const { container } = renderUpload('be', { validTitles: JSON.stringify(TITLES) })
    expect(await screen.findByText('Job Analysis')).toBeTruthy()
    expect(container.querySelector('[data-theme="notebook"]')).toBeTruthy()
    expect(screen.getByText('by MANDOZAI · 5 concepts')).toBeTruthy()
    expect(screen.getByLabelText('Delete Meaning and Scope')).toBeTruthy()
    expect(screen.queryByLabelText('Delete Job Analysis')).toBeNull()
    fireEvent.click(screen.getByLabelText('Start Job Analysis'))
    expect(screen.getByTestId('where').textContent).toBe('/app/study/be/s2/workspace')
  })

  it('needs a chapter and a file before it uploads, then uploads with the chosen chapter', async () => {
    lessonApi.uploadChapterPdf.mockResolvedValue({})
    lessonApi.getChapterStatus.mockResolvedValue({ upload_status: 'processing' })
    const { container } = renderUpload('dbms', { validTitles: JSON.stringify(TITLES) })
    expect(container.querySelector('[data-theme="deck"]')).toBeTruthy()
    const cta = await screen.findByRole('button', { name: 'Pick a chapter first' })
    expect(cta.disabled).toBe(true)

    fireEvent.click(screen.getByRole('radio', { name: 'Environmental Scanning' }))
    expect(screen.getByRole('button', { name: 'Change' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Choose a file to continue' }).disabled).toBe(true)

    chooseFile(container)
    expect(await screen.findByText('slides.pdf')).toBeTruthy()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Build the lesson' })) })
    expect(lessonApi.uploadChapterPdf).toHaveBeenCalledWith(expect.objectContaining({
      token: 'tok', subjectId: 'dbms', chapterTitle: 'Environmental Scanning', chapterKey: 'environmental-scanning',
    }))
    expect(await screen.findByText('Building your lesson')).toBeTruthy()
    expect(screen.getByText('Reading the file and finding concepts')).toBeTruthy()
  })

  it('preselects the chapter passed in the link', async () => {
    renderUpload('dbms', { chapterTitle: 'Economic Systems', chapterKey: 'economic-systems', validTitles: JSON.stringify(TITLES) })
    expect(await screen.findByText('Economic Systems')).toBeTruthy()
    expect(screen.queryByRole('radiogroup')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    expect(screen.getByRole('radiogroup')).toBeTruthy()
  })

  it('filters a long chapter list with search', async () => {
    const many = Array.from({ length: 8 }, (_, i) => `Chapter ${i + 1} topic`).concat('Inflation')
    renderUpload('dbms', { validTitles: JSON.stringify(many) })
    fireEvent.change(await screen.findByLabelText('Search chapters'), { target: { value: 'infl' } })
    expect(screen.getAllByRole('radio').map(r => r.textContent)).toEqual(['Inflation'])
  })

  it('deletes an own lesson and can undo it', async () => {
    lessonApi.deleteChapter.mockResolvedValue({})
    lessonApi.restoreChapter.mockResolvedValue({})
    renderUpload('dbms', { validTitles: JSON.stringify(TITLES) })
    await screen.findByText('Job Analysis')
    await act(async () => { fireEvent.click(screen.getByLabelText('Delete Meaning and Scope')) })
    expect(lessonApi.deleteChapter).toHaveBeenCalledWith({ token: 'tok', uploadId: 'u1' })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Undo/ })) })
    expect(lessonApi.restoreChapter).toHaveBeenCalledWith({ token: 'tok', uploadId: 'u1' })
    await waitFor(() => expect(screen.getByLabelText('Delete Meaning and Scope')).toBeTruthy())
  })

  it('whole-unit upload needs only a file', async () => {
    lessonApi.uploadChapterPdf.mockResolvedValue({ already_processed: true, script_id: 's9' })
    const { container } = renderUpload('be', { masterUpload: 'true' })
    expect(await screen.findByText('my notes / whole unit')).toBeTruthy()
    expect(screen.queryByRole('radiogroup')).toBeNull()
    chooseFile(container)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Build the lesson' })) })
    expect(lessonApi.uploadChapterPdf).toHaveBeenCalledWith(expect.objectContaining({ chapterTitle: 'slides', chapterKey: 'slides' }))
    expect(await screen.findByText(/already have this file/i)).toBeTruthy()
  })
})
