import '@fontsource/playfair-display/700.css'
import { useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import useInView from '../../hooks/useInView'
import { SHOP } from '../../constants/shopItems'
import useJewelBox from '../../hooks/useJewelBox'
import { photoUrl } from '../../services/jewelBoxApi'
import { featuredPhotos, lowestPrice } from '../../utils/shop'

// Fanned photo positions: left offset, top offset and tilt
const FAN = [
  { left: 0, top: 6, r: '-11deg', delay: '0s' },
  { left: 34, top: 0, r: '0deg', delay: '0.4s' },
  { left: 68, top: 6, r: '11deg', delay: '0.8s' },
]
const SPARKS = [
  { left: '47%', top: 14, delay: '0s' },
  { left: '55%', bottom: 16, delay: '0.8s' },
  { right: 10, bottom: 8, delay: '1.4s' },
]

/**
 * Dashboard card for The Jewel Box: three real photos fanned out and floating,
 * with twinkling sparkles. Same height as the Arcade card. Motion pauses off
 * screen and stays still when the phone asks for reduced motion.
 */
function ShopBanner() {
  const navigate = useNavigate()
  const ref = useRef(null)
  const inView = useInView(ref)
  const { items } = useJewelBox()
  const photos = featuredPhotos(items)
  const from = lowestPrice(items)
  if (!items.length) return null
  const playState = inView ? 'running' : 'paused'

  return (
    <button
      ref={ref}
      type="button"
      onClick={() => navigate('/app/shop')}
      aria-label={`Open ${SHOP.name}`}
      className="a75-btn group relative block h-[104px] w-full overflow-hidden rounded-2xl border border-white/[0.16] bg-[linear-gradient(120deg,#3B2457_0%,#7A3E6E_55%,#C76B7E_100%)] text-left shadow-[0_10px_26px_rgba(20,16,44,0.3)]"
    >
      <span className="absolute left-3.5 top-3 max-w-[52%]">
        <span className="block font-['Playfair_Display',Georgia,serif] text-[21px] font-bold leading-none text-white">{SHOP.name}</span>
        <span className="mt-1.5 block text-[10.5px] font-medium leading-snug text-[#FBE6F0]">
          Daily essentials &amp; ethnic jewellery{from != null ? ` from ₹${from.toLocaleString('en-IN')}` : ''}
        </span>
      </span>
      <span className="absolute bottom-3 left-3.5 rounded-full border-2 border-[#16131F] bg-[#FFE08A] px-3 py-1 text-[11px] font-black text-[#16131F] shadow-[2px_2px_0_#16131F] transition-[transform,box-shadow] duration-100 group-active:translate-x-[1px] group-active:translate-y-[1px] group-active:shadow-[1px_1px_0_#16131F]">
        Shop now →
      </span>

      {SPARKS.map(({ delay, ...position }) => (
        <span
          key={delay}
          aria-hidden="true"
          className="absolute text-[12px] text-[#FFE08A] motion-safe:animate-twinkle"
          style={{ ...position, animationDelay: delay, animationPlayState: playState }}
        >
          ✦
        </span>
      ))}

      <span aria-hidden="true" className="absolute right-3 top-3 h-[84px] w-[124px]">
        {photos.map((src, i) => (
          <span
            key={src}
            className="absolute h-[74px] w-[56px] overflow-hidden rounded-xl border-2 border-white bg-[#F6E7D8] shadow-[0_8px_16px_rgba(0,0,0,0.3)] [transform:rotate(var(--r))] motion-safe:animate-fan-float"
            style={{ left: FAN[i].left, top: FAN[i].top, zIndex: i === 1 ? 2 : 1, '--r': FAN[i].r, animationDelay: FAN[i].delay, animationPlayState: playState }}
          >
            <img src={photoUrl(src)} alt="" loading="lazy" className="h-full w-full object-cover" />
          </span>
        ))}
      </span>
    </button>
  )
}

export default ShopBanner
