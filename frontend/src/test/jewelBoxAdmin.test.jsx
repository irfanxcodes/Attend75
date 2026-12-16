import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  getAdminJewelBox: vi.fn(),
  saveJewelBoxContact: vi.fn(),
  createJewelBoxPiece: vi.fn(),
  updateJewelBoxPiece: vi.fn(),
  setJewelBoxStock: vi.fn(),
  deleteJewelBoxPiece: vi.fn(),
  uploadJewelBoxPhoto: vi.fn(),
  photoUrl: (p) => p,
}))
vi.mock('../services/jewelBoxApi', () => api)

const { default: JewelBoxPage } = await import('../components/admin/JewelBoxPage')

const piece = (over = {}) => ({ id: 1, name: 'Tulip Bracelet', collection: 'daily', type: 'Bracelets', images: ['/uploads/jewel_box/a.jpg'], price: { min: 260, max: 260 }, stock: 'in_stock', addedOn: '2020-01-01', description: '', details: [], ...over })

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset?.())
  api.getAdminJewelBox.mockResolvedValue({ contact: { whatsapp: '+919876543210', phone: '' }, items: [piece(), piece({ id: 2, name: 'Waist Chain', collection: 'ethnic', type: 'Other' })] })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => vi.restoreAllMocks())

describe('Jewel Box admin page', () => {
  it('loads the contact number and the pieces of each collection', async () => {
    render(<JewelBoxPage />)
    expect(await screen.findByDisplayValue('+919876543210')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Daily Essentials \(1\)/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Tulip Bracelet')).toBeInTheDocument()
    expect(screen.queryByText('Waist Chain')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Ethnic Jewellery \(1\)/ }))
    expect(screen.getByText('Waist Chain')).toBeInTheDocument()
  })

  it('adds a piece with the details from the form', async () => {
    api.createJewelBoxPiece.mockImplementation(async (body) => ({ piece: { ...body, id: 9, addedOn: '2020-01-01' } }))
    render(<JewelBoxPage />)
    fireEvent.click(await screen.findByRole('button', { name: /Add a piece/ }))
    const dialog = screen.getByRole('dialog', { name: 'Add a piece' })
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Oxidised Jhumkas' } })
    fireEvent.click(within(dialog).getByRole('radio', { name: /Ethnic Jewellery/ }))
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Few left' }))
    fireEvent.change(within(dialog).getByLabelText('Lowest price'), { target: { value: '199' } })
    fireEvent.change(within(dialog).getByLabelText('Highest price'), { target: { value: '349' } })
    fireEvent.change(within(dialog).getByLabelText(/Details/), { target: { value: 'Light\n\nTwo sizes' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save piece' }))

    await waitFor(() => expect(api.createJewelBoxPiece).toHaveBeenCalledTimes(1))
    expect(api.createJewelBoxPiece.mock.calls[0][0]).toEqual({
      name: 'Oxidised Jhumkas', collection: 'ethnic', type: 'Earrings', images: [], price: { min: 199, max: 349 },
      stock: 'few_left', description: '', details: ['Light', 'Two sizes'],
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: /Ethnic Jewellery \(2\)/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Oxidised Jhumkas')).toBeInTheDocument()
  })

  it('needs a name before saving', async () => {
    render(<JewelBoxPage />)
    fireEvent.click(await screen.findByRole('button', { name: /Add a piece/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Save piece' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Give the piece a name.')
    expect(api.createJewelBoxPiece).not.toHaveBeenCalled()
  })

  it('changes stock from the card and rolls back if saving fails', async () => {
    api.setJewelBoxStock.mockResolvedValueOnce({ piece: piece({ stock: 'sold_out' }) })
    render(<JewelBoxPage />)
    const select = await screen.findByRole('combobox', { name: 'Stock for Tulip Bracelet' })
    fireEvent.change(select, { target: { value: 'sold_out' } })
    await waitFor(() => expect(api.setJewelBoxStock).toHaveBeenCalledWith(1, 'sold_out'))
    expect(await screen.findByText('ALL GONE')).toBeInTheDocument()

    vi.spyOn(window, 'alert').mockImplementation(() => {})
    api.setJewelBoxStock.mockRejectedValueOnce(new Error('Server down'))
    fireEvent.change(select, { target: { value: 'few_left' } })
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith('Server down'))
    expect(select).toHaveValue('sold_out')
  })

  it('edits and deletes an existing piece', async () => {
    api.updateJewelBoxPiece.mockImplementation(async (id, body) => ({ piece: { ...piece(), ...body, id } }))
    api.deleteJewelBoxPiece.mockResolvedValue({})
    render(<JewelBoxPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Tulip Bracelet' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit piece' })
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Tulip Charm Bracelet' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save piece' }))
    await waitFor(() => expect(api.updateJewelBoxPiece).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'Tulip Charm Bracelet', images: ['/uploads/jewel_box/a.jpg'] })))
    expect(await screen.findByText('Tulip Charm Bracelet')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Edit Tulip Charm Bracelet' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete piece' }))
    await waitFor(() => expect(api.deleteJewelBoxPiece).toHaveBeenCalledWith(1))
    await waitFor(() => expect(screen.queryByText('Tulip Charm Bracelet')).toBeNull())
  })

  it('saves the WhatsApp number shortly after typing stops', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    api.saveJewelBoxContact.mockResolvedValue({ contact: { whatsapp: '+919999999999', phone: '' } })
    render(<JewelBoxPage />)
    const input = await screen.findByLabelText('WhatsApp number')
    fireEvent.change(input, { target: { value: '+91 99999 99999' } })
    expect(api.saveJewelBoxContact).not.toHaveBeenCalled()
    await act(async () => { vi.advanceTimersByTime(900) })
    expect(api.saveJewelBoxContact).toHaveBeenCalledWith({ whatsapp: '+91 99999 99999', phone: '' })
    vi.useRealTimers()
  })
})
