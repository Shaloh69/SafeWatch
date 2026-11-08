'use client';
import { useEffect, useState } from 'react';
import Cookies from 'js-cookie';
import DashboardView from '@/components/DashboardView';

export default function DashboardPage() {
  // Cookie read after mount (reading during render caused a hydration mismatch).
  const [name, setName] = useState('Instructor');
  useEffect(() => {
    try { const raw = Cookies.get('user'); if (raw) setName(JSON.parse(raw).name ?? 'Instructor'); } catch { /* keep default */ }
  }, []);
  return <DashboardView variant="teacher" userName={name} />;
}
