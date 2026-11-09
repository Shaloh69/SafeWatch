'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Cookies from 'js-cookie';
import { Activity, BarChart3, Bell, Settings, Cctv, Database, GraduationCap, LayoutDashboard, PlayCircle, UserRound, Users } from 'lucide-react';
import api from '@/lib/api';
import CommandPalette from './CommandPalette';
import ShellFrame, { type NavItem } from './ShellFrame';
import useRealtimeToasts from './useRealtimeToasts';

// Figma's page list, grouped Monitor / Manage (template layout, §2c). Camera → Replays (R-18).
// Alerts and Settings get added when those pages exist (never link to a 404).
const NAV: NavItem[] = [
  { label: 'Dashboard',   href: '/dashboard',    icon: LayoutDashboard, group: 'Monitor' },
  { label: 'Replays',     href: '/replays', icon: PlayCircle,      group: 'Monitor' },
  { label: 'Database',    href: '/attendance',   icon: Database,        group: 'Monitor' },
  { label: 'Alerts',      href: '/alerts',       icon: Bell,            group: 'Monitor' },
  { label: 'Analytics',   href: '/analytics',    icon: BarChart3,       group: 'Monitor' },
  { label: 'Camera health', href: '/camera-health', icon: Activity,     group: 'Monitor' },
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
    // bell = everything waiting on the admin: Unknowns to identify + R-20 approvals + Request-access sign-ups (S6.4)
    Promise.all(['/api/unknowns?status=pending', '/api/requests?status=pending', '/api/access-requests?status=pending']
      .map((u) => api.get<unknown[]>(u).then((r) => r.data.length).catch(() => 0)))
      .then((n) => setPending(n.reduce((a, b) => a + b, 0)));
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
