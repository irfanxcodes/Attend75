import { ADMIN_COLLEGES } from './adminColleges'

/**
 * College toggle for the admin console. It renders nothing while there is only
 * one college. `attention` maps a college id to a count (for example Friend
 * Circle payments waiting), shown as a dot on the college that is not selected
 * so nothing is missed.
 */
export default function CollegeSwitch({ value, onChange, attention = {}, disabled = false }) {
  if (ADMIN_COLLEGES.length < 2) return null
  return (
    <div role="group" aria-label="College" className="flex shrink-0 rounded-lg border border-white/10 bg-black/25 p-0.5">
      {ADMIN_COLLEGES.map((college) => {
        const selected = college.id === value
        const waiting = !selected && attention[college.id] > 0
        return (
          <button
            key={college.id}
            type="button"
            aria-pressed={selected}
            title={college.name}
            disabled={disabled}
            onClick={() => !selected && onChange(college.id)}
            className={`relative rounded-md px-3 py-1 text-[12px] font-bold transition disabled:opacity-60 ${
              selected ? 'bg-[#FF916C] text-[#16131F]' : 'text-[#D8D4E7] hover:bg-white/10'
            }`}
          >
            {college.short}
            {waiting && (
              <span
                className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-[#FFB23E] ring-2 ring-[#1e1932]"
                aria-label={`${attention[college.id]} waiting in ${college.short}`}
              />
            )}
          </button>
        )
      })}
    </div>
  )
}
