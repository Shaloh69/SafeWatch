'use client';
import { Suspense } from 'react';
import DatabaseView from '@/components/DatabaseView';

export default function Page() {
  return (
    <Suspense>
      <DatabaseView role="teacher" initialOutcome="unknown" title="Unknowns" />
    </Suspense>
  );
}
