'use client';
import { useContext, useEffect, useRef, useState } from 'react';
import { useSelectedLayoutSegment } from 'next/navigation';
// Internal Next.js path, no public equivalent as of Next 15
// (SAFEWATCH_DESIGN_AND_HOSTING.md §2 "frozen router" pattern). Reconfirm this
// import still resolves on any future Next.js major-version upgrade.
import { LayoutRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';

function usePreviousValue<T>(value: T): T | undefined {
  const prevValue = useRef<T>();
  useEffect(() => {
    prevValue.current = value;
    return () => { prevValue.current = undefined; };
  });
  return prevValue.current;
}

// Keeps the *previous* route's router context alive for the child still
// playing an exit animation, exactly for the one render where the segment
// has just changed -- without this, the exiting page would re-render
// against the new route's segment tree mid-animation instead of just fading
// out. Must live inside the same persistent component as the AnimatePresence
// driving the transition ((dashboard)/layout.tsx), not a per-route template,
// since it needs render-over-render memory of the previous segment/context
// to detect the moment of change.
//
// Renders children unwrapped until mounted: useEffect never fires during
// SSR/static generation, so re-providing LayoutRouterContext (even with an
// unchanged value) during that pass confuses Next's own internal router
// machinery -- confirmed via a real `next build`, which failed prerendering
// every (dashboard) route with "Element type is invalid... got object" until
// this guard was added. There's nothing to freeze before a client-side
// navigation has happened anyway.
export default function FrozenRouter({ children }: { children: React.ReactNode }) {
  const context = useContext(LayoutRouterContext);
  const prevContext = usePreviousValue(context) ?? null;

  const segment = useSelectedLayoutSegment();
  const prevSegment = usePreviousValue(segment);

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted) return <>{children}</>;

  const changed = segment !== prevSegment && segment !== undefined && prevSegment !== undefined;

  return (
    <LayoutRouterContext.Provider value={changed ? prevContext : context}>
      {children}
    </LayoutRouterContext.Provider>
  );
}
