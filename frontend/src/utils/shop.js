import { SHOP } from '../constants/shopItems'

const SEEN_KEY = 'attend75.shop.seen'
/** How long a newly listed piece shows "Just in". */
export const JUST_IN_DAYS = 14
const DAY_MS = 24 * 60 * 60 * 1000

export const isSoldOut = (item) => item?.stock === 'sold_out'

/**
 * The badge a piece has earned, from its real fields only:
 * "Few left" when the stock is set to few_left, otherwise "Just in" for
 * JUST_IN_DAYS after addedOn. Sold-out pieces get the "All gone" stamp instead.
 */
export function pieceBadge(item, now = new Date()) {
  if (!item || isSoldOut(item)) return null
  if (item.stock === 'few_left') return 'Few left'
  const added = /^\d{4}-\d{2}-\d{2}$/.test(String(item.addedOn || '')) ? new Date(`${item.addedOn}T00:00:00`) : null
  if (added && !Number.isNaN(added.getTime())) {
    const age = now.getTime() - added.getTime()
    if (age >= 0 && age < JUST_IN_DAYS * DAY_MS) return 'Just in'
  }
  return null
}

const rupees = (value) => `₹${Number(value).toLocaleString('en-IN')}`

/** "₹199 – ₹349", or a single price when min and max match. */
export function formatPriceRange({ min, max } = {}) {
  if (min == null && max == null) return 'Ask for price'
  if (min == null || max == null || min === max) return rupees(min ?? max)
  return `${rupees(min)} – ${rupees(max)}`
}

/** The short WhatsApp message sent for a piece. */
export function inquiryMessage(item) {
  if (isSoldOut(item)) return `Hi! Please tell me when the ${item.name} is back in stock.`
  return `Hi! I love the ${item.name}. What's the exact price?`
}

export const GENERAL_MESSAGE = `Hi! I'd like to know more about ${SHOP.name}.`

function whatsappDigits(contact) {
  return String(contact?.whatsapp || '').replace(/\D/g, '')
}

/** WhatsApp link with the message filled in, or null when no number is set. */
export function whatsappLink(message, contact = SHOP.contact) {
  const digits = whatsappDigits(contact)
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : null
}

/** Contact links for one piece: WhatsApp first, then Call. Only the ones set up. */
export function contactLinks(item, contact = SHOP.contact) {
  const links = []
  const whatsapp = whatsappLink(inquiryMessage(item), contact)
  if (whatsapp) links.push({ key: 'whatsapp', label: 'WhatsApp', href: whatsapp })
  const phone = String(contact?.phone || '').replace(/[^\d+]/g, '')
  if (phone) links.push({ key: 'phone', label: 'Call', href: `tel:${phone}` })
  return links
}

/** Lowest starting price among pieces in stock, or null. */
export function lowestPrice(items) {
  const prices = items
    .filter((item) => !isSoldOut(item))
    .map((item) => item.price?.min ?? item.price?.max)
    .filter((value) => Number.isFinite(value))
  return prices.length ? Math.min(...prices) : null
}

/** Up to `count` other in-stock pieces from the same collection. */
export function similarItems(item, items, count = 3) {
  return items
    .filter((other) => other.id !== item.id && !isSoldOut(other) && other.collection === item.collection)
    .slice(0, count)
}

/** Cover photos for the dashboard banner, taking turns between collections. */
export function featuredPhotos(items, count = 3) {
  const byCollection = new Map()
  for (const item of items) {
    if (isSoldOut(item) || !item.images?.[0]) continue
    if (!byCollection.has(item.collection)) byCollection.set(item.collection, [])
    byCollection.get(item.collection).push(item.images[0])
  }
  const queues = [...byCollection.values()]
  const photos = []
  for (let i = 0; photos.length < count && queues.some((q) => i < q.length); i += 1) {
    for (const queue of queues) {
      if (i < queue.length && photos.length < count) photos.push(queue[i])
    }
  }
  return photos
}

/** Whether this browser has opened the shop before (hides the "new" dot). */
export function hasSeenShop() {
  try {
    return window.localStorage.getItem(SEEN_KEY) === '1'
  } catch {
    return true
  }
}

export function markShopSeen() {
  try {
    window.localStorage.setItem(SEEN_KEY, '1')
  } catch {
    // Storage unavailable: the dot just stays.
  }
}
