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
      <div className="absolute inset-0 bg-gradient-to-br from-canvas via-accent-900 to-canvas opacity-60" />
    );
  }

  return (
    <div className="absolute inset-0">
      <Aurora colorStops={['#943008', '#f9640f', '#ffc59f']} amplitude={0.8} blend={0.6} speed={0.6} />
    </div>
  );
}
