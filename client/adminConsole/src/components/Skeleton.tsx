// Shared placeholder primitives for initial data loads — tables/cards get a
// skeleton, not a full-page spinner (SAFEWATCH_DESIGN_AND_HOSTING.md §3.4).
// A full-page loader is reserved for actual page navigation, not a fetch
// inside an already-rendered page.
//
// DESIGN.md: "A subtle shimmer sweep (gradient animation left-to-right),
// not a static or plain-pulsing gray bar." The gradient (surface-raised ->
// a faint accent-tinted band -> surface-raised) at 200% background-size,
// animated via the `animate-shimmer` keyframe (tailwind.config.js), is
// what actually sweeps -- not Tailwind's built-in animate-pulse, which
// only fades opacity and reads as a flat, static bar in a still screenshot.

export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      className={`animate-shimmer bg-gradient-to-r from-surface-raised via-accent/15 to-surface-raised bg-[length:200%_100%] rounded ${className}`}
    />
  );
}

// Matches the list-row card pattern used across teachers/schedules/students/
// cameras/students (`bg-surface border border-border rounded-xl p-4 flex items-center justify-between`).
export function SkeletonRow() {
  return (
    <div className="bg-surface border border-border rounded-xl p-4 flex items-center justify-between">
      <div className="space-y-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-3 w-24" />
      </div>
      <Skeleton className="h-6 w-16 rounded-full" />
    </div>
  );
}

export function SkeletonRows({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, i) => <SkeletonRow key={i} />)}
    </div>
  );
}

// Matches the table row pattern used in attendance/page.tsx.
export function SkeletonTableRow({ cols = 5 }: { cols?: number }) {
  return (
    <tr className="border-b border-border">
      {Array.from({ length: cols }).map((_, i) => (
        <td key={i} className="px-4 py-3"><Skeleton className="h-4 w-20" /></td>
      ))}
    </tr>
  );
}

// Matches the photo-grid card pattern used in unknowns/page.tsx
// (`bg-surface border border-border rounded-xl overflow-hidden shadow-sm`).
export function SkeletonCard() {
  return (
    <div className="bg-surface border border-border rounded-xl overflow-hidden shadow-sm">
      <Skeleton className="h-48 w-full rounded-none" />
      <div className="p-3 space-y-2">
        <Skeleton className="h-3 w-3/4" />
        <Skeleton className="h-7 w-full" />
      </div>
    </div>
  );
}

export function SkeletonCards({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
      {Array.from({ length: count }).map((_, i) => <SkeletonCard key={i} />)}
    </div>
  );
}
