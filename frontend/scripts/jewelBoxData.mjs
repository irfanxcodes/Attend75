// Checks and cleans what the Jewel Box editor saves, so jewelBox.json only
// ever holds data the shop page can show. Used by jewel-box-editor.mjs.

export const COLLECTION_IDS = ['daily', 'ethnic']
export const TYPES = ['Earrings', 'Necklaces', 'Rings', 'Bangles', 'Bracelets', 'Sets', 'Anklets', 'Hair', 'Other']
export const STOCK = ['in_stock', 'few_left', 'sold_out']
export const MAX_PHOTOS = 3
const PHOTO_PATH = /^\/shop\/[a-z0-9][a-z0-9-]*\.(jpg|jpeg|png|webp)$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export const slugify = (text) => String(text || '')
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 48)

const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

function rupees(value) {
  if (value === '' || value === null || value === undefined) return null
  const n = Math.round(Number(value))
  return Number.isFinite(n) && n >= 0 && n <= 1000000 ? n : null
}

/** Digits with an optional leading +, or '' when it isn't a 10 to 15 digit number. */
export function cleanNumber(value) {
  const digits = String(value || '').replace(/\D/g, '')
  if (digits.length < 10 || digits.length > 15) return ''
  return String(value).trim().startsWith('+') ? `+${digits}` : digits
}

export function today(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/**
 * Returns { data, errors }. `photoExists(path)` says whether a /shop/ photo is
 * on disk, so a piece never points at a missing file.
 */
export function cleanJewelBox(input, { photoExists = () => true, now = new Date() } = {}) {
  const errors = []
  const contact = {
    whatsapp: cleanNumber(input?.contact?.whatsapp),
    phone: cleanNumber(input?.contact?.phone),
  }
  if (input?.contact?.whatsapp && !contact.whatsapp) errors.push('The WhatsApp number needs 10 to 15 digits, with the country code.')
  if (input?.contact?.phone && !contact.phone) errors.push('The phone number needs 10 to 15 digits.')

  const usedIds = new Set()
  const items = []
  const list = Array.isArray(input?.items) ? input.items : []
  list.forEach((raw, index) => {
    const name = text(raw?.name, 80)
    if (!name) {
      errors.push(`Piece ${index + 1} needs a name.`)
      return
    }
    let id = slugify(raw?.id) || slugify(name) || `piece-${index + 1}`
    for (let n = 2; usedIds.has(id); n += 1) id = `${slugify(name) || 'piece'}-${n}`
    usedIds.add(id)

    let min = rupees(raw?.price?.min)
    let max = rupees(raw?.price?.max)
    if (min === null) min = max
    if (max === null) max = min
    if (min !== null && max < min) [min, max] = [max, min]

    const images = (Array.isArray(raw?.images) ? raw.images : [])
      .filter((p) => typeof p === 'string' && PHOTO_PATH.test(p) && photoExists(p))
      .slice(0, MAX_PHOTOS)

    const item = {
      id,
      name,
      collection: COLLECTION_IDS.includes(raw?.collection) ? raw.collection : 'daily',
      type: TYPES.includes(raw?.type) ? raw.type : 'Other',
      images,
      price: min === null ? {} : { min, max },
      stock: STOCK.includes(raw?.stock) ? raw.stock : 'in_stock',
      addedOn: DATE.test(String(raw?.addedOn || '')) ? raw.addedOn : today(now),
      description: text(raw?.description, 200),
      details: (Array.isArray(raw?.details) ? raw.details : [])
        .map((d) => text(d, 60))
        .filter(Boolean)
        .slice(0, 3),
    }
    if (raw?.sample === true) item.sample = true
    items.push(item)
  })
  return { data: { contact, items }, errors }
}
