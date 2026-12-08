// Placeholder shown while the dashboard opens. The shapes follow the real
// mobile dashboard (header, support card, attendance ring card, arcade banner,
// target card, subject list, bottom nav), so the page fills in instead of
// switching from a loading screen.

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

function DesktopSkeleton() {
  return (
    <div className="hidden space-y-3 md:block">
      <div className="flex items-end justify-between">
        <div>
          <Bone className="h-8 w-48 rounded-lg" />
          <Bone className="mt-2 h-3 w-32 rounded" />
        </div>
        <Bone className="h-8 w-32 rounded-full" />
      </div>
      <div className="grid gap-3 lg:grid-cols-[1.2fr_1fr]">
        <Card className="h-[230px]" />
        <Bone className="h-[230px] rounded-2xl" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((key) => (
          <Bone key={key} className="h-24 rounded-2xl" />
        ))}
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
      <div className="mx-auto w-full max-w-[1280px] px-4 pb-28 pt-3 sm:px-5 sm:pt-4 md:px-6 md:pb-6 md:pt-6 lg:px-8">
        <MobileSkeleton />
        <DesktopSkeleton />
      </div>
      <span className="sr-only">Loading your dashboard…</span>
    </div>
  )
}

export default DashboardSkeleton
