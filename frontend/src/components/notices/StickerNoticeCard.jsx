import '@fontsource/space-grotesk/700.css'
import '@fontsource/jetbrains-mono/500.css'
import { dueLabel, stickerColor } from './stickerUtils'

const INK = '#16131F'

function NewBadge() {
  return (
    <span
      className="rounded-full border-[1.5px] px-1.5 py-0.5 text-[8px] font-black tracking-wide"
      style={{ background: '#FF5FA2', borderColor: INK, color: INK }}
    >
      NEW
    </span>
  )
}

function DueChip({ notice }) {
  const label = dueLabel(notice)
  if (!label) return null
  return (
    <span
      className="whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold"
      style={{ background: INK, color: stickerColor(notice.category) }}
    >
      ⏱ {label}
    </span>
  )
}

/**
 * One notice as a sticker (option S1): category colour, black outline, offset
 * shadow, tape strip and a slight tilt. `hero` renders the large version with
 * the summary; grid stickers stay compact.
 */
function StickerNoticeCard({ notice, hero = false, tilt = 0, onOpen, onBookmark }) {
  const color = stickerColor(notice.category)
  const posted = notice.portalDate
    ? new Date(notice.portalDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
    : ''
  return (
    <div style={{ transform: `rotate(${tilt}deg)` }} className={hero ? 'lg:h-full' : 'h-full'}>
      <article
        role="button"
        tabIndex={0}
        onClick={() => onOpen?.(notice)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onOpen?.(notice)
          }
        }}
        className={`a75-sticker relative h-full cursor-pointer rounded-xl px-3 pb-2.5 text-left ${hero ? 'pt-4 lg:flex lg:flex-col lg:px-5 lg:pb-4 lg:pt-5' : 'pt-3.5'}`}
        style={{ background: color, color: INK }}
        aria-label={notice.title}
      >
        {/* tape */}
        <span
          aria-hidden="true"
          className="absolute -top-1.5 left-1/2 h-3 w-9 -translate-x-1/2 -rotate-3 bg-white/55 shadow-sm"
        />
        <div className="flex items-start justify-between gap-2">
          <span className="text-[9px] font-extrabold uppercase tracking-[0.14em]">{notice.category}</span>
          {!notice.isRead ? <NewBadge /> : posted ? (
            <span className="font-mono text-[9px] font-medium opacity-70">{posted}</span>
          ) : null}
        </div>
        <h3
          className={`mt-1.5 font-['Space_Grotesk'] font-bold leading-[1.15] tracking-[-0.02em] ${hero ? '' : 'line-clamp-3 '}${
            hero ? 'text-[17px] lg:text-[22px]' : 'text-[12.5px]'
          }`}
        >
          {notice.title}
        </h3>
        {hero && notice.summary ? (
          <p className="mt-1.5 text-[11px] font-medium leading-snug opacity-80 lg:text-[13px]">{notice.summary}</p>
        ) : null}
        <div className={`mt-2 flex flex-wrap items-center gap-1.5 ${hero ? 'lg:mt-auto lg:pt-4' : ''}`}>
          <DueChip notice={notice} />
          <span className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              aria-label={notice.bookmarked ? 'Remove from saved' : 'Save notice'}
              aria-pressed={Boolean(notice.bookmarked)}
              onClick={(e) => {
                e.stopPropagation()
                onBookmark?.(notice.noticeId)
              }}
              className="flex h-6 w-6 items-center justify-center rounded-md border-[1.5px] text-[11px] leading-none"
              style={{
                borderColor: INK,
                background: notice.bookmarked ? INK : 'rgba(255,255,255,0.65)',
                color: notice.bookmarked ? color : INK,
              }}
            >
              ★
            </button>
            <span
              className="whitespace-nowrap rounded-md border-[1.5px] bg-white px-2 py-1 text-[10px] font-extrabold"
              style={{ borderColor: INK }}
            >
              Open ›
            </span>
          </span>
        </div>
      </article>
    </div>
  )
}

export default StickerNoticeCard
