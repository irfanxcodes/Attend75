/**
 * The Jewel Box (/app/shop).
 *
 * Pieces and contact numbers are edited on the admin page (/bunk → Jewel Box)
 * and served by the API at /jewel-box. `jewelBox.json` is only a fallback the
 * app shows before its first successful load; it is not edited any more.
 *
 * Fields per piece:
 *   collection: 'daily' | 'ethnic'
 *   price:      { min, max } in rupees; buyers ask for the exact price on WhatsApp
 *   stock:      'in_stock' | 'few_left' | 'sold_out' ("Few left" / "All gone" badges)
 *   addedOn:    'YYYY-MM-DD', set when the piece is added; "Just in" shows for 14 days
 */
import data from './jewelBox.json'

export const SHOP = {
  name: 'The Jewel Box',
  contact: data.contact,
}

export const COLLECTIONS = [
  { id: 'daily', name: 'Daily Essentials', emoji: '☀️', blurb: 'light pieces for every day' },
  { id: 'ethnic', name: 'Ethnic Jewellery', emoji: '🪔', blurb: 'jhumkas, bangles & kundan for every function' },
]

export const SHOP_ITEMS = data.items
