// Placeholder shown while the dashboard opens. The shapes follow the real
// dashboard (header, support card, attendance ring card, arcade banner,
// target card, subject list, and the bottom bar on phones or the top bar on
// desktop), so the page fills in instead of switching from a loading screen.

function Bone({ className = '' }) {
  return (
    <div
      className={`bg-[linear-gradient(100deg,rgba(255,255,255,0.05)_35%,rgba(255,255,255,0.12)_50%,rgba(255,255,255,0.05)_65%)] bg-[length:300%_100%] motion-safe:animate-shimmer ${className}`}
    />
  )
}

function Card({ className = '', children }) {
  return <div className={`a75-card rounded-2xl ${className}`}>{children}</div>
}

function MobileSkeleton() {
  return (
    <div className="space-y-2.5 md:hidden">
      {/* Header: title, "updated" line, semester pill */}
      <div className="flex items-end justify-between pt-1">
        <div>
          <Bone className="h-7 w-36 rounded-lg" />
          <Bone className="mt-2 h-3 w-24 rounded" />
        </div>
        <Bone className="h-7 w-24 rounded-full" />
      </div>

      {/* Support card */}
      <Bone className="h-[184px] rounded-2xl" />

      {/* Attendance card: ring, status, stats row */}
      <Card className="p-4">
        <div className="flex items-center gap-4">
          <div className="h-[112px] w-[112px] shrink-0 rounded-full border-[10px] border-white/[0.08]" />
          <div className="flex-1">
            <Bone className="h-5 w-14 rounded-full" />
            <Bone className="mt-3 h-4 w-full rounded" />
            <Bone className="mt-2 h-4 w-3/4 rounded" />
          </div>
        </div>
        <div className="mt-4 grid grid-cols-4 gap-3 border-t border-white/10 pt-3">
          {[0, 1, 2, 3].map((key) => (
            <div key={key}>
              <Bone className="h-2 w-12 rounded" />
              <Bone className="mt-2 h-5 w-9 rounded" />
            </div>
          ))}
        </div>
      </Card>

      {/* Arcade banner */}
      <Bone className="h-[88px] rounded-2xl" />

      {/* Target card */}
      <Card className="flex items-center gap-3 rounded-xl px-3 py-2.5">
        <Bone className="h-8 w-8 rounded-full" />
        <div className="flex-1">
          <Bone className="h-3.5 w-24 rounded" />
          <Bone className="mt-1.5 h-2.5 w-36 rounded" />
        </div>
      </Card>

      {/* Subjects */}
      <Card className="p-3">
        <Bone className="h-4 w-20 rounded" />
        <Bone className="mt-1.5 h-2.5 w-24 rounded" />
        <div className="mt-3 space-y-2">
          {[0, 1, 2, 3].map((key) => (
            <Bone key={key} className="h-14 rounded-xl" />
          ))}
        </div>
      </Card>

      {/* Bottom nav (same position and size as BottomNav) */}
      <div className="fixed inset-x-0 bottom-0 z-20 px-4 pb-[calc(8px+env(safe-area-inset-bottom))] pt-1">
        <div className="mx-auto grid max-w-md grid-cols-6 rounded-2xl border border-white/[0.12] bg-[#3E3762]/95 px-2 py-2.5">
          {[0, 1, 2, 3, 4, 5].map((key) => (
            <div key={key} className="flex flex-col items-center gap-1.5">
              <Bone className="h-5 w-5 rounded-md" />
              <Bone className="h-2 w-8 rounded" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// Desktop: same cards as the phone, laid out like the desktop dashboard
// (support card on top; from lg up attendance + arcade on the left and
// subjects on the right). withNav draws the top bar too, for when the app
// layout isn't on screen yet.
function DesktopSkeleton({ withNav = false }) {
  return (
    <div className="hidden space-y-4 md:block">
      {withNav ? (
        <div className="fixed inset-x-0 top-0 z-30 px-6 pt-4 lg:px-8">
          <div className="mx-auto grid max-w-[1280px] grid-cols-[1fr_auto_1fr] items-center gap-4">
            <div className="h-[52px] w-24 rounded-full border border-white/[0.12] bg-[#3E3762]/95 lg:w-40" />
            <div className="flex h-[52px] items-center gap-5 rounded-full border border-white/[0.12] bg-[#3E3762]/95 px-6 lg:gap-6">
              {[0, 1, 2, 3, 4].map((key) => (
                <div key={key} className="flex items-center gap-2">
                  <Bone className="h-[18px] w-[18px] rounded-md" />
                  <Bone className="hidden h-3 w-12 rounded lg:block" />
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2.5 justify-self-end">
              <div className="h-[52px] w-[52px] rounded-full border border-white/[0.12] bg-[#3E3762]/95" />
              <div className="h-[52px] w-[52px] rounded-full border border-white/[0.12] bg-[#3E3762]/95" />
            </div>
          </div>
        </div>
      ) : null}

      {/* Header: title, "updated" line */}
      <div className="flex items-end justify-between">
        <Bone className="h-9 w-44 rounded-lg" />
        <Bone className="h-3 w-28 rounded" />
      </div>

      {/* Support card */}
      <Bone className="h-[184px] rounded-3xl" />

      <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start lg:gap-4 lg:space-y-0">
        <div className="space-y-4">
          {/* Attendance card: ring, status, stats row, target strip */}
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <Bone className="h-2.5 w-28 rounded" />
              <Bone className="h-7 w-36 rounded-full" />
            </div>
            <div className="mt-3 flex items-center gap-4">
              <div className="h-[136px] w-[136px] shrink-0 rounded-full border-[12px] border-white/[0.08]" />
              <div className="flex-1">
                <Bone className="h-5 w-14 rounded-full" />
                <Bone className="mt-3 h-4 w-full rounded" />
                <Bone className="mt-2 h-4 w-3/4 rounded" />
              </div>
            </div>
            <div className="mt-4 grid grid-cols-4 gap-3 border-t border-white/10 pt-3">
              {[0, 1, 2, 3].map((key) => (
                <div key={key}>
                  <Bone className="h-2 w-12 rounded" />
                  <Bone className="mt-2 h-5 w-9 rounded" />
                </div>
              ))}
            </div>
            <div className="-mx-5 -mb-5 mt-5 flex items-center gap-3 border-t border-white/10 px-5 py-3">
              <Bone className="h-9 w-9 rounded-xl" />
              <div className="flex-1">
                <Bone className="h-2.5 w-14 rounded" />
                <Bone className="mt-1.5 h-4 w-10 rounded" />
              </div>
              <Bone className="h-7 w-7 rounded-full" />
            </div>
          </Card>

          {/* Arcade banner */}
          <Bone className="h-[88px] rounded-2xl" />
        </div>

        {/* Subjects */}
        <Card className="p-4">
          <Bone className="h-4 w-20 rounded" />
          <Bone className="mt-1.5 h-2.5 w-24 rounded" />
          <div className="mt-3 space-y-2">
            {[0, 1, 2, 3, 4, 5].map((key) => (
              <Bone key={key} className="h-14 rounded-xl" />
            ))}
          </div>
        </Card>
      </div>
    </div>
  )
}

function DashboardSkeleton({ inline = false }) {
  // inline: inside AppLayout (page padding and background already provided)
  if (inline) {
    return (
      <div role="status" aria-label="Loading your dashboard">
        <MobileSkeleton />
        <DesktopSkeleton />
        <span className="sr-only">Loading your dashboard…</span>
      </div>
    )
  }
  return (
    <div role="status" aria-label="Loading your dashboard" className="a75-page-bg min-h-dvh w-full">
      <div className="mx-auto w-full max-w-[1280px] px-4 pb-28 pt-3 sm:px-5 sm:pt-4 md:px-6 md:pb-10 md:pt-[92px] lg:px-8">
        <MobileSkeleton />
        <DesktopSkeleton withNav />
      </div>
      <span className="sr-only">Loading your dashboard…</span>
    </div>
  )
}

export default DashboardSkeleton
