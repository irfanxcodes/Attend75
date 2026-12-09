import { Fragment, useMemo, useRef, useState } from 'react'
import { ChevronDown, Crosshair, Search, X } from 'lucide-react'
import { cellMatchesRoll, columnKind, normalizeId } from './personalRows'

const INK = '#16131F'
const PREVIEW_ROWS = 60
const SEARCH_MIN_ROWS = 12

/**
 * A table from a notice PDF, as a real table: sticky header, aligned
 * columns, the student's row highlighted, search and "Jump to me" for long
 * lists. Replaces the raw ASCII-art <pre>.
 */
/** "Room No." → "Room", "Seat No." → "Seat" for the small labels on phones. */
function shortLabel(label) {
  return String(label || '').replace(/\s*(no\.?|number|#)\s*$/i, '').trim() || label
}

function NoticeTable({ header, rows, rollNumber, name }) {
  const scrollRef = useRef(null)
  const [query, setQuery] = useState('')
  const [showAll, setShowAll] = useState(false)

  const columns = useMemo(() => {
    const count = Math.max(header?.length || 0, ...rows.map((r) => r.length))
    return Array.from({ length: count }, (_, i) => {
      const label = header?.[i] || ''
      return { label, kind: columnKind(label) }
    })
  }, [header, rows])

  // Phones get stacked rows when the table has a name or roll column:
  // name with roll underneath on the left, room/seat on the right.
  const roles = useMemo(() => {
    const find = (kind) => columns.findIndex((c) => c.kind === kind)
    const nameCol = find('name')
    const rollCol = find('roll')
    const serialCol = find('serial')
    const primaryCols = columns.map((c, i) => (c.kind === 'primary' ? i : -1)).filter((i) => i >= 0)
    const otherCols = columns.map((c, i) => (c.kind === 'other' ? i : -1)).filter((i) => i >= 0)
    return { nameCol, rollCol, serialCol, primaryCols, otherCols, stack: Boolean(header) && (nameCol >= 0 || rollCol >= 0) }
  }, [columns, header])

  const nameId = normalizeId(name)
  const isMine = useMemo(() => {
    const rollCols = columns.map((c, i) => (c.kind === 'roll' ? i : -1)).filter((i) => i >= 0)
    return (row) => {
      if (rollNumber && row.some((cell, i) => (rollCols.length ? rollCols.includes(i) : true) && cellMatchesRoll(cell, rollNumber))) return true
      return nameId.length > 5 && row.some((cell) => normalizeId(cell) === nameId)
    }
  }, [columns, rollNumber, nameId])

  const myIndex = rows.findIndex(isMine)
  const needle = query.trim().toUpperCase()
  const filtered = useMemo(() => {
    const indexed = rows.map((row, index) => ({ row, index }))
    if (!needle) return indexed
    return indexed.filter(({ row }) => row.some((cell) => String(cell).toUpperCase().includes(needle)))
  }, [rows, needle])
  const capped = !needle && !showAll && filtered.length > PREVIEW_ROWS
  // Keep the student's row visible even when the list is cut short.
  const visible = capped
    ? filtered.filter(({ index }) => index < PREVIEW_ROWS || index === myIndex)
    : filtered

  const jumpToMe = () => {
    const root = scrollRef.current
    if (!root) return
    const el = [...root.querySelectorAll('[data-me]')].find((node) => node.offsetParent !== null)
    if (!el) return
    root.scrollTo({ top: el.offsetTop - root.clientHeight / 2, behavior: 'smooth' })
    el.classList.remove('a75-row-flash')
    void el.offsetWidth
    el.classList.add('a75-row-flash')
  }

  // Names wrap so room and seat stay on screen on a phone; everything else
  // stays on one line.
  const cellClass = (kind) => {
    if (kind === 'serial') return 'w-8 whitespace-nowrap text-right font-mono text-[10.5px] text-[#16131F]/45'
    if (kind === 'roll') return 'whitespace-nowrap font-mono text-[11px] tracking-tight'
    if (kind === 'name') return 'min-w-[7.5rem] whitespace-normal font-medium leading-snug'
    if (kind === 'primary') return 'whitespace-nowrap font-mono text-[12px] font-bold'
    return 'whitespace-nowrap'
  }

  return (
    <div className="overflow-hidden rounded-2xl border-2 bg-white shadow-[3px_3px_0_#16131F]" style={{ borderColor: INK }}>
      {/* Toolbar */}
      <div className="flex items-center gap-2 border-b-2 px-3 py-2" style={{ borderColor: INK }}>
        <span className="shrink-0 font-mono text-[10px] font-bold tracking-[0.12em] opacity-60">
          {needle ? `${filtered.length} OF ${rows.length}` : `${rows.length} ROW${rows.length === 1 ? '' : 'S'}`}
        </span>
        {rows.length >= SEARCH_MIN_ROWS ? (
          <label className="relative flex min-w-0 flex-1 items-center">
            <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 opacity-50" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, roll, room…"
              aria-label="Search this table"
              className="w-full rounded-lg border-2 bg-[#FFF9F0] py-1.5 pl-8 pr-7 text-[12px] outline-none placeholder:text-[#16131F]/40 focus:bg-white"
              style={{ borderColor: INK }}
            />
            {query ? (
              <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="absolute right-1.5 rounded p-0.5 opacity-60 hover:opacity-100">
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </label>
        ) : <span className="flex-1" />}
        {myIndex >= 0 && !needle ? (
          <button
            type="button"
            onClick={jumpToMe}
            className="a75-btn flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-white"
            style={{ background: INK }}
          >
            <Crosshair className="h-3.5 w-3.5" /> Me
          </button>
        ) : null}
      </div>

      {/* Table */}
      <div ref={scrollRef} className="relative max-h-[60dvh] overflow-auto overscroll-contain">
        {roles.stack ? (
          <ol className="sm:hidden">
            {visible.map(({ row, index }, position) => {
              const mine = index === myIndex || (needle && isMine(row))
              const gap = capped && index === myIndex && index >= PREVIEW_ROWS
              const title = roles.nameCol >= 0 ? row[roles.nameCol] : row[roles.rollCol]
              const sub = roles.nameCol >= 0 && roles.rollCol >= 0 ? row[roles.rollCol] : null
              const extras = roles.otherCols.map((i) => row[i]).filter(Boolean)
              return (
                <Fragment key={index}>
                  {gap ? <li aria-hidden="true" className="border-b border-[#16131F]/10 bg-[#FFF9F0] py-1 text-center font-mono text-[11px] opacity-50">⋯ {index - PREVIEW_ROWS} more rows ⋯</li> : null}
                  <li
                    data-me={index === myIndex ? '' : undefined}
                    aria-current={mine ? 'true' : undefined}
                    className={`relative flex items-center gap-3 border-b border-[#16131F]/10 px-3 py-2.5 ${mine ? 'bg-[#FFE08A]' : position % 2 ? 'bg-[#FFF9F0]' : 'bg-white'}`}
                  >
                    {mine ? <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-1 rounded-r" style={{ background: INK }} /> : null}
                    {roles.serialCol >= 0 ? (
                      <span className="w-6 shrink-0 text-right font-mono text-[10.5px] text-[#16131F]/45">{row[roles.serialCol]}</span>
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <p className={`text-[13px] leading-snug ${mine ? 'font-bold' : 'font-semibold'}`}>
                        {title}
                        {mine ? <span className="ml-1.5 rounded border px-1 align-middle font-mono text-[9px] font-bold" style={{ borderColor: INK }}>YOU</span> : null}
                      </p>
                      {sub || extras.length ? (
                        <p className="mt-0.5 truncate font-mono text-[10.5px] text-[#16131F]/60">{[sub, ...extras].filter(Boolean).join(' · ')}</p>
                      ) : null}
                    </div>
                    {roles.primaryCols.length ? (
                      <div className="flex shrink-0 gap-1.5">
                        {roles.primaryCols.map((i) => (
                          <span key={i} className={`min-w-[3rem] rounded-lg border-2 px-1.5 py-1 text-center ${mine ? 'bg-white' : 'bg-[#FFF9F0]'}`} style={{ borderColor: INK }}>
                            <span className="block font-mono text-[8px] font-bold uppercase leading-none tracking-wider opacity-55">{shortLabel(columns[i].label)}</span>
                            <span className="mt-0.5 block whitespace-nowrap font-mono text-[12px] font-bold leading-tight">{row[i] || '–'}</span>
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </li>
                </Fragment>
              )
            })}
          </ol>
        ) : null}
        <table className={`w-full border-separate border-spacing-0 text-left text-[12.5px] ${roles.stack ? 'hidden sm:table' : ''}`}>
          {header ? (
            <thead>
              <tr>
                {columns.map((col, i) => (
                  <th
                    key={i}
                    scope="col"
                    className={`sticky top-0 z-10 whitespace-nowrap border-b-2 bg-[#FFE08A] px-2.5 py-2 font-mono text-[10px] font-bold uppercase tracking-[0.08em] ${col.kind === 'serial' ? 'text-right' : ''}`}
                    style={{ borderColor: INK }}
                  >
                    {col.kind === 'serial' ? '#' : col.label}
                  </th>
                ))}
              </tr>
            </thead>
          ) : null}
          <tbody>
            {visible.map(({ row, index }, position) => {
              const mine = index === myIndex || (needle && isMine(row))
              const gap = capped && index === myIndex && index >= PREVIEW_ROWS
              return (
                <Fragment key={index}>
                  {gap ? (
                    <tr aria-hidden="true">
                      <td colSpan={columns.length} className="border-b border-[#16131F]/10 bg-[#FFF9F0] py-1 text-center font-mono text-[11px] opacity-50">
                        ⋯ {index - PREVIEW_ROWS} more rows ⋯
                      </td>
                    </tr>
                  ) : null}
                  <tr
                    data-me={index === myIndex ? '' : undefined}
                    className={mine ? 'bg-[#FFE08A] font-bold' : position % 2 ? 'bg-[#FFF9F0]' : 'bg-white'}
                    aria-current={mine ? 'true' : undefined}
                  >
                    {columns.map((col, c) => (
                      <td
                        key={c}
                        className={`border-b border-[#16131F]/10 px-2.5 py-2 align-top ${cellClass(col.kind)} ${mine && c === 0 ? 'relative' : ''}`}
                      >
                        {mine && c === 0 ? <span aria-hidden="true" className="absolute inset-y-1 left-0 w-1 rounded-r" style={{ background: INK }} /> : null}
                        {row[c] || <span className="opacity-30">–</span>}
                      </td>
                    ))}
                  </tr>
                </Fragment>
              )
            })}
          </tbody>
        </table>
        {!visible.length ? <p className="px-4 py-6 text-center text-[13px] opacity-60">No rows match “{query}”.</p> : null}
      </div>

      {capped || (showAll && !needle && filtered.length > PREVIEW_ROWS) ? (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          aria-expanded={showAll}
          className="flex w-full items-center justify-center gap-1.5 border-t-2 py-2.5 text-[12px] font-bold hover:bg-[#FFF9F0]"
          style={{ borderColor: INK }}
        >
          {showAll ? 'Show fewer rows' : `Show all ${rows.length} rows`}
          <ChevronDown className={`h-4 w-4 transition-transform ${showAll ? 'rotate-180' : ''}`} />
        </button>
      ) : null}
    </div>
  )
}

export default NoticeTable
