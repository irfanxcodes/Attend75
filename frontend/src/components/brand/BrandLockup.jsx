import '@fontsource/doto/900.css'
import { DEFAULT_COLLEGE_ID, getCollegeConfig } from '../../colleges/registry'

// College-aware lockup. The default remains exactly A75 × ICFAI for every
// legacy call site that does not pass a college.
function BrandLockup({ className = '', collegeId = DEFAULT_COLLEGE_ID }) {
  const college = getCollegeConfig(collegeId)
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
        {college.partnerLabel}
      </span>
      <span className="sr-only">Attend75 × {college.partnerLabel}</span>
    </div>
  )
}

export default BrandLockup
