import { Suspense } from 'react';
import StudentsView from '@/components/StudentsView';

// Suspense: StudentsView reads ?open=<id> (link back from the full profile page)
export default function Page() {
  return (
    <Suspense>
      <StudentsView role="teacher" />
    </Suspense>
  );
}
