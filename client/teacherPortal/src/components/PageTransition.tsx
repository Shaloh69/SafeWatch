'use client';
import { AnimatePresence, motion } from 'motion/react';
import { useSelectedLayoutSegment } from 'next/navigation';
import FrozenRouter from './FrozenRouter';

// SAFEWATCH_DESIGN_AND_HOSTING.md §2 / §3.5 -- AnimatePresence + frozen-router
// pattern, adapted from the reference implementation at
// imcorfitz.com/posts/adding-framer-motion-page-transitions-to-next-js-app-router.
// No template.tsx: the earlier attempt (AnimatePresence in layout.tsx,
// key={pathname} on a motion.div returned from a per-route template.tsx)
// built and ran, but a real-browser check (mutation-observer log across a
// navigation) showed the old DOM node being removed and the new one added in
// the same commit with zero animation frames in between -- template.tsx's
// "creates a new instance on navigation" semantics (Next.js docs) meant React
// tore the old subtree down before AnimatePresence ever got a chance to hold
// onto it for the exit. Rendering the AnimatePresence + keyed motion.div
// directly inside this persistent component (mounted once, not per-route)
// and deriving the key from useSelectedLayoutSegment() on every one of ITS
// OWN re-renders is what actually lets AnimatePresence diff old vs new.
export default function PageTransition({ children }: { children: React.ReactNode }) {
  const segment = useSelectedLayoutSegment();

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={segment}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.18, ease: 'easeInOut' }}
      >
        <FrozenRouter>{children}</FrozenRouter>
      </motion.div>
    </AnimatePresence>
  );
}
