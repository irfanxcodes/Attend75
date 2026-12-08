import { act, render } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import { AppStateProvider } from '../store/AppStateProvider'
import useAppStore from '../hooks/useAppStore'

function Probe({ onStore }) {
  onStore(useAppStore())
  return null
}

beforeEach(() => {
  localStorage.clear()
})

it('keeps the semester list when a semester comes back without one', () => {
  const store = { current: null }
  render(<AppStateProvider><Probe onStore={(value) => { store.current = value }} /></AppStateProvider>)
  const semesters = [{ id: '5', label: 'Semester 5' }, { id: '6', label: 'Semester 6' }]

  act(() => store.current.actions.setAuthSession({ id: 'R1', rollNumber: 'R1', name: 'Test', token: 'tok', expiresAt: '2099-01-01T00:00:00Z', semesters, selectedSemester: '5' }))
  act(() => store.current.actions.setSessionSemesters(semesters, '5', [], undefined))
  // Semester 6 has no data yet, so the portal page has no semester list.
  act(() => store.current.actions.setSessionSemesters([], '6', [], undefined))

  expect(store.current.state.session.semesters).toEqual(semesters)
  expect(store.current.state.session.selectedSemester).toBe('6')
  expect(JSON.parse(localStorage.getItem('attend75.persistedSession')).semesters).toEqual(semesters)
})
