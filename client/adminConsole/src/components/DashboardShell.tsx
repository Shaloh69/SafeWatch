'use client';
import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import Cookies from 'js-cookie';
import CommandPalette from './CommandPalette';
import useRealtimeToasts from './useRealtimeToasts';

const NAV = [
  { label: 'Dashboard',    href: '/dashboard' },
  { label: 'Schedules',    href: '/schedules' },
  { label: 'Teachers',     href: '/teachers' },
  { label: 'Cameras',      href: '/cameras' },
  { label: 'Students',     href: '/students' },
  { label: 'Attendance',   href: '/attendance' },
  { label: 'Live Cameras', href: '/live-cameras' },
];

// Persistent shell (SAFEWATCH_DESIGN_AND_HOSTING.md §3.2, §5 step 4) — lives
// in (dashboard)/layout.tsx so it doesn't remount/flicker on navigation
// between pages, which is exactly what a layout (vs. each page rendering its
// own copy) is for. Admin Console mood: denser, calmer motion, "a back-office
// tool used in short focused sessions" (§1) — one Socket.IO connection here
// (via useRealtimeToasts) covers every page, but unlike the Teacher Portal
// shell there's no persistent live-alert badge in the nav itself.
export default function DashboardShell({ children }: { children: React.ReactNode }) {
  useRealtimeToasts();
  const [collapsed, setCollapsed] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  let userName = 'Admin';
  try {
    const raw = Cookies.get('user');
    if (raw) userName = JSON.parse(raw).name ?? userName;
  } catch { /* malformed/missing cookie -- fall back to default label */ }

  function logout() {
    Cookies.remove('token');
    Cookies.remove('user');
    router.push('/login');
  }

  return (
    <div className="min-h-screen bg-canvas text-foreground flex">
      <CommandPalette />

      <aside className={`${collapsed ? 'w-16' : 'w-56'} shrink-0 bg-canvas-raised border-r border-canvas-border flex flex-col transition-[width] duration-150`}>
        <div className="h-14 flex items-center px-4 border-b border-canvas-border">
          {!collapsed && <span className="font-bold text-foreground">SafeWatch</span>}
        </div>

        <nav className="flex-1 py-3 space-y-0.5 px-2">
          {NAV.map(item => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`block px-3 py-2 rounded-lg text-sm transition-colors ${
                  active
                    ? 'bg-accent-500/15 text-accent-400 font-medium'
                    : 'text-foreground-muted hover:bg-white/5 hover:text-foreground'
                }`}
                title={collapsed ? item.label : undefined}
              >
                {collapsed ? item.label.charAt(0) : item.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-2 border-t border-canvas-border space-y-1">
          {!collapsed && (
            <div className="px-3 py-1 text-xs text-foreground-muted">
              {userName} · <button onClick={logout} className="hover:text-accent-400 underline underline-offset-2">Sign out</button>
            </div>
          )}
          <button
            onClick={() => setCollapsed(c => !c)}
            className="w-full text-left px-3 py-1.5 text-xs text-foreground-muted hover:text-foreground rounded-lg hover:bg-white/5"
          >
            {collapsed ? '»' : '« Collapse'}
          </button>
          {!collapsed && (
            <p className="px-3 text-[11px] text-foreground-muted/70">Press ⌘K to search</p>
          )}
        </div>
      </aside>

      <main className="flex-1 min-w-0 overflow-y-auto">
        {children}
      </main>
    </div>
  );
}
