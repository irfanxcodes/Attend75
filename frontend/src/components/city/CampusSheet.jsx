import { motion as Motion } from 'framer-motion'
import { RotateCcw, X } from 'lucide-react'
import { BottomSheet } from './CitySheets'
import { CAMPUS } from './campus3d'
import { CATEGORY_META } from './cityTheme'

/** The IBS campus on the map: home base for every spot, not a spot you can capture. */
export default function CampusSheet({ myCollegeId, board, places, onOpenPlace, onReplay, onClose }) {
  const home = myCollegeId === 'icfai'
  const nearest = [...places].sort((a, b) => a.distanceFromCampusKm - b.distanceFromCampusKm).slice(0, 3)
  const stats = [
    ['🎓', board?.totalExplorers || 0, 'IBS explorers'],
    ['👑', board?.ruled || 0, 'Spots IBS rules'],
    ['🗺️', places.length, 'Spots'],
  ]

  return (
    // Kept short so the 3D campus stays in view above it (the map pads 40% of the screen for it).
    <BottomSheet label="IBS Hyderabad campus" onClose={onClose} backdrop={false} maxHeight="44dvh">
      <div className="px-4 pb-[calc(14px+var(--cc-safe-bottom))] pt-0.5">
        <div className="flex items-center gap-2.5">
          <Motion.span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border-2 border-[#16131F] text-[22px]"
            style={{ background: 'radial-gradient(circle at 35% 30%, #FFE8A3, #FF8A5B)', boxShadow: '3px 3px 0 #16131F, 0 0 20px rgba(255,138,91,.5)' }}
            initial={{ scale: 0.3, rotate: -30 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 14, delay: 0.1 }}
            aria-hidden="true"
          >
            🎓
          </Motion.span>
          <div className="min-w-0 flex-1">
            <p className="text-[9.5px] font-black uppercase tracking-[0.22em] text-[#FF916C]">{home ? 'Your home campus' : 'IBS home base'}</p>
            <h2 className="cc-heading truncate text-[20px] leading-tight text-white">{CAMPUS.name}</h2>
            <p className="truncate text-[11.5px] text-[#B9B2DC]">{CAMPUS.area}</p>
          </div>
          <button
            type="button"
            onClick={onReplay}
            className="cc-glass cc-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white"
            aria-label="Replay the 3D campus"
            title="Replay the 3D campus"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="cc-press flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white"
            aria-label="Close campus"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {stats.map(([icon, value, label], index) => (
            <Motion.div
              key={label}
              className="min-w-0 rounded-2xl bg-white/[0.06] px-2 py-1.5 text-center ring-1 ring-white/10"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 + index * 0.06, type: 'spring', stiffness: 420, damping: 28 }}
            >
              <p className="flex items-center justify-center gap-1">
                <span className="text-[13px]" aria-hidden="true">{icon}</span>
                <span className="cc-heading text-[16px] leading-tight text-white">{value}</span>
              </p>
              <p className="truncate text-[9px] font-bold uppercase tracking-wide text-[#A9A2CF]">{label}</p>
            </Motion.div>
          ))}
        </div>

        <p className="mt-2.5 text-[12px] leading-snug text-[#FFD9C9]">
          🏠 Home base for the whole map: spots further from here are rarer and give more XP. The campus itself can&apos;t be captured.
        </p>

        <p className="mb-1.5 mt-3 text-[10px] font-black uppercase tracking-[0.2em] text-[#A9A2CF]">Closest spots</p>
        <ul className="cc-scroll -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {nearest.map((place, index) => (
            <Motion.li
              key={place.id}
              className="w-[150px] shrink-0"
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.28 + index * 0.07, type: 'spring', stiffness: 380, damping: 26 }}
            >
              <button
                type="button"
                onClick={() => onOpenPlace(place.id)}
                className="cc-press flex w-full flex-col rounded-2xl bg-white/[0.06] p-2.5 text-left ring-1 ring-white/10"
                aria-label={`${place.name}, ${place.distanceFromCampusKm} km from campus`}
              >
                <span className="flex items-center justify-between">
                  <span className="text-[22px] leading-none" aria-hidden="true">{place.emoji}</span>
                  <span className="cc-mono text-[11px] font-bold text-[#FFD84D]">{place.distanceFromCampusKm} km</span>
                </span>
                <span className="mt-1.5 block truncate text-[12.5px] font-bold text-white">{place.name}</span>
                <span className="block truncate text-[10.5px] text-[#B9B2DC]">{CATEGORY_META[place.category]?.label}</span>
              </button>
            </Motion.li>
          ))}
        </ul>

        <p className="mt-2 text-center text-[10px] leading-snug text-[#8F88B8]">
          3D buildings are illustrated inside the real campus outline from OpenStreetMap.
        </p>
      </div>
    </BottomSheet>
  )
}
