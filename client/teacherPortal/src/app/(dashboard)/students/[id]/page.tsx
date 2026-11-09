'use client';
import { useParams } from 'next/navigation';
import StudentProfileView from '@/components/StudentProfileView';

// S6.4 Student profile (full page; the Students list keeps its quick sheet).
export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <StudentProfileView key={id} id={Number(id)} role="teacher" />;
}
