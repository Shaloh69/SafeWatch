'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Cookies from 'js-cookie';
import { Bell, Settings, Cctv, Database, GraduationCap, LayoutDashboard, PlayCircle, UserRound, Users } from 'lucide-react';
import api from '@/lib/api';
import CommandPalette from './CommandPalette';
import ShellFrame, { type NavItem } from './ShellFrame';
import useRealtimeToasts from './useRealtimeToasts';

// Figma's page list, grouped Monitor / Manage (template layout, §2c). Camera → Replays (R-18).
// Alerts and Settings get added when those pages exist (never link to a 404).
const NAV: NavItem[] = [
  { label: 'Dashboard',   href: '/dashboard',    icon: LayoutDashboard, group: 'Monitor' },
  { label: 'Replays',     href: '/live-cameras', icon: PlayCircle,      group: 'Monitor' },
  { label: 'Database',    href: '/attendance',   icon: Database,        group: 'Monitor' },
  { label: 'Alerts',      href: '/alerts',       icon: Bell,            group: 'Monitor' },
  { label: 'Schedules',   href: '/schedules',    icon: GraduationCap,   group: 'Manage' },
  { label: 'Instructors', href: '/teachers',     icon: Users,           group: 'Manage' },
  { label: 'Students',    href: '/students',     icon: UserRound,       group: 'Manage' },
  { label: 'Cameras',     href: '/cameras',      icon: Cctv,            group: 'Manage' },
  { label: 'Settings',    href: '/settings',     icon: Settings,        group: 'Manage' },
];

// Persistent shell: mounted once in (dashboard)/layout.tsx (no remount on navigation).
// The look lives in the ShellFrame twin; this file only carries admin-specific wiring.
export default function DashboardShell({ children }: { children: React.ReactNode }) {
  useRealtimeToasts();
  const router = useRouter();
  const [user, setUser] = useState({ name: 'Admin', email: '' });
  const [pending, setPending] = useState(0);

  // Cookie read after mount: reading during render caused a hydration mismatch.
  useEffect(() => {
    try {
      const raw = Cookies.get('user');
      if (raw) { const u = JSON.parse(raw); setUser({ name: u.name ?? 'Admin', email: u.email ?? '' }); }
    } catch { /* malformed cookie: keep defaults */ }
    api.get<unknown[]>('/api/unknowns?status=pending').then((r) => setPending(r.data.length)).catch(() => {});
  }, []);

  function logout() {
    Cookies.remove('token');
    Cookies.remove('user');
    router.push('/login');
  }

  return (
    <>
      <CommandPalette />
      <ShellFrame nav={NAV} appLabel="Admin Console" roleLabel="Administrator" userName={user.name} userEmail={user.email}
        bellCount={pending} bellHref="/alerts" onLogout={logout}>
        {children}
      </ShellFrame>
    </>
  );
}
