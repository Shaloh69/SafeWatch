'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import Cookies from 'js-cookie';
import CommandPalette from './CommandPalette';
import useRealtimeAlerts from './useRealtimeAlerts';

const NAV = [
  { label: 'Dashboard',    href: '/dashboard' },
  { label: 'My Schedule',  href: '/schedule' },
  { label: 'Students',     href: '/students' },
  { label: 'Unknowns',     href: '/unknowns' },
  { label: 'Attendance',   href: '/attendance' },
  { label: 'Live Cameras', href: '/live-cameras' },
];

// Persistent shell (SAFEWATCH_DESIGN_AND_HOSTING.md §3.2, §5 step 4) — lives
// in (dashboard)/layout.tsx so it doesn't remount/flicker on navigation.
// Teacher Portal mood: lighter chrome, more prominent live-alert surface
// (§1) — the pending-unknowns count follows the teacher to every page via
// the persistent nav badge below, not just the dashboard's alert banner.
export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const pendingUnknowns = useRealtimeAlerts();
  const [collapsed, setCollapsed] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  // See adminConsole's DashboardShell for why this reads the cookie in an
  // effect rather than during render (a real hydration-mismatch bug, not
  // just style -- surfaced as Next.js's dev-mode "1 Issue" badge).
  const [userName, setUserName] = useState('Teacher');
  useEffect(() => {
    try {
      const raw = Cookies.get('user');
      if (raw) setUserName(JSON.parse(raw).name ?? 'Teacher');
    } catch { /* malformed/missing cookie -- keep the default label */ }
  }, []);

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
            const showBadge = item.href === '/unknowns' && pendingUnknowns > 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors ${
                  active
                    ? 'bg-accent-500/15 text-accent-400 font-medium'
                    : 'text-foreground-muted hover:bg-white/5 hover:text-foreground'
                }`}
                title={collapsed ? item.label : undefined}
              >
                <span>{collapsed ? item.label.charAt(0) : item.label}</span>
                {showBadge && (
                  <span className="bg-accent-500 text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-1">
                    {pendingUnknowns}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* pb-10: clears space for Next.js's dev-mode indicator, which
            renders fixed in this exact bottom-left corner and otherwise
            overlaps/truncates "Collapse" and the search hint below. */}
        <div className="p-2 pb-10 border-t border-canvas-border space-y-1">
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
