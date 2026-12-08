import { formatSyncedAt, getFirstName, getInitials } from '../../utils/rememberedProfile'

const ATTENDANCE_TARGET = 75

// Top of the login card for a returning student who chose "Remember login ID":
// a greeting, their roll number with "Not you?", and their last known attendance.
function WelcomeBackHeader({ loginId, profile, onNotYou }) {
  const firstName = getFirstName(profile?.name, loginId)
  const initials = getInitials(profile?.name, loginId)
  const percentage = profile?.overallPercentage
  const hasPercentage = Number.isFinite(percentage)
  const isAbove = hasPercentage && percentage >= ATTENDANCE_TARGET
  const syncedLabel = formatSyncedAt(profile?.syncedAt)

  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#B7AECF]">Welcome back</p>
      <h2 className="mt-1 text-3xl font-bold tracking-tight text-[#F5F5F5]">
        {firstName || 'Good to see you'}
        <span className="text-[#F59B74]">.</span>
      </h2>

      <div className="mt-3 inline-flex max-w-full items-center gap-2 rounded-full border border-white/[0.16] bg-white/[0.08] py-1 pl-1 pr-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F59B74] text-[11px] font-bold text-[#1D183E]">
          {initials}
        </span>
        <span className="truncate text-xs font-semibold text-white">{loginId}</span>
        <button
          type="button"
          onClick={onNotYou}
          className="shrink-0 text-xs text-[#B7AECF] underline-offset-2 transition hover:text-[#F2A07A] hover:underline"
        >
          Not you?
        </button>
      </div>

      {hasPercentage ? (
        <div className="mt-4 rounded-2xl border border-white/[0.16] bg-white/[0.08] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-2xl font-extrabold text-white">{percentage.toFixed(1)}%</span>
            {syncedLabel ? (
              <span className="text-[10px] uppercase tracking-[0.1em] text-[#B7AECF]">Last synced {syncedLabel}</span>
            ) : null}
          </div>
          <div className="relative mt-2.5 h-1.5 rounded-full bg-white/10" aria-hidden="true">
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.min(100, Math.max(0, percentage))}%`,
                backgroundColor: isAbove ? '#4EF0A0' : '#FFB23E',
              }}
            />
            <div className="absolute -top-1 h-3.5 w-0.5 rounded bg-white" style={{ left: `${ATTENDANCE_TARGET}%` }} />
          </div>
          <p className="mt-2 text-[11px] text-[#CFC5E8]">
            {isAbove ? 'Above' : 'Below'} the {ATTENDANCE_TARGET}% line at your last sign-in
          </p>
        </div>
      ) : null}
    </div>
  )
}

export default WelcomeBackHeader
