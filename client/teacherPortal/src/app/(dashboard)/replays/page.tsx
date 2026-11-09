'use client';
import { Suspense } from 'react';
import ReplaysView from '@/components/ReplaysView';

// Suspense: ReplaysView reads ?schedule=&event= (deep link from the Database / Unknowns sheet, S6.3b)
export default function Page() {
  return (
    <Suspense>
      <ReplaysView role="teacher" />
    </Suspense>
  );
}
