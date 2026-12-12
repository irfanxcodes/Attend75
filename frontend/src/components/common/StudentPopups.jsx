import { useLocation } from 'react-router-dom'
import { isAdminPath } from '../../utils/adminPath'
import CollegeInterestWidget from './CollegeInterestWidget'
import InstallBanner from './InstallBanner'
import IOSInstallGuide from './IOSInstallGuide'
import NotificationPromptBanner from './NotificationPromptBanner'
import useAppStore from '../../hooks/useAppStore'
import { collegeSupports } from '../../colleges/registry'

/** Prompts meant for students. None of them belong on the admin console. */
export default function StudentPopups() {
  const { pathname } = useLocation()
  const { state: { session } } = useAppStore()
  if (isAdminPath(pathname)) return null
  return (
    <>
      {session.collegeId === 'icfai' ? <CollegeInterestWidget /> : null}
      <InstallBanner />
      <IOSInstallGuide />
      {collegeSupports(session.capabilities, 'pushNotifications') ? <NotificationPromptBanner /> : null}
    </>
  )
}
