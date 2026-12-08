import '@fontsource/doto/900.css'

// "A75 × ICFAI" lockup for the top-left of the login screen.
// A75 uses the dot-matrix Doto type from the splash screen.
// ICFAI is a serif text stand-in for the official wordmark; replace it with the
// logo file (white version, SVG or transparent PNG) once it is in /public.
function BrandLockup({ className = '' }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <span aria-hidden="true" className="font-['Doto'] text-[30px] font-black leading-none text-[#F2F2F2]">
        A<span className="text-[#FF6B3D]">75</span>
      </span>
      <span aria-hidden="true" className="text-base font-medium leading-none text-[#B7AECF]">
        ×
      </span>
      <span
        aria-hidden="true"
        className="font-['Times_New_Roman',Times,'Noto_Serif',Georgia,serif] text-[24px] font-normal leading-none tracking-[0.02em] text-[#F5F5F5]"
      >
        ICFAI
      </span>
      <span className="sr-only">Attend75 × ICFAI</span>
    </div>
  )
}

export default BrandLockup
