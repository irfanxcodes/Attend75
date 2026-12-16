import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../constants/shopItems', () => ({
  SHOP: { name: 'The Jewel Box', contact: { whatsapp: '+91 98765 43210', phone: '' } },
  COLLECTIONS: [
    { id: 'daily', name: 'Daily Essentials', emoji: '☀️', blurb: 'light pieces for every day' },
    { id: 'ethnic', name: 'Ethnic Jewellery', emoji: '🪔', blurb: 'jhumkas and bangles' },
  ],
  SHOP_ITEMS: [
    { id: 'pearl', name: 'Pearl Strand', collection: 'daily', images: ['/shop/pearl.jpg'], price: { min: 399, max: 699 }, stock: 'sold_out' },
    { id: 'hoops', name: 'Gold Hoops', collection: 'daily', images: ['/shop/hoops.jpg'], price: { min: 199, max: 1499 }, stock: 'few_left' },
    { id: 'ring', name: 'Stone Ring', collection: 'daily', images: ['/shop/ring.jpg'], price: { min: 99, max: 99 } },
    { id: 'jhumka', name: 'Temple Jhumkas', collection: 'ethnic', images: ['/shop/jhumka.jpg'], price: { min: 299, max: 499 } },
  ],
}))

const fetchJewelBox = vi.fn(() => Promise.reject(new Error('offline')))
vi.mock('../services/jewelBoxApi', () => ({
  fetchJewelBox: () => fetchJewelBox(),
  photoUrl: (p) => (String(p).startsWith('/uploads/') ? `https://api.test${p}` : p),
}))

const { default: Shop } = await import('../pages/Shop')
const { refreshJewelBox } = await import('../hooks/useJewelBox')
const { default: ShopBanner } = await import('../components/shop/ShopBanner')
const shop = await import('../utils/shop')

const renderShop = () => render(<MemoryRouter><Shop /></MemoryRouter>)
const cardNames = () => within(screen.getByRole('list')).getAllByRole('button').map((c) => c.getAttribute('aria-label'))
const messageOf = (link) => new URL(link.getAttribute('href')).searchParams.get('text')

beforeEach(() => localStorage.clear())

describe('shop helpers', () => {
  it('formats a rupee range, a single price, or a fallback', () => {
    expect(shop.formatPriceRange({ min: 199, max: 1499 })).toBe('₹199 – ₹1,499')
    expect(shop.formatPriceRange({ min: 99, max: 99 })).toBe('₹99')
    expect(shop.formatPriceRange()).toBe('Ask for price')
  })

  it('writes short WhatsApp messages', () => {
    expect(shop.inquiryMessage({ name: 'Gold Hoops' })).toBe("Hi! I love the Gold Hoops. What's the exact price?")
    expect(shop.inquiryMessage({ name: 'Pearl Strand', stock: 'sold_out' })).toBe('Hi! Please tell me when the Pearl Strand is back in stock.')
  })

  it('builds WhatsApp and Call links only for channels that are set', () => {
    const item = { name: 'Gold Hoops' }
    expect(shop.contactLinks(item, { whatsapp: '', phone: '' })).toEqual([])
    const links = shop.contactLinks(item, { whatsapp: '+91 98765 43210', phone: '+91 98765 43210' })
    expect(links.map((l) => l.key)).toEqual(['whatsapp', 'phone'])
    expect(links[0].href.startsWith('https://wa.me/919876543210?text=')).toBe(true)
    expect(links[1].href).toBe('tel:+919876543210')
  })

  it('only shows badges backed by real fields', () => {
    const now = new Date('2026-12-16T12:00:00')
    expect(shop.pieceBadge({ addedOn: '2026-12-10' }, now)).toBe('Just in')
    expect(shop.pieceBadge({ addedOn: '2026-11-20' }, now)).toBeNull()
    expect(shop.pieceBadge({ addedOn: '2026-12-10', stock: 'few_left' }, now)).toBe('Few left')
    expect(shop.pieceBadge({ addedOn: '2026-12-10', stock: 'sold_out' }, now)).toBeNull()
    expect(shop.pieceBadge({ addedOn: 'soon' }, now)).toBeNull()
    expect(shop.pieceBadge({}, now)).toBeNull()
  })

  it('picks banner photos from both collections in turn', () => {
    const items = [
      { collection: 'daily', images: ['d1'] }, { collection: 'daily', images: ['d2'] },
      { collection: 'ethnic', images: ['e1'] }, { collection: 'daily', images: ['d3'], stock: 'sold_out' },
    ]
    expect(shop.featuredPhotos(items)).toEqual(['d1', 'e1', 'd2'])
  })
})

describe('The Jewel Box page', () => {
  it('shows Daily Essentials first, with sold-out pieces last', () => {
    renderShop()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('The Jewel Box')
    expect(screen.getByRole('button', { name: /Daily Essentials/ })).toHaveAttribute('aria-pressed', 'true')
    expect(cardNames()).toEqual(['Gold Hoops, ₹199 – ₹1,499, few left', 'Stone Ring, ₹99', 'Pearl Strand, ₹399 – ₹699, all gone'])
  })

  it('switches to Ethnic Jewellery', () => {
    renderShop()
    fireEvent.click(screen.getByRole('button', { name: /Ethnic Jewellery/ }))
    expect(cardNames()).toEqual(['Temple Jhumkas, ₹299 – ₹499'])
  })

  it('opens a piece with its range and a short WhatsApp message', () => {
    renderShop()
    fireEvent.click(screen.getByRole('button', { name: /Gold Hoops/ }))
    const dialog = screen.getByRole('dialog', { name: 'Gold Hoops' })
    expect(within(dialog).getByText('₹199 – ₹1,499')).toBeInTheDocument()
    const ask = within(dialog).getByRole('link', { name: /Ask the price on WhatsApp/ })
    expect(messageOf(ask)).toBe("Hi! I love the Gold Hoops. What's the exact price?")
    expect(within(dialog).queryByText(/Instagram/)).toBeNull()
  })

  it('offers a restock request and similar pieces for sold-out items', () => {
    renderShop()
    fireEvent.click(screen.getByRole('button', { name: /Pearl Strand/ }))
    const dialog = screen.getByRole('dialog', { name: 'Pearl Strand' })
    const back = within(dialog).getByRole('link', { name: /Tell me when it's back/ })
    expect(messageOf(back)).toBe('Hi! Please tell me when the Pearl Strand is back in stock.')
    expect(within(dialog).getByText(/seller replies there when it's back/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: /Stone Ring/ }))
    expect(screen.getByRole('dialog', { name: 'Stone Ring' })).toBeInTheDocument()
  })

  it('remembers that the shop was opened', () => {
    expect(shop.hasSeenShop()).toBe(false)
    renderShop()
    expect(shop.hasSeenShop()).toBe(true)
  })
})

describe('ShopBanner', () => {
  it('shows three photos and the lowest in-stock price, and opens the shop', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/app/dashboard']}>
        <Routes>
          <Route path="/app/dashboard" element={<ShopBanner />} />
          <Route path="/app/shop" element={<p>Shop page</p>} />
        </Routes>
      </MemoryRouter>,
    )
    const banner = screen.getByRole('button', { name: 'Open The Jewel Box' })
    expect(banner).toHaveTextContent('Daily essentials & ethnic jewellery from ₹99')
    expect(container.querySelectorAll('img')).toHaveLength(3)
    fireEvent.click(banner)
    expect(screen.getByText('Shop page')).toBeInTheDocument()
  })
})

describe('pieces from the admin page', () => {
  it('replaces the bundled pieces with the API copy, including uploaded photos', async () => {
    fetchJewelBox.mockResolvedValueOnce({
      contact: { whatsapp: '+91 90000 00000', phone: '' },
      items: [{ id: 7, name: 'Kundan Choker', collection: 'daily', type: 'Necklaces', images: ['/uploads/jewel_box/abc.jpg'], price: { min: 500, max: 800 }, stock: 'in_stock', addedOn: '2020-01-01' }],
    })
    await refreshJewelBox()
    const { container } = renderShop()
    expect(cardNames()).toEqual(['Kundan Choker, ₹500 – ₹800'])
    expect(container.querySelector('ul img').getAttribute('src')).toBe('https://api.test/uploads/jewel_box/abc.jpg')
    fireEvent.click(screen.getByRole('button', { name: /Kundan Choker/ }))
    const ask = within(screen.getByRole('dialog')).getByRole('link', { name: /Ask the price on WhatsApp/ })
    expect(ask.getAttribute('href').startsWith('https://wa.me/919000000000?')).toBe(true)
    expect(JSON.parse(localStorage.getItem('attend75.jewelBox.v1')).items[0].id).toBe(7)
  })
})
