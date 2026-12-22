import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion as Motion } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import LoginField from '../components/auth/LoginField'
import CollegeSelector from '../components/auth/CollegeSelector'
import CollegeSwitchSheet, { CollegeSwitchLink } from '../components/auth/CollegeSwitchSheet'
import RememberSwitch from '../components/auth/RememberSwitch'
import WelcomeBackHeader from '../components/auth/WelcomeBackHeader'
import BrandLockup from '../components/brand/BrandLockup'
import DashboardSkeleton from '../components/skeleton/DashboardSkeleton'
import InstagramButton from '../components/common/InstagramButton'
import useAppStore from '../hooks/useAppStore'
import useMediaQuery from '../hooks/useMediaQuery'
import { isFirebaseAuthError, isPortalCredentialError, linkFirebaseCredentials, login, loginWithFirebase } from '../services/attendanceApi'
import { signInWithGoogleAndGetIdToken, signOutFirebaseUser } from '../services/firebaseAuth'
import { buildDemoSession } from '../constants/demoData'
import { calculateOverallAttendance, enrichSubjectsWithPercentage } from '../utils/calculations'
import { clearRememberedProfile, loadRememberedProfile, saveRememberedProfile } from '../utils/rememberedProfile'
import { collegeSupports, getCollegeConfig, getLoginEnabledColleges } from '../colleges/registry'
import {
  persistCollegeSelection,
  rememberedLoginIdKey,
  resolveInitialCollegeSelection,
} from '../colleges/selection'

const DEPRECATED_PASSWORD_KEY = 'attend75.rememberedPassword'
const LEGACY_REMEMBER_KEY = 'attend75_remember'

const NO_FIELD_ERRORS = { username: '', password: '' }
// Portal error codes that belong to one field; everything else is shown above the button.
const FIELD_FOR_ERROR_CODE = {
  INVALID_USERNAME: 'username',
  INCORRECT_PASSWORD: 'password',
}

function loadRememberedLoginId(collegeId) {
  if (!collegeId) return ''
  try {
    window.localStorage.removeItem(LEGACY_REMEMBER_KEY)
    window.localStorage.removeItem(DEPRECATED_PASSWORD_KEY)
    return window.localStorage.getItem(rememberedLoginIdKey(collegeId)) || ''
  } catch {
    return ''
  }
}

// Start loading the dashboard while the portal login runs, so it opens without a wait.
function prefetchDashboard() {
  import('./Loading').catch(() => {})
  import('../components/layout/AppLayout').catch(() => {})
  import('./Dashboard').catch(() => {})
}

function FormError({ message }) {
  return (
    <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-[#FF5B5B]/50 bg-[#FF5B5B]/10 px-3 py-2 text-xs font-medium text-[#FFA3A3]">
      <svg viewBox="0 0 16 16" aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0 text-[#FF5B5B]" fill="none" stroke="currentColor" strokeWidth="1.6">
        <circle cx="8" cy="8" r="6.25" />
        <path d="M8 4.75v3.75M8 10.9v.1" strokeLinecap="round" />
      </svg>
      <span>{message}</span>
    </p>
  )
}

function UserIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[17px] w-[17px]">
      <path
        fill="currentColor"
        d="M12 12a4.25 4.25 0 1 0 0-8.5 4.25 4.25 0 0 0 0 8.5Zm0 1.5c-3.18 0-9.5 1.6-9.5 4.75V20h19v-1.75c0-3.15-6.32-4.75-9.5-4.75Z"
      />
    </svg>
  )
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[17px] w-[17px]">
      <path
        fill="currentColor"
        d="M7.75 10V8a4.25 4.25 0 1 1 8.5 0v2h1A2.75 2.75 0 0 1 20 12.75v6.5A2.75 2.75 0 0 1 17.25 22h-10.5A2.75 2.75 0 0 1 4 19.25v-6.5A2.75 2.75 0 0 1 6.75 10h1Zm1.5 0h5V8a2.75 2.75 0 0 0-5.5 0v2Zm-2.5 1.5a1.25 1.25 0 0 0-1.25 1.25v6.5c0 .69.56 1.25 1.25 1.25h10.5c.69 0 1.25-.56 1.25-1.25v-6.5c0-.69-.56-1.25-1.25-1.25h-10.5Z"
      />
    </svg>
  )
}

function EyeIcon({ open }) {
  if (open) {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[17px] w-[17px] text-slate-300">
        <path
          fill="currentColor"
          d="M12 5.5c4.8 0 8.48 2.93 9.93 6.17a.75.75 0 0 1 0 .66C20.48 15.57 16.8 18.5 12 18.5S3.52 15.57 2.07 12.33a.75.75 0 0 1 0-.66C3.52 8.43 7.2 5.5 12 5.5Zm0 1.5c-4.04 0-7.17 2.34-8.4 5 1.23 2.66 4.36 5 8.4 5s7.17-2.34 8.4-5c-1.23-2.66-4.36-5-8.4-5Zm0 2.25a2.75 2.75 0 1 1 0 5.5 2.75 2.75 0 0 1 0-5.5Z"
        />
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[17px] w-[17px] text-slate-300">
      <path
        fill="currentColor"
        d="M3.28 2.22a.75.75 0 0 0-1.06 1.06l2.22 2.22A12.16 12.16 0 0 0 2.07 11.67a.75.75 0 0 0 0 .66C3.52 15.57 7.2 18.5 12 18.5c1.74 0 3.33-.39 4.72-1.03l4 4a.75.75 0 1 0 1.06-1.06L3.28 2.22ZM12 17c-4.04 0-7.17-2.34-8.4-5 .5-1.08 1.32-2.11 2.38-2.94l1.92 1.92A3.98 3.98 0 0 0 12 16a3.97 3.97 0 0 0 2.98-1.34l.66.66A9.58 9.58 0 0 1 12 17Zm0-9.75c2.9 0 5.41 1.2 7.1 2.98a9.58 9.58 0 0 1 1.3 1.77 10.3 10.3 0 0 1-1.95 2.67l-1.08-1.08A3.97 3.97 0 0 0 12 8a4.1 4.1 0 0 0-.82.08L9.66 6.56A10.47 10.47 0 0 1 12 7.25Z"
      />
    </svg>
  )
}

function LoadingSpinner() {
  return (
    <svg className="h-5 w-5 animate-spin text-[#2F254D]" viewBox="0 0 24 24" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" fill="none" />
      <path
        className="opacity-95"
        fill="currentColor"
        d="M12 3a9 9 0 0 1 9 9h-3a6 6 0 0 0-6-6V3Z"
      />
    </svg>
  )
}

function Login() {
  const navigate = useNavigate()
  const { actions } = useAppStore()

  // Rotating messages. While the portal checks the roll number and password the
  // form stays on screen (so a wrong password shows its error right there);
  // the dashboard skeleton only appears once the details are accepted.
  const CHECKING_MESSAGES = [
    'Checking your details...',
    'Talking to the portal...',
    'Still checking, the portal is slow...',
  ]
  const LOADING_MESSAGES = [
    'Loading your attendance...',
    'Fetching your subjects...',
    'Almost there...',
    'Just a moment...',
  ]
  const [signingInMessage, setSigningInMessage] = useState(CHECKING_MESSAGES[0])
  const [showLoadingSkeleton, setShowLoadingSkeleton] = useState(false)
  const messageIndexRef = useRef(0)
  const messageTimerRef = useRef(null)
  const loginAbortRef = useRef(null)

  function startMessageCycle(messages) {
    if (messageTimerRef.current) window.clearInterval(messageTimerRef.current)
    messageIndexRef.current = 0
    setSigningInMessage(messages[0])
    messageTimerRef.current = window.setInterval(() => {
      // Stay on the last message instead of looping back to the first.
      messageIndexRef.current = Math.min(messageIndexRef.current + 1, messages.length - 1)
      setSigningInMessage(messages[messageIndexRef.current])
    }, 3000)
  }

  function stopMessageCycle() {
    if (messageTimerRef.current) {
      window.clearInterval(messageTimerRef.current)
      messageTimerRef.current = null
    }
    setSigningInMessage(CHECKING_MESSAGES[0])
  }

  function showDashboardSkeleton() {
    setShowLoadingSkeleton(true)
    startMessageCycle(LOADING_MESSAGES)
  }
  const availableColleges = getLoginEnabledColleges()
  const [initialCollegeSelection] = useState(() => resolveInitialCollegeSelection({ enabledColleges: availableColleges }))
  const [collegeId, setCollegeId] = useState(initialCollegeSelection.collegeId)
  const [canChangeCollege, setCanChangeCollege] = useState(initialCollegeSelection.canChangeCollege)
  const [showCollegeSheet, setShowCollegeSheet] = useState(false)
  const switchCollegeLinkRef = useRef(null)
  const college = collegeId ? getCollegeConfig(collegeId) : null
  // Large screens show the brand in its own half instead of the top header
  const isWide = useMediaQuery('(min-width: 1024px)')
  const googleLinkingEnabled = college ? collegeSupports(college.capabilities, 'googleLinking') : false
  const [initialLoginId] = useState(() => loadRememberedLoginId(initialCollegeSelection.collegeId))
  const [form, setForm] = useState({ username: initialLoginId, password: '' })
  // "Keep me signed in": on by default. Keeps the session until logout and
  // remembers the login ID on this device.
  const [rememberLoginId, setRememberLoginId] = useState(true)
  // Returning student with a remembered ID: show the welcome-back card (password only).
  const [showWelcomeBack, setShowWelcomeBack] = useState(!!initialLoginId)
  const [rememberedProfile, setRememberedProfile] = useState(() => (
    initialLoginId ? loadRememberedProfile(initialLoginId, initialCollegeSelection.collegeId) : null
  ))
  const [fieldErrors, setFieldErrors] = useState(NO_FIELD_ERRORS)
  const [shakeField, setShakeField] = useState(null)
  const usernameInputRef = useRef(null)
  const passwordInputRef = useRef(null)
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false)
  const [firebaseToken, setFirebaseToken] = useState('')
  const [showLinkingForm, setShowLinkingForm] = useState(false)
  const [linkForm, setLinkForm] = useState({ rollNumber: '', password: '' })
  const [isLinkingSubmitting, setIsLinkingSubmitting] = useState(false)
  const [linkError, setLinkError] = useState('')
  const [isAuthOverlayMounted, setIsAuthOverlayMounted] = useState(false)
  const [isAuthOverlayVisible, setIsAuthOverlayVisible] = useState(false)

  useEffect(() => () => {
    loginAbortRef.current?.abort()
    if (messageTimerRef.current) {
      window.clearInterval(messageTimerRef.current)
    }
  }, [])

  const isAuthLoading = isGoogleSubmitting || isLinkingSubmitting

  // Show an error under one field, shake that field once and move the cursor into it.
  function showFieldError(field, message) {
    setFieldErrors({ ...NO_FIELD_ERRORS, [field]: message })
    setShakeField(field)
    const input = field === 'username' ? usernameInputRef.current : passwordInputRef.current
    window.requestAnimationFrame(() => {
      input?.focus()
      input?.select()
    })
  }

  function updateField(field, value) {
    setForm((current) => ({ ...current, [field]: value }))
    if (fieldErrors[field]) setFieldErrors((current) => ({ ...current, [field]: '' }))
  }

  function handleRememberChange(next) {
    setRememberLoginId(next)
    if (!next) {
      try {
        localStorage.removeItem(rememberedLoginIdKey(collegeId))
        localStorage.removeItem(DEPRECATED_PASSWORD_KEY)
        localStorage.removeItem(LEGACY_REMEMBER_KEY)
      } catch {
        // Ignore unavailable storage
      }
      clearRememberedProfile(collegeId)
    }
  }

  function handleCollegeSelect(nextCollegeId) {
    const selected = persistCollegeSelection(nextCollegeId, { enabledColleges: availableColleges })
    const rememberedId = loadRememberedLoginId(selected)
    setCollegeId(selected)
    setCanChangeCollege(true)
    setForm({ username: rememberedId, password: '' })
    setRememberLoginId(true)
    setShowWelcomeBack(Boolean(rememberedId))
    setRememberedProfile(rememberedId ? loadRememberedProfile(rememberedId, selected) : null)
    setFieldErrors(NO_FIELD_ERRORS)
    setError('')
  }

  const closeCollegeSheet = useCallback(() => {
    setShowCollegeSheet(false)
    // Give focus back to the link that opened the sheet.
    window.requestAnimationFrame(() => switchCollegeLinkRef.current?.focus())
  }, [])
  function handleSwitchCollege(nextCollegeId) {
    loginAbortRef.current?.abort()
    handleCollegeSelect(nextCollegeId)
    closeCollegeSheet()
  }

  function switchToAnotherAccount() {
    setShowWelcomeBack(false)
    setForm({ username: '', password: '' })
    setFieldErrors(NO_FIELD_ERRORS)
    setError('')
    window.requestAnimationFrame(() => usernameInputRef.current?.focus())
  }

  useEffect(() => {
    let closeTimer = null

    if (isAuthLoading) {
      setIsAuthOverlayMounted(true)
      window.requestAnimationFrame(() => {
        setIsAuthOverlayVisible(true)
      })
    } else if (isAuthOverlayMounted) {
      setIsAuthOverlayVisible(false)
      closeTimer = window.setTimeout(() => {
        setIsAuthOverlayMounted(false)
      }, 220)
    }

    return () => {
      if (closeTimer) {
        window.clearTimeout(closeTimer)
      }
    }
  }, [isAuthLoading, isAuthOverlayMounted])

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    if (!form.username.trim()) {
      showFieldError('username', collegeId === 'cmr' ? 'Enter your registered mobile number.' : 'Enter your roll number.')
      return
    }
    if (!form.password) {
      showFieldError('password', 'Enter your password.')
      return
    }
    setFieldErrors(NO_FIELD_ERRORS)
    prefetchDashboard()
    loginAbortRef.current?.abort()
    const controller = new AbortController()
    loginAbortRef.current = controller
    let signedIn = false

    try {
      setError('')
      setIsSubmitting(true)
      setShowLoadingSkeleton(false)
      startMessageCycle(CHECKING_MESSAGES)
      let skeletonShown = false
      const session = await login({ ...form, collegeId, keepSignedIn: rememberLoginId }, {
        signal: controller.signal,
        // The portal accepted the details: switch to the skeleton while attendance loads.
        onAuthenticated: () => {
          if (controller.signal.aborted) return
          skeletonShown = true
          showDashboardSkeleton()
        },
      })

      try {
        localStorage.removeItem(LEGACY_REMEMBER_KEY)
        localStorage.removeItem(DEPRECATED_PASSWORD_KEY)
        if (rememberLoginId) {
          localStorage.setItem(rememberedLoginIdKey(collegeId), form.username.trim())
          const subjects = enrichSubjectsWithPercentage(session.attendanceData?.subjects || [])
          saveRememberedProfile({
            rollNumber: form.username,
            name: session.name,
            overallPercentage: subjects.length ? calculateOverallAttendance(subjects).percentage : null,
            collegeId,
          })
        } else {
          localStorage.removeItem(rememberedLoginIdKey(collegeId))
          clearRememberedProfile(collegeId)
        }
      } catch {
        // Login should not fail just because browser storage is unavailable.
      }

      actions.setAuthSession(session)
      actions.setAttendanceData(session.attendanceData, session)
      signedIn = true
      if (!skeletonShown) showDashboardSkeleton()
      navigate('/loading')
    } catch (requestError) {
      if (requestError?.name !== 'AbortError') {
        const field = FIELD_FOR_ERROR_CODE[(requestError?.code || '').toUpperCase()]
        const message = collegeId === 'cmr' && field === 'username'
          ? 'That registered mobile number was not accepted. Please check and try again.'
          : requestError.message
        // The welcome-back card has no roll number box, so roll number errors go above the button.
        if (field && !(field === 'username' && showWelcomeBack)) {
          showFieldError(field, message)
        } else {
          setError(message)
        }
      }
    } finally {
      if (loginAbortRef.current === controller) {
        loginAbortRef.current = null
      }
      // After a successful sign-in the skeleton stays up until the dashboard
      // replaces it, so the login form never flashes back in between.
      if (!signedIn) {
        setIsSubmitting(false)
        setShowLoadingSkeleton(false)
        stopMessageCycle()
      }
    }
  }

  async function handleGoogleSignIn() {
    if (!googleLinkingEnabled) return
    try {
      setError('')
      setLinkError('')
      setIsGoogleSubmitting(true)
      prefetchDashboard()

      const googleResult = await signInWithGoogleAndGetIdToken()
      if (!googleResult) {
        // Redirect flow (iOS PWA) — page will reload with the result
        return
      }
      const token = googleResult.idToken
      setFirebaseToken(token)

      const firebaseResult = await loginWithFirebase(token)

      if (firebaseResult.linked && firebaseResult.session) {
        actions.setAuthSession(firebaseResult.session)
        actions.setAttendanceData(firebaseResult.session.attendanceData, firebaseResult.session)
        navigate('/loading')
        return
      }

      setLinkForm({ rollNumber: '', password: '' })
      setShowLinkingForm(true)
    } catch (requestError) {
      if (isPortalCredentialError(requestError)) {
        setLinkError(requestError.message)
        setShowLinkingForm(true)
        return
      }
      if (isFirebaseAuthError(requestError)) {
        try {
          await signOutFirebaseUser()
        } catch {
          // Ignore local sign-out failures and still show the actionable error message.
        }
        setError(requestError.message)
        return
      }
      setError(requestError.message)
    } finally {
      setIsGoogleSubmitting(false)
    }
  }

  async function handleLinkCredentials(event) {
    event.preventDefault()

    try {
      setLinkError('')
      setIsLinkingSubmitting(true)

      const linkResult = await linkFirebaseCredentials({
        idToken: firebaseToken,
        rollNumber: linkForm.rollNumber,
        password: linkForm.password,
      })

      if (!linkResult.linked || !linkResult.session) {
        throw new Error('Credential linking is not complete yet. Please try again.')
      }

      actions.setAuthSession(linkResult.session)
      actions.setAttendanceData(linkResult.session.attendanceData, linkResult.session)
      navigate('/loading')
    } catch (requestError) {
      if (isFirebaseAuthError(requestError)) {
        try {
          await signOutFirebaseUser()
        } catch {
          // Ignore local sign-out failures and still show the actionable error message.
        }
        setLinkError(requestError.message)
        return
      }
      setLinkError(requestError.message)
    } finally {
      setIsLinkingSubmitting(false)
    }
  }

  if (!college) {
    return <CollegeSelector colleges={availableColleges} onSelect={handleCollegeSelect} />
  }

  return (
    <section className="login-doodle relative min-h-dvh px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-6 sm:px-6">
      <div
        className={`mx-auto flex min-h-[calc(100dvh-2rem)] w-full max-w-5xl flex-col sm:min-h-[calc(100dvh-3rem)] lg:flex-row lg:items-center lg:gap-12 ${
          isAuthLoading ? 'pointer-events-none select-none blur-[2px] brightness-75' : ''
        }`}
      >
        {isWide ? null : (
          <header className="flex w-full shrink-0 items-center gap-3">
            <h1 className="overflow-hidden">
              <MotionConfig reducedMotion="user">
                <AnimatePresence mode="popLayout" initial={false}>
                  <Motion.span
                    key={collegeId}
                    className="block"
                    initial={{ y: '110%', opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: '-110%', opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                  >
                    <BrandLockup collegeId={collegeId} />
                  </Motion.span>
                </AnimatePresence>
              </MotionConfig>
            </h1>
          </header>
        )}
        {/* Large screens: the brand gets its own half, the form sits in the other */}
        {isWide ? (
          <div className="flex flex-1 flex-col items-start justify-center">
            <p aria-hidden="true" className="font-['Doto'] text-[120px] font-black leading-[0.8] text-[#F2F2F2]">
              A<span className="text-[#FF6B3D]">75</span>
            </p>
            <p aria-hidden="true" className="mt-6 flex items-center gap-3">
              <span className="text-2xl font-medium leading-none text-[#B7AECF]">×</span>
              <span className="font-['Times_New_Roman',Times,'Noto_Serif',Georgia,serif] text-[44px] leading-none tracking-[0.02em] text-[#F5F5F5]">{college.partnerLabel}</span>
            </p>
            <h1 className="mt-8 max-w-sm text-lg font-semibold leading-snug text-[#E6E1F5]">
              <span className="sr-only">Attend75 × {college.partnerLabel}. </span>
              Attendance, marks and notices from your college portal.
            </h1>
          </div>
        ) : null}

        <div className="flex flex-1 flex-col items-center justify-center gap-6 py-6">

        <form
          onSubmit={handleSubmit}
          noValidate
          className="relative w-full max-w-md overflow-hidden rounded-3xl border border-white/[0.14] bg-[#4E4670] bg-[radial-gradient(120%_70%_at_0%_0%,#7A5C9E_0%,#4E4670_55%)] p-6 shadow-[0_24px_60px_rgba(20,16,44,0.45),inset_0_1px_0_rgba(255,255,255,0.1)] sm:p-7"
        >
          {/* Soft coral glow behind the glass fields */}
          <div aria-hidden="true" className="pointer-events-none absolute -right-16 top-28 h-48 w-48 rounded-full bg-[#F59B74] opacity-40 blur-[60px]" />
          <MotionConfig reducedMotion="user">
          <Motion.div
            key={collegeId}
            className="relative"
            initial={canChangeCollege ? { opacity: 0, y: 10 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: [0.25, 1, 0.4, 1] }}
          >
          {showWelcomeBack ? (
            <WelcomeBackHeader loginId={form.username} profile={rememberedProfile} onNotYou={switchToAnotherAccount} />
          ) : (
            <div className="space-y-1">
              <h2 className="text-xl font-semibold text-[#F5F5F5]">Sign in</h2>
              <p className="text-xs text-[#CFC5E8]">We use your portal login only to read your attendance.</p>
            </div>
          )}

          <div className={`${showWelcomeBack ? 'mt-4' : 'mt-5'} space-y-2.5`}>
            {showWelcomeBack ? null : (
              <LoginField
                id="login-username"
                label={collegeId === 'cmr' ? college.loginLabel : 'Login ID'}
                icon={<UserIcon />}
                inputRef={usernameInputRef}
                type={collegeId === 'cmr' ? 'tel' : 'text'}
                inputMode={collegeId === 'cmr' ? 'numeric' : undefined}
                autoComplete="username"
                autoCapitalize={collegeId === 'cmr' ? 'none' : 'characters'}
                spellCheck={false}
                value={form.username}
                onChange={(event) => updateField('username', event.target.value)}
                placeholder={collegeId === 'cmr' ? 'Registered mobile number' : 'Roll number'}
                readOnly={isSubmitting}
                error={fieldErrors.username}
                shake={shakeField === 'username'}
                onShakeEnd={() => setShakeField(null)}
              />
            )}

            <LoginField
              id="login-password"
              label="Password"
              icon={<LockIcon />}
              inputRef={passwordInputRef}
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={form.password}
              onChange={(event) => updateField('password', event.target.value)}
              placeholder="Enter your password"
              readOnly={isSubmitting}
              error={fieldErrors.password}
              shake={shakeField === 'password'}
              onShakeEnd={() => setShakeField(null)}
              trailing={(
                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  className="flex rounded-lg p-1 text-[#B7AECF] transition hover:bg-white/10 hover:text-white"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  <EyeIcon open={showPassword} />
                </button>
              )}
            />
          </div>

          {showWelcomeBack ? null : (
            <div className="mt-3">
              <RememberSwitch checked={rememberLoginId} onChange={handleRememberChange} label="Keep me signed in" />
            </div>
          )}

          {error ? <FormError message={error} /> : null}

          <div className={`${showWelcomeBack ? 'mt-5' : 'mt-5'} space-y-3`}>
            <button
              type="submit"
              disabled={isSubmitting}
              className="h-12 w-full rounded-full bg-[#F59B74]/[0.92] text-sm font-extrabold text-[#1D183E] shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_8px_22px_rgba(245,155,116,0.35)] transition hover:bg-[#F59B74] active:scale-[0.98] disabled:opacity-60"
            >
              {isSubmitting ? (
                <span key={signingInMessage} className="inline-flex animate-fade-in items-center justify-center gap-2">
                  <svg className="h-4 w-4 motion-safe:animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
                    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                  </svg>
                  {signingInMessage}
                </span>
              ) : (
                <span>{showWelcomeBack ? 'Unlock dashboard' : 'Sign in'}</span>
              )}
            </button>

            {isSubmitting && !showLoadingSkeleton ? (
              <button
                type="button"
                onClick={() => loginAbortRef.current?.abort()}
                className="mx-auto block rounded-full px-3 py-1 text-xs font-semibold text-[#CFC5E8] transition hover:bg-white/10 hover:text-white"
              >
                Cancel
              </button>
            ) : null}

            {showWelcomeBack ? (
              <div className="flex items-center justify-center gap-2 text-xs text-[#B7AECF]">
                <button type="button" onClick={switchToAnotherAccount} className="font-medium transition hover:text-[#F2A07A]">
                  Use another account
                </button>
                {googleLinkingEnabled ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={isGoogleSubmitting || isSubmitting || isLinkingSubmitting}
                      className="font-medium transition hover:text-[#F2A07A] disabled:opacity-60"
                    >
                      Continue with Google
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}

            {showWelcomeBack || !googleLinkingEnabled ? null : (
              <div className="flex gap-2.5">
                {googleLinkingEnabled ? (
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                  disabled={isGoogleSubmitting || isSubmitting || isLinkingSubmitting}
                  aria-label="Continue with Google"
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-white/[0.18] bg-white/10 text-[13px] font-semibold text-[#F5F5F5] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md transition hover:bg-white/[0.15] active:scale-[0.98] disabled:opacity-60"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4">
                      <path fill="#EA4335" d="M12.25 10.2v3.92h5.54c-.24 1.27-.96 2.34-2.04 3.06l3.31 2.57c1.93-1.78 3.04-4.4 3.04-7.5 0-.72-.06-1.41-.18-2.05h-9.67Z" />
                      <path fill="#34A853" d="M6.5 14.28l-.75.58-2.64 2.05A9.93 9.93 0 0 0 12 22c2.7 0 4.97-.89 6.63-2.43l-3.31-2.57c-.91.61-2.07.98-3.32.98-2.6 0-4.81-1.76-5.6-4.13Z" />
                      <path fill="#FBBC05" d="M3.11 7.09A9.88 9.88 0 0 0 2.5 10c0 1.06.17 2.08.61 2.91 0 .01 3.39-2.63 3.39-2.63A5.9 5.9 0 0 1 6.4 10c0-.43.07-.86.2-1.25Z" />
                      <path fill="#4285F4" d="M12 5.98c1.47 0 2.78.5 3.82 1.49l2.86-2.86C16.97 3.03 14.7 2 12 2a9.93 9.93 0 0 0-8.89 5.09L6.4 9.75C7.19 7.74 9.4 5.98 12 5.98Z" />
                    </svg>
                  <span>{isGoogleSubmitting ? 'Signing in…' : 'Google'}</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    const demoSession = buildDemoSession()
                    actions.setAuthSession(demoSession)
                    actions.setAttendanceData(demoSession.attendanceData, demoSession)
                    navigate('/app/dashboard')
                  }}
                  aria-label="Explore as Guest"
                  disabled={isSubmitting || isGoogleSubmitting}
                  className="h-11 flex-1 rounded-full border border-white/[0.18] bg-white/10 text-[13px] font-semibold text-[#F5F5F5] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md transition hover:bg-white/[0.15] active:scale-[0.98] disabled:opacity-60"
                >
                  Guest
                </button>
              </div>
            )}

            <p className="pt-1 text-center text-[10px] text-[#B7AECF]/80">
              By signing in you agree to our{' '}
              <a href="/terms" className="text-[#CFC5E8] underline underline-offset-2 hover:text-[#F2A07A] transition">
                Terms &amp; Conditions
              </a>
            </p>
          </div>
          </Motion.div>
          </MotionConfig>
        </form>
        {canChangeCollege && availableColleges.length > 1 ? (
          <CollegeSwitchLink
            collegeName={college.displayName}
            onOpen={() => setShowCollegeSheet(true)}
            disabled={isSubmitting || isGoogleSubmitting}
            buttonRef={switchCollegeLinkRef}
          />
        ) : null}

        <div className="text-center">
          <div className="flex items-center justify-center gap-2">
            <span className="text-[11px] text-[#B7AECF]">Follow us on</span>
            <InstagramButton className="h-7 w-7 bg-[#5B5485]" iconClassName="h-3.5 w-3.5" />
          </div>
          <div className="mt-3">
            <a href="/terms" className="text-[11px] text-[#7A6F94] underline underline-offset-2 hover:text-[#B7AECF] transition">
              Terms &amp; Conditions
            </a>
          </div>
        </div>
        </div>
      </div>

      {/* Once the portal has accepted the details, show the dashboard's skeleton
          while attendance loads, so the dashboard fills in instead of waiting on
          the form. Wrong details never get here: their error shows on the form. */}
      {isSubmitting && showLoadingSkeleton ? (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-[#5B5878] animate-fade-in">
          <DashboardSkeleton />
          <div className="fixed inset-x-0 bottom-[calc(88px+env(safe-area-inset-bottom))] z-30 flex justify-center px-4 md:bottom-8">
            <div className="flex items-center gap-2.5 rounded-full border border-white/10 bg-[#2D2845]/95 py-2 pl-3.5 pr-2 shadow-[0_8px_30px_rgba(0,0,0,0.35)] backdrop-blur">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full rounded-full bg-[#F59B74] opacity-75 motion-safe:animate-ping" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#F59B74]" />
              </span>
              <span key={signingInMessage} aria-live="polite" className="animate-fade-in text-xs font-medium text-[#F5F5F5]">
                {signingInMessage}
              </span>
              <button
                type="button"
                onClick={() => loginAbortRef.current?.abort()}
                className="rounded-full px-2.5 py-1 text-xs font-semibold text-[#B7AECF] transition hover:bg-white/10 hover:text-white"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <CollegeSwitchSheet
        open={showCollegeSheet}
        colleges={availableColleges}
        currentCollegeId={collegeId}
        onSelect={handleSwitchCollege}
        onClose={closeCollegeSheet}
      />
      {showLinkingForm ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 px-3 py-4 backdrop-blur-sm sm:px-6">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/20 bg-[#4F487A] p-4 shadow-xl sm:p-5">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-[#F5F5F5]">Link Portal Credentials</h3>
                <p className="mt-1 text-xs text-slate-300">Enter roll number and password once. Your credentials are encrypted.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (isLinkingSubmitting) return
                  setShowLinkingForm(false)
                  setLinkError('')
                }}
                className="rounded-md px-2 py-1 text-sm text-slate-200 hover:bg-white/10"
                aria-label="Close credential linking"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleLinkCredentials} className="space-y-3">
              <input
                type="text"
                value={linkForm.rollNumber}
                onChange={(event) => setLinkForm((current) => ({ ...current, rollNumber: event.target.value }))}
                placeholder="Roll number"
                className="h-[42px] w-full rounded-[8px] border border-white/30 bg-transparent px-3 text-sm text-white placeholder:text-slate-300 outline-none"
              />

              <input
                type="password"
                value={linkForm.password}
                onChange={(event) => setLinkForm((current) => ({ ...current, password: event.target.value }))}
                placeholder="Portal password"
                className="h-[42px] w-full rounded-[8px] border border-white/30 bg-transparent px-3 text-sm text-white placeholder:text-slate-300 outline-none"
              />

              {linkError ? (
                <p className="rounded-md border border-rose-300/50 bg-rose-500/15 px-3 py-2 text-xs text-rose-100">{linkError}</p>
              ) : null}

              <button
                type="submit"
                disabled={isLinkingSubmitting || isGoogleSubmitting || isSubmitting}
                className="h-[42px] w-full rounded-[8px] border border-[#E2BC8B]/85 bg-[#E2BC8B] text-sm font-semibold text-[#1D183E] transition hover:bg-[#D9AA6F] disabled:opacity-60"
              >
                {isLinkingSubmitting ? 'Linking credentials...' : 'Link Credentials'}
              </button>
            </form>
          </div>
        </div>
      ) : null}

      {isAuthOverlayMounted ? (
        <div
          className={`fixed inset-0 z-50 flex items-center justify-center bg-[#1A1530]/45 px-4 backdrop-blur-[1.5px] transition-opacity duration-200 ${
            isAuthOverlayVisible ? 'opacity-100' : 'opacity-0'
          } ${isAuthLoading ? 'pointer-events-auto' : 'pointer-events-none'}`}
        >
          <div
            className={`w-full max-w-xs rounded-2xl border border-white/20 bg-[#F4E7D3] p-5 text-center shadow-2xl transition-all duration-200 ${
              isAuthOverlayVisible ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-1 scale-[0.98] opacity-0'
            }`}
          >
            <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#E7D2B0]">
              <LoadingSpinner />
            </div>
            <p className="text-sm font-semibold tracking-wide text-[#2F254D]">{isSubmitting ? signingInMessage : 'Signing you in...'}</p>
            <p className="mt-1 text-xs text-[#5A4E77]">Please wait while we set up your account.</p>
          </div>
        </div>
      ) : null}
    </section>
  )
}

export default Login
