import { useLocation } from 'react-router-dom'
import { isAdminPath } from '../../utils/adminPath'
import CollegeInterestWidget from './CollegeInterestWidget'
import InstallBanner from './InstallBanner'
import IOSInstallGuide from './IOSInstallGuide'
import NotificationPromptBanner from './NotificationPromptBanner'

/** Prompts meant for students. None of them belong on the admin console. */
export default function StudentPopups() {
  const { pathname } = useLocation()
  if (isAdminPath(pathname)) return null
  return (
    <>
      <CollegeInterestWidget />
      <InstallBanner />
      <IOSInstallGuide />
      <NotificationPromptBanner />
    </>
  )
}
