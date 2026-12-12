import '@fontsource/doto/900.css'

function CollegeSelector({ colleges, onSelect }) {
  return (
    <section className="login-doodle relative min-h-dvh px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-6 sm:px-6">
      <div className="mx-auto flex min-h-[calc(100dvh-2rem)] w-full max-w-5xl flex-col sm:min-h-[calc(100dvh-3rem)]">
        <header className="w-full shrink-0">
          <span className="font-['Doto'] text-[30px] font-black leading-none text-[#F2F2F2]" aria-label="Attend75">
            A<span className="text-[#FF6B3D]">75</span>
          </span>
        </header>

        <div className="flex flex-1 items-center justify-center py-6">
          <div className="relative w-full max-w-md overflow-hidden rounded-3xl border border-white/[0.14] bg-[#4E4670] bg-[radial-gradient(120%_70%_at_0%_0%,#7A5C9E_0%,#4E4670_55%)] p-6 shadow-[0_24px_60px_rgba(20,16,44,0.45),inset_0_1px_0_rgba(255,255,255,0.1)] sm:p-7">
            <div aria-hidden="true" className="pointer-events-none absolute -right-16 top-20 h-48 w-48 rounded-full bg-[#F59B74] opacity-35 blur-[60px]" />
            <div className="relative">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#F2A07A]">First, choose your portal</p>
              <h1 className="mt-1 text-2xl font-semibold text-[#F5F5F5]">Select your college</h1>
              <p className="mt-1 text-xs leading-relaxed text-[#CFC5E8]">You only need to do this once on this device.</p>

              <div className="mt-5 space-y-3">
                {colleges.map((college) => (
                  <button
                    key={college.id}
                    type="button"
                    onClick={() => onSelect(college.id)}
                    className="group flex w-full items-center gap-3 rounded-2xl border border-white/[0.14] bg-white/[0.07] px-4 py-3.5 text-left transition hover:border-[#F59B74]/60 hover:bg-white/[0.11] active:scale-[0.99]"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2D2845]/80 font-['Space_Grotesk'] text-sm font-extrabold text-[#FF916C] ring-1 ring-white/10">
                      {college.partnerLabel}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-[#F7F4FF]">{college.displayName}</span>
                      <span className="mt-0.5 block text-[11px] text-[#B7AECF]">Sign in with your {college.loginLabel.toLowerCase()}</span>
                    </span>
                    <span className="text-lg text-[#B7AECF] transition group-hover:translate-x-0.5 group-hover:text-[#FF916C]" aria-hidden="true">›</span>
                  </button>
                ))}
              </div>

              <p className="mt-5 text-center text-[10px] text-[#9F9AB5]">Your college choice only changes portal data. The Attend75 design stays the same.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

export default CollegeSelector
