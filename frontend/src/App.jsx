import { BrowserRouter } from 'react-router-dom'
import AppRoutes from './routes/AppRoutes'
import OfflineIndicator from './components/common/OfflineIndicator'
import UpdateNotification from './components/common/UpdateNotification'
import StudentPopups from './components/common/StudentPopups'

function App() {
  return (
    <BrowserRouter>
      <div className="min-h-dvh text-[#F7F4FF]">
        <OfflineIndicator />
        <AppRoutes />
        <StudentPopups />
        <UpdateNotification />
      </div>
    </BrowserRouter>
  )
}

export default App
