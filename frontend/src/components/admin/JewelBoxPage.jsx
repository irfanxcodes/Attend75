import '@fontsource/caveat/700.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { COLLECTIONS } from '../../constants/shopItems'
import {
  createJewelBoxPiece,
  deleteJewelBoxPiece,
  getAdminJewelBox,
  photoUrl,
  saveJewelBoxContact,
  setJewelBoxStock,
  updateJewelBoxPiece,
  uploadJewelBoxPhoto,
} from '../../services/jewelBoxApi'
import { formatPriceRange, pieceBadge } from '../../utils/shop'

const INK = '#16131F'
const HAND = "font-['Caveat',cursive] font-bold"
const TYPES = ['Earrings', 'Necklaces', 'Rings', 'Bangles', 'Bracelets', 'Sets', 'Anklets', 'Hair', 'Other']
const STOCK = [
  { value: 'in_stock', label: 'In stock' },
  { value: 'few_left', label: 'Few left' },
  { value: 'sold_out', label: 'All gone' },
]
const MAX_PHOTOS = 3
const sticker = { borderColor: INK, boxShadow: `3px 3px 0 ${INK}` }
const btn = 'rounded-xl border-2 px-4 py-2 text-sm font-extrabold transition-[transform,box-shadow] duration-100 active:translate-x-0.5 active:translate-y-0.5 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F37BA6] focus-visible:ring-offset-2'
const field = 'w-full rounded-xl border-2 bg-white px-3.5 py-2.5 text-[15px] text-[#16131F] placeholder:text-[#16131F]/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F37BA6]'
const label = 'mb-1.5 mt-4 block text-[11.5px] font-black uppercase tracking-[0.08em] first:mt-0'
const optional = <span className="font-semibold normal-case tracking-normal opacity-60"> (optional)</span>

const emptyPiece = (collection) => ({ name: '', collection, type: 'Earrings', images: [], price: {}, stock: 'in_stock', description: '', details: [] })

/** Crop to a centred square, at most 1000px, as a JPEG blob (the server re-checks it). */
async function toSquareJpeg(file) {
  let bitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    // The browser can't read it (e.g. HEIC in Chrome); let the server try
    return file
  }
  const side = Math.min(bitmap.width, bitmap.height)
  const out = Math.min(1000, side)
  const canvas = document.createElement('canvas')
  canvas.width = out
  canvas.height = out
  canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, out, out)
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob || file), 'image/jpeg', 0.86))
}

function Photo({ src, className = '', children }) {
  return (
    <div
      className={`relative flex items-center justify-center rounded-[3px] border-[1.5px] bg-[#F6E7D8] bg-cover bg-center text-center text-[12px] font-bold text-[#A9927A] ${className}`}
      style={{ borderColor: INK, backgroundImage: src ? `url("${encodeURI(photoUrl(src))}")` : undefined }}
    >
      {src ? null : 'No photo yet'}
      {children}
    </div>
  )
}

function Polaroid({ item, tilt = 0, children }) {
  const soldOut = item.stock === 'sold_out'
  const badge = pieceBadge(item)
  return (
    <div className="relative rounded-md border-2 bg-white p-[7px] pb-2.5" style={{ ...sticker, transform: `rotate(${tilt}deg)` }}>
      <Photo src={item.images?.[0]} className={`aspect-square w-full ${soldOut ? 'grayscale-[70%]' : ''}`}>
        {soldOut ? (
          <span className="absolute left-2 top-2 rounded-md border-2 border-[#D7263D] bg-white px-1.5 text-[10px] font-black text-[#D7263D]">ALL GONE</span>
        ) : badge ? (
          <span className="absolute left-2 top-2 rounded-md border-2 bg-[#FF9EBB] px-1.5 text-[10px] font-black text-[#16131F]" style={{ borderColor: INK }}>{badge}</span>
        ) : null}
      </Photo>
      <p className={`${HAND} mt-1.5 break-words text-[21px] leading-none text-[#16131F]`}>{item.name || 'Name of the piece'}</p>
      <span className="mt-1 inline-block bg-[linear-gradient(transparent_45%,#FFE08A_45%)] px-0.5 text-[12.5px] font-black text-[#16131F]">
        {soldOut ? 'ask for restock' : formatPriceRange(item.price)}
      </span>
      {children}
    </div>
  )
}

function Pills({ options, value, onChange, labelledBy }) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="flex flex-wrap gap-2">
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={`rounded-full border-2 px-3.5 py-1.5 text-[13px] font-extrabold text-[#16131F] ${active ? 'bg-[#FF9EBB] shadow-[inset_0_0_0_1px_#16131F]' : 'bg-white'}`}
            style={{ borderColor: INK }}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

function PieceEditor({ initial, onClose, onSaved, onDeleted }) {
  const isNew = !initial.id
  const [draft, setDraft] = useState(() => ({ ...initial, images: [...(initial.images || [])], details: [...(initial.details || [])] }))
  const [minPrice, setMinPrice] = useState(initial.price?.min ?? '')
  const [maxPrice, setMaxPrice] = useState(initial.price?.max ?? '')
  const [detailsText, setDetailsText] = useState((initial.details || []).join('\n'))
  const [uploading, setUploading] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const fileRef = useRef(null)
  const nameRef = useRef(null)

  useEffect(() => {
    nameRef.current?.focus()
    const onKey = (event) => { if (event.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const set = (key, value) => setDraft((d) => ({ ...d, [key]: value }))
  const num = (v) => (v === '' || v === null ? null : Number(v))
  const price = (() => {
    const lo = num(minPrice)
    const hi = num(maxPrice)
    return lo === null && hi === null ? {} : { min: lo ?? hi, max: hi ?? lo }
  })()
  const details = detailsText.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 3)
  const preview = { ...draft, price, details }

  const addFiles = async (fileList) => {
    setError('')
    const files = [...fileList].filter((f) => f.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name))
    const room = MAX_PHOTOS - draft.images.length - uploading
    if (files.length > room) setError(`A piece can have up to ${MAX_PHOTOS} photos.`)
    for (const file of files.slice(0, Math.max(0, room))) {
      setUploading((n) => n + 1)
      try {
        const blob = await toSquareJpeg(file)
        const { path } = await uploadJewelBoxPhoto(blob, blob === file ? file.name : 'photo.jpg')
        setDraft((d) => ({ ...d, images: [...d.images, path].slice(0, MAX_PHOTOS) }))
      } catch (err) {
        setError(err.message)
      } finally {
        setUploading((n) => n - 1)
      }
    }
  }

  const movePhoto = (index, step) => {
    setDraft((d) => {
      const images = [...d.images]
      const j = index + step
      if (j < 0 || j >= images.length) return d
      ;[images[index], images[j]] = [images[j], images[index]]
      return { ...d, images }
    })
  }

  const save = async (event) => {
    event.preventDefault()
    if (uploading) { setError('Wait a moment, a photo is still uploading.'); return }
    if (!draft.name.trim()) { setError('Give the piece a name.'); nameRef.current?.focus(); return }
    if (!draft.images.length && !window.confirm('This piece has no photo yet. Save it anyway?')) return
    const body = { name: draft.name, collection: draft.collection, type: draft.type, images: draft.images, price, stock: draft.stock, description: draft.description, details }
    setBusy(true)
    setError('')
    try {
      const { piece } = isNew ? await createJewelBoxPiece(body) : await updateJewelBoxPiece(initial.id, body)
      onSaved(piece, isNew)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!window.confirm(`Delete "${initial.name}"? Its photos are deleted too.`)) return
    setBusy(true)
    try {
      await deleteJewelBoxPiece(initial.id)
      onDeleted(initial.id)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#16131F]/60 p-3 sm:items-center sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="jb-editor-title"
        onSubmit={save}
        noValidate
        className="max-h-none w-full max-w-4xl rounded-[22px] border-2 bg-[#FFF8EC] p-5 text-[#16131F] sm:max-h-[92dvh] sm:overflow-y-auto sm:p-6"
        style={{ borderColor: INK, boxShadow: `5px 5px 0 ${INK}` }}
      >
        <h3 id="jb-editor-title" className={`${HAND} text-[36px] leading-none`}>{isNew ? 'Add a piece' : 'Edit piece'}</h3>
        <div className="mt-4 grid gap-6 md:grid-cols-[1fr_240px]">
          <div>
            <span className={label}>Photos <span className="font-semibold normal-case tracking-normal opacity-60">(up to 3, the first one is the cover)</span></span>
            {draft.images.length + uploading < MAX_PHOTOS ? (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setOver(true) }}
                onDragLeave={() => setOver(false)}
                onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files) }}
                className={`block w-full rounded-2xl border-[2.5px] border-dashed px-4 py-4 text-center text-[15px] font-extrabold ${over ? 'bg-[#FFE08A]' : 'bg-white'}`}
                style={{ borderColor: INK }}
              >
                📷 Drag photos here or click to choose
                <span className="mt-0.5 block text-[12.5px] font-medium opacity-60">JPG or PNG. They&apos;re cropped to squares automatically.</span>
              </button>
            ) : null}
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
            {draft.images.length || uploading ? (
              <ul className="mt-3 flex flex-wrap gap-3">
                {draft.images.map((src, i) => (
                  <li key={src} className="w-24">
                    <Photo src={src} className="h-24 w-24 rounded-lg border-2">
                      {i === 0 ? <span className="absolute bottom-1 left-1 rounded border-[1.5px] bg-[#FFE08A] px-1 text-[10px] font-black text-[#16131F]" style={{ borderColor: INK }}>Cover</span> : null}
                    </Photo>
                    <div className="mt-1 flex justify-between">
                      {[
                        { text: '←', aria: 'Move left', onClick: () => movePhoto(i, -1), disabled: i === 0 },
                        { text: '×', aria: 'Remove photo', onClick: () => set('images', draft.images.filter((p) => p !== src)) },
                        { text: '→', aria: 'Move right', onClick: () => movePhoto(i, 1), disabled: i === draft.images.length - 1 },
                      ].map((b) => (
                        <button key={b.aria} type="button" aria-label={b.aria} disabled={b.disabled} onClick={b.onClick} className="h-[26px] w-7 rounded-md border-[1.5px] bg-white text-[13px] font-black disabled:opacity-30" style={{ borderColor: INK }}>{b.text}</button>
                      ))}
                    </div>
                  </li>
                ))}
                {Array.from({ length: uploading }, (_, i) => (
                  <li key={`up-${i}`} className="flex h-24 w-24 items-center justify-center rounded-lg border-2 bg-white text-[11px] font-extrabold" style={{ borderColor: INK }}>Uploading…</li>
                ))}
              </ul>
            ) : null}

            <label htmlFor="jb-name" className={label}>Name</label>
            <input id="jb-name" ref={nameRef} className={field} style={{ borderColor: INK }} maxLength={80} value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Oxidised Jhumka Earrings" />

            <span id="jb-collection" className={label}>Collection</span>
            <Pills labelledBy="jb-collection" value={draft.collection} onChange={(v) => set('collection', v)} options={COLLECTIONS.map((c) => ({ value: c.id, label: `${c.emoji} ${c.name}` }))} />

            <span id="jb-type" className={label}>Type</span>
            <Pills labelledBy="jb-type" value={draft.type} onChange={(v) => set('type', v)} options={TYPES.map((t) => ({ value: t, label: t }))} />

            <span className={label}>Price range (₹)</span>
            <div className="flex items-center gap-2.5">
              <input aria-label="Lowest price" className={field} style={{ borderColor: INK }} type="number" min="0" inputMode="numeric" placeholder="From" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} />
              <span>to</span>
              <input aria-label="Highest price" className={field} style={{ borderColor: INK }} type="number" min="0" inputMode="numeric" placeholder="To" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
            </div>
            <p className="mt-1 text-[12.5px] opacity-60">Use the same number twice to show one price. Leave both empty to show &quot;Ask for price&quot;.</p>

            <span id="jb-stock" className={label}>Stock</span>
            <Pills labelledBy="jb-stock" value={draft.stock} onChange={(v) => set('stock', v)} options={STOCK} />
            <p className="mt-1 text-[12.5px] opacity-60">&quot;Just in&quot; is added by itself for 14 days after you add a piece.</p>

            <label htmlFor="jb-desc" className={label}>Description{optional}</label>
            <input id="jb-desc" className={field} style={{ borderColor: INK }} maxLength={200} value={draft.description} onChange={(e) => set('description', e.target.value)} placeholder="e.g. Classic oxidised silver jhumkas for kurtis and sarees." />

            <label htmlFor="jb-details" className={label}>Details <span className="font-semibold normal-case tracking-normal opacity-60">(optional, up to 3, one per line)</span></label>
            <textarea id="jb-details" className={`${field} min-h-[76px] resize-y`} style={{ borderColor: INK }} rows={3} value={detailsText} onChange={(e) => setDetailsText(e.target.value)} placeholder={'Lightweight\nTwo sizes'} />
          </div>
          <div className="order-first md:order-none">
            <span className={label}>Preview</span>
            <div className="max-w-[240px]"><Polaroid item={preview} /></div>
          </div>
        </div>
        <p role="alert" className="mt-3 min-h-[1px] text-sm font-extrabold text-[#B42318]">{error}</p>
        <div className="mt-4 flex flex-wrap justify-between gap-3">
          <button type="button" onClick={remove} disabled={busy} className={`${btn} bg-[#FFD5D5] ${isNew ? 'invisible' : ''}`} style={sticker}>Delete piece</button>
          <div className="flex gap-3">
            <button type="button" onClick={onClose} disabled={busy} className={`${btn} bg-white`} style={sticker}>Cancel</button>
            <button type="submit" disabled={busy} className={`${btn} bg-[#4EF0A0]`} style={sticker}>{busy ? 'Saving…' : 'Save piece'}</button>
          </div>
        </div>
      </form>
    </div>
  )
}

/**
 * Admin editor for The Jewel Box: contact numbers, pieces, photos and stock.
 * Same layout and flow as the old local editor; saves go straight to the API,
 * and the shop shows them within a minute.
 */
export default function JewelBoxPage() {
  const [shop, setShop] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [status, setStatus] = useState({ kind: 'busy', text: 'Loading…' })
  const [tab, setTab] = useState(COLLECTIONS[0].id)
  const [editing, setEditing] = useState(null)
  const [whatsapp, setWhatsapp] = useState('')
  const [phone, setPhone] = useState('')
  const [contactError, setContactError] = useState('')
  const contactTimer = useRef(null)

  const applyLoaded = useCallback((data) => {
    setLoadError('')
    setShop(data)
    setWhatsapp(data.contact?.whatsapp || '')
    setPhone(data.contact?.phone || '')
    setStatus({ kind: 'ok', text: 'Saved ✓' })
  }, [])
  const applyFailed = useCallback((err) => {
    setLoadError(err.message)
    setStatus({ kind: 'err', text: 'Not loaded' })
  }, [])
  const load = () => {
    setStatus({ kind: 'busy', text: 'Loading…' })
    getAdminJewelBox().then(applyLoaded, applyFailed)
  }

  useEffect(() => {
    getAdminJewelBox().then(applyLoaded, applyFailed)
  }, [applyLoaded, applyFailed])
  useEffect(() => () => clearTimeout(contactTimer.current), [])

  const saveContact = (next) => {
    clearTimeout(contactTimer.current)
    contactTimer.current = setTimeout(async () => {
      setContactError('')
      setStatus({ kind: 'busy', text: 'Saving…' })
      try {
        const { contact } = await saveJewelBoxContact(next)
        setShop((s) => ({ ...s, contact }))
        setStatus({ kind: 'ok', text: 'Saved ✓' })
      } catch (err) {
        setContactError(err.message)
        setStatus({ kind: 'err', text: 'Not saved' })
      }
    }, 800)
  }

  const changeStock = async (piece, stock) => {
    setStatus({ kind: 'busy', text: 'Saving…' })
    setShop((s) => ({ ...s, items: s.items.map((p) => (p.id === piece.id ? { ...p, stock } : p)) }))
    try {
      const { piece: saved } = await setJewelBoxStock(piece.id, stock)
      setShop((s) => ({ ...s, items: s.items.map((p) => (p.id === saved.id ? saved : p)) }))
      setStatus({ kind: 'ok', text: 'Saved ✓' })
    } catch (err) {
      setShop((s) => ({ ...s, items: s.items.map((p) => (p.id === piece.id ? piece : p)) }))
      setStatus({ kind: 'err', text: 'Not saved' })
      window.alert(err.message)
    }
  }

  const onSaved = (piece, isNew) => {
    setShop((s) => ({ ...s, items: isNew ? [piece, ...s.items] : s.items.map((p) => (p.id === piece.id ? piece : p)) }))
    setTab(piece.collection)
    setEditing(null)
    setStatus({ kind: 'ok', text: 'Saved ✓' })
  }

  const onDeleted = (id) => {
    setShop((s) => ({ ...s, items: s.items.filter((p) => p.id !== id) }))
    setEditing(null)
    setStatus({ kind: 'ok', text: 'Saved ✓' })
  }

  const statusTone = { ok: 'bg-[#D1FADF]', busy: 'bg-[#FFE08A]', err: 'bg-[#FFD5D5]' }[status.kind]
  const items = shop?.items || []
  const pieces = items.filter((p) => p.collection === tab)

  return (
    <section
      className="rounded-3xl border-2 px-4 py-6 text-[#16131F] sm:px-7"
      style={{ borderColor: INK, backgroundColor: '#FFF8EC', backgroundImage: 'radial-gradient(#E6D3BA 1.1px, transparent 1.2px)', backgroundSize: '16px 16px' }}
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={`${HAND} text-[44px] leading-none`}>The Jewel Box ✿</h2>
        <span role="status" className={`rounded-full border-2 px-3 py-1 text-[13px] font-extrabold ${statusTone}`} style={{ borderColor: INK }}>{status.text}</span>
      </header>
      <p className="mt-2 text-[15px] opacity-70">Everything you change here is saved by itself and shows in the shop within a minute.</p>

      {loadError ? (
        <div className="mt-6 rounded-2xl border-2 bg-[#FFD5D5] px-4 py-3 text-sm font-bold" style={sticker}>
          {loadError}
          <button type="button" onClick={load} className={`${btn} ml-3 bg-white`} style={sticker}>Try again</button>
        </div>
      ) : null}

      {shop ? (
        <>
          <h3 className={`${HAND} mt-7 text-[32px] leading-none`}>1 · Your WhatsApp number</h3>
          <div className="mt-3 rounded-2xl border-2 bg-white px-5 py-4" style={sticker}>
            <label htmlFor="jb-wa" className={label}>WhatsApp number</label>
            <input id="jb-wa" type="tel" inputMode="tel" className={field} style={{ borderColor: INK }} placeholder="+91 98765 43210" value={whatsapp}
              onChange={(e) => { setWhatsapp(e.target.value); saveContact({ whatsapp: e.target.value, phone }) }} />
            <p className="mt-1 text-[12.5px] opacity-60">With the country code. Buyers tap &quot;Ask the price on WhatsApp&quot; and a chat with this number opens.</p>
            <label htmlFor="jb-phone" className={label}>Phone number for calls{optional}</label>
            <input id="jb-phone" type="tel" inputMode="tel" className={field} style={{ borderColor: INK }} placeholder="Leave empty to hide the Call button" value={phone}
              onChange={(e) => { setPhone(e.target.value); saveContact({ whatsapp, phone: e.target.value }) }} />
            {contactError ? <p className="mt-2 text-sm font-extrabold text-[#B42318]">{contactError}</p> : null}
          </div>

          <h3 className={`${HAND} mt-7 text-[32px] leading-none`}>2 · Your pieces</h3>
          <div role="group" aria-label="Collection" className="mt-3 flex flex-wrap gap-3">
            {COLLECTIONS.map((c) => {
              const active = c.id === tab
              return (
                <button key={c.id} type="button" aria-pressed={active} onClick={() => setTab(c.id)}
                  className={`${btn} min-w-[200px] ${active ? 'translate-x-0.5 translate-y-0.5 bg-[#FF9EBB]' : 'bg-white'}`}
                  style={{ borderColor: INK, boxShadow: active ? `1px 1px 0 ${INK}` : `3px 3px 0 ${INK}` }}>
                  {c.emoji} {c.name} ({items.filter((p) => p.collection === c.id).length})
                </button>
              )
            })}
          </div>

          <ul className="mt-5 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 xl:grid-cols-4">
            <li>
              <button type="button" onClick={() => setEditing(emptyPiece(tab))}
                className="flex h-full min-h-[240px] w-full flex-col items-center justify-center gap-1 rounded-[10px] border-[2.5px] border-dashed bg-white/60 text-[15px] font-black"
                style={{ borderColor: INK }}>
                <span className="text-[40px] leading-none">+</span>Add a piece
              </button>
            </li>
            {pieces.map((piece, i) => (
              <li key={piece.id}>
                <Polaroid item={piece} tilt={i % 2 ? 1 : -1.2}>
                  <div className="mt-2.5 flex items-center gap-1.5">
                    <select aria-label={`Stock for ${piece.name}`} value={piece.stock} onChange={(e) => changeStock(piece, e.target.value)}
                      className="min-w-0 flex-1 rounded-lg border-2 bg-white px-1.5 py-1 text-[12.5px] font-bold" style={{ borderColor: INK }}>
                      {STOCK.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                    <button type="button" onClick={() => setEditing(piece)} aria-label={`Edit ${piece.name}`}
                      className="rounded-lg border-2 bg-[#4EF0A0] px-2.5 py-1 text-[12.5px] font-black" style={{ borderColor: INK }}>Edit</button>
                  </div>
                </Polaroid>
              </li>
            ))}
          </ul>
          {!pieces.length ? <p className={`${HAND} mt-6 text-center text-[26px]`}>No pieces here yet. Add the first one!</p> : null}
        </>
      ) : null}

      {editing ? <PieceEditor key={editing.id || 'new'} initial={editing} onClose={() => setEditing(null)} onSaved={onSaved} onDeleted={onDeleted} /> : null}
    </section>
  )
}
