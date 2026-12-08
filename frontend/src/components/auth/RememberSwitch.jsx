// On/off switch used for "Remember login ID".

function RememberSwitch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-[32px] items-center gap-2.5 text-xs text-[#CFC5E8]"
    >
      <span
        aria-hidden="true"
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200 ${
          checked ? 'bg-[#F59B74]' : 'bg-white/20'
        }`}
      >
        <span
          className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full shadow-sm transition-transform duration-200 ${
            checked ? 'translate-x-4 bg-[#1D183E]' : 'translate-x-0 bg-white'
          }`}
        />
      </span>
      <span>{label}</span>
    </button>
  )
}

export default RememberSwitch
