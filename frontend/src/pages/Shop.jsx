import '@fontsource/caveat/700.css'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BellRing, Check, ChevronLeft, Gem, MessageCircle, Phone } from 'lucide-react'
import StickerSheet from '../components/common/StickerSheet'
import { INK } from '../components/common/stickerTokens'
import { COLLECTIONS, SHOP } from '../constants/shopItems'
import useJewelBox from '../hooks/useJewelBox'
import { photoUrl } from '../services/jewelBoxApi'
import { GENERAL_MESSAGE, contactLinks, formatPriceRange, isSoldOut, markShopSeen, pieceBadge, similarItems, whatsappLink } from '../utils/shop'

const PAPER = '#FFF8EC'
const HAND = "font-['Caveat',cursive]"
// Washi tape colours, used in turn on the polaroids
const TAPES = ['rgba(247,168,200,0.85)', 'rgba(78,240,160,0.7)', 'rgba(255,224,138,0.9)']
const TILTS = ['-2deg', '1.8deg', '-1.2deg', '2.2deg']

/** Photo with a soft placeholder when the file is missing. */
function ProductImage({ src, alt, className = '' }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    return (
      <div role="img" aria-label={alt} className={`flex items-center justify-center bg-[#F6E7D8] ${className}`}>
        <Gem className="h-1/4 w-1/4 text-[#16131F]/40" strokeWidth={1.5} aria-hidden="true" />
      </div>
    )
  }
  return <img src={photoUrl(src)} alt={alt} loading="lazy" onError={() => setFailed(true)} className={`object-cover ${className}`} />
}

function Polaroid({ item, index, onOpen }) {
  const soldOut = isSoldOut(item)
  const badge = pieceBadge(item)
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(item)}
        aria-label={`${item.name}, ${formatPriceRange(item.price)}${soldOut ? ', all gone' : badge ? `, ${badge.toLowerCase()}` : ''}`}
        style={{ '--tilt': TILTS[index % TILTS.length], borderColor: INK, boxShadow: `3px 3px 0 ${INK}` }}
        className="relative block w-full rounded-md border-2 bg-white p-[7px] pb-2.5 text-left transition-transform duration-200 [transform:rotate(var(--tilt))] hover:[transform:rotate(0deg)_scale(1.04)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F37BA6] focus-visible:ring-offset-2 active:animate-wiggle motion-reduce:[transform:none] motion-reduce:animate-none"
      >
        <span
          aria-hidden="true"
          className="absolute -top-[11px] left-1/2 z-[2] h-[18px] w-14 -translate-x-1/2"
          style={{ background: TAPES[index % TAPES.length], rotate: index % 2 ? '5deg' : '-4deg' }}
        />
        <span className="relative block overflow-hidden rounded-[3px] border-[1.5px]" style={{ borderColor: INK }}>
          <ProductImage src={item.images?.[0]} alt="" className={`aspect-square w-full ${soldOut ? 'grayscale-[80%]' : ''}`} />
          {soldOut ? (
            <span className="absolute right-1.5 top-2 rotate-12 rounded border-2 border-[#D7263D] bg-white/90 px-1.5 text-[10px] font-black tracking-wide text-[#D7263D]">
              ALL GONE
            </span>
          ) : badge ? (
            <span
              className="absolute bottom-1.5 right-1.5 -rotate-3 rounded-md border-2 bg-[#F7A8C8] px-1.5 text-[10px] font-extrabold"
              style={{ borderColor: INK }}
            >
              {badge}
            </span>
          ) : null}
        </span>
        <span className={`${HAND} mt-1.5 block text-[20px] font-bold leading-none`}>{item.name}</span>
        <span className="mt-1 inline-block bg-[linear-gradient(transparent_45%,#FFE08A_45%)] px-0.5 text-[12px] font-black">
          {soldOut ? 'ask for restock' : formatPriceRange(item.price)}
        </span>
      </button>
    </li>
  )
}

function ItemSheet({ item, contact, items, onClose, onSelect }) {
  const [imageIndex, setImageIndex] = useState(0)
  const [shownItem, setShownItem] = useState(item)
  // Each newly opened piece starts on its first photo
  if (item && item !== shownItem) {
    setShownItem(item)
    setImageIndex(0)
  }
  const images = item?.images?.length ? item.images : [null]
  const links = item ? contactLinks(item, contact) : []
  const whatsapp = links.find((link) => link.key === 'whatsapp')
  const call = links.find((link) => link.key === 'phone')
  const collection = COLLECTIONS.find((c) => c.id === item?.collection)
  const soldOut = isSoldOut(item)
  const badge = pieceBadge(item)
  const alsoLike = soldOut ? similarItems(item, items) : []

  const handleGalleryScroll = (event) => {
    const el = event.currentTarget
    if (el.clientWidth) setImageIndex(Math.round(el.scrollLeft / el.clientWidth))
  }

  return (
    <StickerSheet open={Boolean(item)} onClose={onClose} tone={PAPER} labelledBy="jewel-item-title" describedBy="jewel-item-price">
      {item ? (
        <>
          <div className="relative rounded-md border-2 bg-white p-2" style={{ borderColor: INK, boxShadow: `3px 3px 0 ${INK}` }}>
            <div
              className="flex snap-x snap-mandatory overflow-x-auto rounded-[3px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              onScroll={handleGalleryScroll}
            >
              {images.map((src, i) => (
                <ProductImage
                  key={src || i}
                  src={src}
                  alt={images.length > 1 ? `${item.name}, photo ${i + 1} of ${images.length}` : item.name}
                  className={`aspect-square w-full shrink-0 snap-center ${soldOut ? 'grayscale-[80%]' : ''}`}
                />
              ))}
            </div>
            {images.length > 1 ? (
              <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center gap-1.5" aria-hidden="true">
                {images.map((src, i) => (
                  <span key={src || i} className={`h-1.5 rounded-full transition-all ${i === imageIndex ? 'w-5 bg-white' : 'w-1.5 bg-white/60'}`} />
                ))}
              </div>
            ) : null}
            {soldOut ? (
              <span className="absolute right-4 top-5 rotate-12 rounded border-2 border-[#D7263D] bg-white/90 px-2 py-0.5 text-[12px] font-black tracking-wide text-[#D7263D]">
                ALL GONE FOR NOW
              </span>
            ) : null}
          </div>

          <div className="mt-4 flex flex-wrap gap-1.5 text-[11px] font-extrabold">
            {collection ? (
              <span className="rounded-full border-2 bg-[#FF9EBB] px-2.5 py-0.5" style={{ borderColor: INK }}>
                {collection.emoji} {collection.name}
              </span>
            ) : null}
            {item.type ? <span className="rounded-full border-2 bg-white px-2.5 py-0.5" style={{ borderColor: INK }}>{item.type}</span> : null}
            {badge ? <span className="rounded-full border-2 bg-[#FFE08A] px-2.5 py-0.5" style={{ borderColor: INK }}>{badge}</span> : null}
          </div>
          <h2 id="jewel-item-title" className={`${HAND} mt-1 text-[32px] font-bold leading-none`}>{item.name}</h2>

          <div
            id="jewel-item-price"
            className={`mt-3 rounded-2xl border-2 px-4 py-3 ${soldOut ? 'bg-white' : 'bg-[#FFE08A]'}`}
            style={{ borderColor: INK, boxShadow: `3px 3px 0 ${INK}` }}
          >
            <p className="text-[10px] font-black uppercase tracking-[0.12em] opacity-70">{soldOut ? 'Was' : 'Price range'}</p>
            <p className={`font-['Space_Grotesk'] text-2xl font-bold leading-tight ${soldOut ? 'opacity-60' : ''}`}>{formatPriceRange(item.price)}</p>
            <p className="mt-0.5 text-[12px] leading-snug opacity-75">
              {soldOut ? 'This piece is sold out right now.' : 'The exact price depends on delivery or shipping charges. Ask on WhatsApp.'}
            </p>
          </div>

          {item.description ? <p className="mt-3 text-[13px] leading-relaxed opacity-80">{item.description}</p> : null}
          {item.details?.length ? (
            <ul className="mt-2 space-y-1">
              {item.details.map((detail) => (
                <li key={detail} className="flex items-start gap-2 text-[13px]">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={3} aria-hidden="true" />
                  <span>{detail}</span>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="mt-5 space-y-2.5">
            {whatsapp ? (
              <a
                href={whatsapp.href}
                target="_blank"
                rel="noopener noreferrer"
                className="a75-sticker flex w-full items-center justify-center gap-2 rounded-xl bg-[#4EF0A0] py-3 text-sm font-black"
              >
                {soldOut ? <BellRing className="h-4 w-4" aria-hidden="true" /> : <MessageCircle className="h-4 w-4" aria-hidden="true" />}
                {soldOut ? "Tell me when it's back" : 'Ask the price on WhatsApp'}
              </a>
            ) : (
              <p className="rounded-xl border-2 border-dashed px-3 py-3 text-center text-[12px] font-semibold opacity-70" style={{ borderColor: INK }}>
                WhatsApp contact isn&apos;t set up yet.
              </p>
            )}
            {whatsapp && soldOut ? (
              <p className="text-center text-[11.5px] leading-snug opacity-70">
                This opens WhatsApp with a short message. The seller replies there when it&apos;s back in stock.
              </p>
            ) : null}
            {call ? (
              <a href={call.href} className="a75-sticker flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2.5 text-sm font-bold">
                <Phone className="h-4 w-4" aria-hidden="true" />
                Call
              </a>
            ) : null}
          </div>

          {alsoLike.length ? (
            <div className="mt-5">
              <p className={`${HAND} text-[22px] font-bold leading-none`}>you might also like</p>
              <ul className="mt-2 grid grid-cols-3 gap-2.5">
                {alsoLike.map((other) => (
                  <li key={other.id}>
                    <button type="button" onClick={() => onSelect(other)} className="block w-full text-left">
                      <span className="block overflow-hidden rounded-md border-2" style={{ borderColor: INK }}>
                        <ProductImage src={other.images?.[0]} alt="" className="aspect-square w-full" />
                      </span>
                      <span className="mt-1 block text-[11px] font-bold leading-tight">{other.name}</span>
                      <span className="text-[11px] font-black">{formatPriceRange(other.price)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : null}
    </StickerSheet>
  )
}

function Shop() {
  const navigate = useNavigate()
  const [collectionId, setCollectionId] = useState(COLLECTIONS[0].id)
  const [openItem, setOpenItem] = useState(null)
  const { contact, items } = useJewelBox()
  const generalWhatsapp = whatsappLink(GENERAL_MESSAGE, contact)

  // Opening the shop clears the "new" dot on the desktop gem button
  useEffect(() => { markShopSeen() }, [])

  const collection = COLLECTIONS.find((c) => c.id === collectionId) || COLLECTIONS[0]
  // In-stock pieces first, sold-out ones at the end
  const visibleItems = useMemo(
    () => items
      .filter((item) => item.collection === collectionId)
      .sort((a, b) => Number(isSoldOut(a)) - Number(isSoldOut(b))),
    [collectionId, items],
  )

  return (
    <section className="relative pb-24 text-[#16131F] md:pb-10">
      {/* Dotted paper behind the whole page */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{ zIndex: -1, backgroundColor: PAPER, backgroundImage: 'radial-gradient(#E6D3BA 1.1px, transparent 1.2px)', backgroundSize: '16px 16px' }}
      />

      <div className="mx-auto max-w-5xl">
        <header className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Go back"
            className="a75-sticker flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <h1 className={`${HAND} text-[40px] font-bold leading-none`}>
            {SHOP.name} <span aria-hidden="true" className="text-[#F37BA6]">✿</span>
          </h1>
        </header>

        <p
          className="mt-4 -rotate-[0.6deg] rounded-2xl border-2 bg-[#FFE08A] px-3.5 py-2.5 text-[12.5px] font-bold"
          style={{ borderColor: INK, boxShadow: `3px 3px 0 ${INK}` }}
        >
          ✦ The final price depends on delivery charges. Tap a piece to ask on WhatsApp.
        </p>

        <div role="group" aria-label="Collections" className="mt-5 grid grid-cols-2 gap-3 sm:max-w-md">
          {COLLECTIONS.map((c) => {
            const active = c.id === collectionId
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={active}
                onClick={() => setCollectionId(c.id)}
                className={`rounded-2xl border-2 px-2 py-2.5 text-[13px] font-black transition-[transform,box-shadow,background-color] duration-150 ${active ? 'translate-x-0.5 translate-y-0.5 bg-[#FF9EBB]' : 'bg-white'}`}
                style={{ borderColor: INK, boxShadow: active ? `1px 1px 0 ${INK}` : `3px 3px 0 ${INK}` }}
              >
                <span aria-hidden="true">{c.emoji}</span> {c.name}
              </button>
            )
          })}
        </div>

        <h2 className={`${HAND} mt-5 text-[28px] font-bold leading-none underline decoration-[#F37BA6] decoration-wavy decoration-2 underline-offset-[6px]`}>
          {collection.blurb}
        </h2>

        {visibleItems.length ? (
          <ul key={collectionId} className="a75-rise mt-6 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 lg:gap-x-5">
            {visibleItems.map((item, i) => (
              <Polaroid key={item.id} item={item} index={i} onOpen={setOpenItem} />
            ))}
          </ul>
        ) : (
          <p className={`${HAND} mt-10 text-center text-[26px] font-bold`}>New pieces are on their way ✨</p>
        )}
      </div>

      {generalWhatsapp ? (
        // Centred by the wrapper, so the sticker's press offset doesn't fight the centring
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(96px+env(safe-area-inset-bottom))] z-10 flex justify-center md:bottom-8">
          <a
            href={generalWhatsapp}
            target="_blank"
            rel="noopener noreferrer"
            className="a75-sticker pointer-events-auto flex items-center gap-2 whitespace-nowrap rounded-2xl bg-[#4EF0A0] px-5 py-3 text-[13px] font-black text-[#16131F]"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            Ask on WhatsApp
          </a>
        </div>
      ) : null}

      <ItemSheet item={openItem} contact={contact} items={items} onClose={() => setOpenItem(null)} onSelect={setOpenItem} />
    </section>
  )
}

export default Shop
