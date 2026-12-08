// Login input in the "frosted glass" style: label inside the box, see-through
// background, coral border and glow while typing. Errors use red (#FF5B5B)
// only, so they never look like the coral accent. When `shake` is true the box
// shakes once; `onShakeEnd` lets the parent reset it.

function ErrorIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 4.75v3.75M8 10.9v.1" strokeLinecap="round" />
    </svg>
  )
}

const BOX_BASE =
  'group flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 backdrop-blur-md transition-[border-color,background-color,box-shadow] duration-200'
const BOX_NORMAL =
  'border-white/[0.16] bg-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] ' +
  'focus-within:border-[#F59B74]/75 focus-within:bg-white/[0.12] ' +
  'focus-within:shadow-[inset_0_1px_0_rgba(255,255,255,0.15),0_0_20px_rgba(245,155,116,0.25)]'
const BOX_ERROR = 'border-[#FF5B5B] bg-[#FF5B5B]/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_0_18px_rgba(255,91,91,0.18)]'

function LoginField({ id, label, icon, trailing, error, shake = false, onShakeEnd, inputRef, ...inputProps }) {
  const errorId = `${id}-error`

  return (
    <div>
      <div
        onAnimationEnd={onShakeEnd}
        className={`${BOX_BASE} ${error ? BOX_ERROR : BOX_NORMAL} ${shake ? 'motion-safe:animate-shake' : ''}`}
      >
        <span
          className={`flex shrink-0 transition-colors ${
            error ? 'text-[#FF5B5B]' : 'text-[#B7AECF] group-focus-within:text-[#F59B74]'
          }`}
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <label
            htmlFor={id}
            className={`block text-[10px] font-semibold uppercase tracking-[0.08em] transition-colors ${
              error ? 'text-[#FFA3A3]' : 'text-[#CFC5E8] group-focus-within:text-[#F59B74]'
            }`}
          >
            {label}
          </label>
          <input
            ref={inputRef}
            id={id}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className="mt-0.5 w-full bg-transparent text-[15px] font-semibold text-white placeholder:font-normal placeholder:text-[#A49CBC] outline-none"
            {...inputProps}
          />
        </div>
        {trailing}
      </div>
      {error ? (
        // Text is a lighter tint of the same red so it stays readable on the purple card.
        <p id={errorId} role="alert" className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-[#FFA3A3]">
          <ErrorIcon />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  )
}

export default LoginField
