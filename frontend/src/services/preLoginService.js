// Pre-login was removed because it transmitted portal credentials before the
// user explicitly submitted the form. Keep a compatibility no-op for any stale
// bundled imports while all new logins start from Login.handleSubmit.

const noOp = () => null
const noOpAsync = async () => null

export const preLoginService = {
  startLogin: noOpAsync,
  getJobId: noOp,
  getTimeSaved: () => 0,
  reset: noOp,
  subscribe: () => noOp,
  isInProgress: () => false,
}

export function usePreLogin() {
  return {
    triggerPreLogin: noOpAsync,
    schedulePreLoginCheck: noOp,
    isPreLoginActive: false,
    getJobId: noOp,
    reset: noOp,
  }
}

export default preLoginService
