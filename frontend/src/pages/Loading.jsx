import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import DashboardSkeleton from '../components/skeleton/DashboardSkeleton'

function Loading() {
  const navigate = useNavigate()

  useEffect(() => {
    // Login already returned complete attendance data. Go straight to the
    // dashboard; the skeleton stays on screen until it is ready.
    navigate('/dashboard', { replace: true })
  }, [navigate])

  return <DashboardSkeleton />
}

export default Loading
