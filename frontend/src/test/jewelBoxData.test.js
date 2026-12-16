import { describe, expect, it } from 'vitest'
import { cleanJewelBox, cleanNumber, slugify } from '../../scripts/jewelBoxData.mjs'
import data from '../constants/jewelBox.json'

const now = new Date('2026-12-16T10:00:00')

describe('Jewel Box editor data', () => {
  it('keeps the shipped jewelBox.json valid', () => {
    const { data: cleaned, errors } = cleanJewelBox(data, { now })
    expect(errors).toEqual([])
    expect(cleaned).toEqual(data)
  })

  it('cleans numbers and names', () => {
    expect(cleanNumber('+91 98765 43210')).toBe('+919876543210')
    expect(cleanNumber('98765-43210')).toBe('9876543210')
    expect(cleanNumber('12345')).toBe('')
    expect(slugify('  Oxidised Jhumka Earrings! ')).toBe('oxidised-jhumka-earrings')
  })

  it('fixes or drops anything the shop page cannot show', () => {
    const { data: out, errors } = cleanJewelBox({
      contact: { whatsapp: '+91 98765 43210' },
      items: [
        { name: '  Gold   Hoops ', collection: 'party', type: 'Toe rings', images: ['/shop/a-1.jpg', '../secret.txt', '/shop/missing.jpg', '/shop/b.jpg', '/shop/c.jpg'], price: { min: 500, max: 200 }, stock: 'lots', details: ['a', 'b', 'c', 'd'] },
        { name: 'Gold Hoops', price: { max: 99 } },
      ],
    }, { now, photoExists: (p) => !p.includes('missing') })
    expect(errors).toEqual([])
    expect(out.items[0]).toEqual({
      id: 'gold-hoops', name: 'Gold Hoops', collection: 'daily', type: 'Other',
      images: ['/shop/a-1.jpg', '/shop/b.jpg', '/shop/c.jpg'], price: { min: 200, max: 500 },
      stock: 'in_stock', addedOn: '2026-12-16', description: '', details: ['a', 'b', 'c'],
    })
    expect(out.items[1].id).toBe('gold-hoops-2')
    expect(out.items[1].price).toEqual({ min: 99, max: 99 })
  })

  it('reports a missing name or a bad number instead of saving', () => {
    const { errors } = cleanJewelBox({ contact: { whatsapp: '123' }, items: [{ name: ' ' }] }, { now })
    expect(errors).toHaveLength(2)
  })
})
