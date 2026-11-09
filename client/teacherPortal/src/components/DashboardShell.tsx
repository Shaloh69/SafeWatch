'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Cookies from 'js-cookie';
import { BarChart3, Bell, Settings, Database, GraduationCap, HelpCircle, LayoutDashboard, PlayCircle, UserRound } from 'lucide-react';
import CommandPalette from './CommandPalette';
import ShellFrame, { type NavItem } from './ShellFrame';
import useRealtimeAlerts from './useRealtimeAlerts';

// Persistent shell: mounted once in (dashboard)/layout.tsx. The look lives in the ShellFrame
// twin. Teacher-specific: the live pending-unknowns count rides on the nav badge and the bell.
export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const pendingUnknowns = useRealtimeAlerts();
  const router = useRouter();
  const [user, setUser] = useState({ name: 'Instructor', email: '' });

  useEffect(() => {
    try {
      const raw = Cookies.get('user');
      if (raw) { const u = JSON.parse(raw); setUser({ name: u.name ?? 'Instructor', email: u.email ?? '' }); }
    } catch { /* malformed cookie: keep defaults */ }
  }, []);

  function logout() {
    Cookies.remove('token');
    Cookies.remove('user');
    router.push('/login');
  }

  // Figma "Instructor Dashboard" nav order; Camera → Replays (R-18).
  const nav: NavItem[] = [
    { label: 'Dashboard', href: '/dashboard',    icon: LayoutDashboard, group: 'Monitor' },
    { label: 'Unknowns',  href: '/unknowns',     icon: HelpCircle, badge: pendingUnknowns, group: 'Monitor' },
    { label: 'Replays',   href: '/replays', icon: PlayCircle,      group: 'Monitor' },
    { label: 'Database',  href: '/attendance',   icon: Database,        group: 'Monitor' },
    { label: 'Alerts',    href: '/alerts',       icon: Bell,            group: 'Monitor' },
    { label: 'Analytics', href: '/analytics',    icon: BarChart3,       group: 'Monitor' },
    { label: 'Schedules', href: '/schedule',     icon: GraduationCap,   group: 'My classes' },
    { label: 'Students',  href: '/students',     icon: UserRound,       group: 'My classes' },
    { label: 'Settings',  href: '/settings',     icon: Settings,        group: 'My classes' },
  ];

  return (
    <>
      <CommandPalette />
      <ShellFrame nav={nav} appLabel="Instructor Portal" roleLabel="Instructor" userName={user.name} userEmail={user.email}
        bellCount={pendingUnknowns} bellHref="/alerts" onLogout={logout}>
        {children}
      </ShellFrame>
    </>
  );
}
