import useAppStore from '../hooks/useAppStore'
import CmrHistoryPage from './CmrHistoryPage'
import HistoryPage from './HistoryPage'

function History() {
  const { state: { session } } = useAppStore()
  return session.collegeId === 'cmr' ? <CmrHistoryPage /> : <HistoryPage />
}

export default History
