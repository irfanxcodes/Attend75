/**
 * The Jewel Box (/app/shop).
 *
 * The pieces and the contact numbers live in `jewelBox.json`. Edit them with
 * the Jewel Box editor instead of by hand:
 *
 *   cd frontend && npm run jewel-box
 *
 * It opens a page where you drag in photos and fill in a short form per
 * piece. Photos are cropped to squares and saved in `public/shop/`.
 *
 * Fields per piece:
 *   collection: 'daily' | 'ethnic'
 *   price:      { min, max } in rupees; buyers ask for the exact price on WhatsApp
 *   stock:      'in_stock' | 'few_left' | 'sold_out' ("Few left" / "All gone" badges)
 *   addedOn:    'YYYY-MM-DD', set when the piece is added; "Just in" shows for 14 days
 *   sample:     true for the preview pieces that ship with the editor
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
