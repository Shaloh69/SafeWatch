'use client';
import { useEffect, useState } from 'react';
import Aurora from './Aurora';

// Respects prefers-reduced-motion from the start, not as an afterthought
// (SAFEWATCH_DESIGN_AND_HOSTING.md §3.1) — a live WebGL render loop is exactly
// the kind of motion that preference exists to suppress. Defaults to the
// static (reduced-motion) branch until the media query is actually read on
// mount, so a reduced-motion user never sees even a first frame of animation.
export default function AuroraBackground() {
  const [reducedMotion, setReducedMotion] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  if (reducedMotion) {
    return (
      <div className="absolute inset-0 bg-gradient-to-br from-canvas via-accent/30 to-canvas opacity-60" />
    );
  }

  // Aurora is a WebGL shader component -- its color stops are real numbers
  // passed to a canvas uniform, not a DOM style, so they genuinely can't
  // reference a CSS variable the way every other color in this app does.
  // These three stops are Admin Console's own --accent token (#ff6a1f, see
  // globals.css) darkened/lightened, kept in sync with it manually rather
  // than computed at runtime -- flagging the exception per DESIGN.md's own
  // "flag a genuine conflict rather than quietly working around it" rule.
  return (
    <div className="absolute inset-0">
      <Aurora colorStops={['#8a3813', '#ff6a1f', '#ff8142']} amplitude={0.8} blend={0.6} speed={0.6} />
    </div>
  );
}
