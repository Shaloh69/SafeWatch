'use client';
/**
 * App frame. Layout after shadcn's open-source "dashboard-01" block (grouped sidebar + site
 * header) and SOC console templates (TRACK-RULES §2c: Figma layouts are re-laid out; Figma
 * supplies the red/black scheme, logo, fonts and the page list).
 * TWIN COMPONENT: identical in both apps; each app's DashboardShell passes nav/role/counts.
 * Kept from the old shell (TRACK-RULES §1): mounted once in (dashboard)/layout.tsx, collapse, ⌘K.
 * Avatars are initials, never photos (P1).
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import type { LucideIcon } from 'lucide-react';
import { Bell, ChevronsLeft, ChevronsRight, LogOut, Menu, Search, X } from 'lucide-react';
import ThemeToggle from '@/components/ThemeToggle';

export interface NavItem { label: string; href: string; icon: LucideIcon; badge?: number; group: string }

interface Props {
  nav: NavItem[];
  appLabel: string;
  roleLabel: string;
  userName: string;
  userEmail: string;
  bellCount?: number;
  bellHref?: string;
  onLogout: () => void;
  children: React.ReactNode;
}

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + '/');
}
function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
}
function openPalette() {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
}

function Brand({ collapsed, appLabel }: { collapsed: boolean; appLabel: string }) {
  return (
    <div className={`flex items-center gap-3 ${collapsed ? 'justify-center' : ''}`}>
      <Image src="/brand/safewatch-logo.png" alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-xl" priority />
      {!collapsed && (
        <span className="min-w-0 leading-none">
          <span className="block text-[17px] font-extrabold tracking-tight">SAFE WATCH</span>
          <span className="mt-1 block truncate text-[11px] font-medium uppercase tracking-[0.14em] text-foreground-muted">{appLabel}</span>
        </span>
      )}
    </div>
  );
}

function NavGroups({ nav, pathname, collapsed }: { nav: NavItem[]; pathname: string; collapsed: boolean }) {
  const groups = [...new Set(nav.map((n) => n.group))];
  return (
    <nav className="flex-1 overflow-y-auto px-3 py-2" aria-label="Main">
      {groups.map((g) => (
        <div key={g} className="mb-4">
          {!collapsed && <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-foreground-muted/80">{g}</p>}
          <ul className="space-y-0.5">
            {nav.filter((n) => n.group === g).map(({ label, href, icon: Icon, badge }) => {
              const active = isActive(pathname, href);
              return (
                <li key={href}>
                  <Link href={href} title={collapsed ? label : undefined} aria-current={active ? 'page' : undefined}
                    className={`group relative flex h-10 items-center gap-3 rounded-lg text-[14.5px] font-medium transition-colors
                      ${collapsed ? 'justify-center' : 'px-3'}
                      ${active ? 'bg-accent/10 text-foreground' : 'text-foreground-muted hover:bg-surface-raised hover:text-foreground'}`}>
                    {active && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-accent" aria-hidden />}
                    <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-accent' : ''}`} aria-hidden />
                    {!collapsed && <span className="truncate">{label}</span>}
                    {!!badge && (
                      <span className={`${collapsed ? 'absolute -right-0.5 -top-0.5' : 'ml-auto'} min-w-[22px] rounded-full bg-accent px-1.5 text-center text-[11px] font-bold leading-5 text-on-accent`}>
                        {badge > 99 ? '99+' : badge}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function UserCard({ roleLabel, userName, userEmail, onLogout, collapsed }: Pick<Props, 'roleLabel' | 'userName' | 'userEmail' | 'onLogout'> & { collapsed: boolean }) {
  return (
    <div className={`m-3 flex items-center gap-3 rounded-xl border border-border bg-surface-raised/60 ${collapsed ? 'flex-col p-2' : 'p-2.5'}`}>
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-on-accent" title={userName}>{initials(userName)}</span>
      {!collapsed && (
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-sm font-semibold">{userName}</span>
          <span className="block truncate text-xs text-foreground-muted">{userEmail || roleLabel}</span>
        </span>
      )}
      <button onClick={onLogout} aria-label="Log out" title="Log out"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-foreground-muted hover:bg-border hover:text-foreground">
        <LogOut className="h-4 w-4" />
      </button>
    </div>
  );
}

export default function ShellFrame({ nav, appLabel, roleLabel, userName, userEmail, bellCount = 0, bellHref, onLogout, children }: Props) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const current = nav.find((n) => isActive(pathname, n.href));

  useEffect(() => { setDrawer(false); }, [pathname]);
  useEffect(() => { try { setCollapsed(localStorage.getItem('sw-nav-collapsed') === '1'); } catch { /* ignore */ } }, []);
  function toggleCollapsed() {
    setCollapsed((c) => { try { localStorage.setItem('sw-nav-collapsed', c ? '0' : '1'); } catch { /* ignore */ } return !c; });
  }

  return (
    <div className="min-h-screen bg-canvas text-foreground lg:flex">
      {/* ---------- Desktop sidebar ---------- */}
      <aside className={`hidden lg:flex ${collapsed ? 'w-[76px]' : 'w-[256px]'} sticky top-0 h-screen shrink-0 flex-col border-r border-border bg-surface transition-[width] duration-200`}>
        <div className={`flex h-16 items-center ${collapsed ? 'justify-center' : 'px-5'}`}><Brand collapsed={collapsed} appLabel={appLabel} /></div>
        <NavGroups nav={nav} pathname={pathname} collapsed={collapsed} />
        <button onClick={toggleCollapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={`mx-3 flex h-8 items-center gap-2 rounded-lg px-3 text-xs text-foreground-muted hover:bg-surface-raised hover:text-foreground ${collapsed ? 'justify-center' : ''}`}>
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Collapse</>}
        </button>
        <UserCard roleLabel={roleLabel} userName={userName} userEmail={userEmail} onLogout={onLogout} collapsed={collapsed} />
      </aside>

      {/* ---------- Phone sheet ---------- */}
      {drawer && (
        <div className="lg:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-[rgb(var(--shadow-rgb)/0.6)]" aria-label="Close menu" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 flex w-[84%] max-w-[320px] flex-col bg-surface shadow-2xl animate-[sw-sheet_220ms_ease-out_both]">
            <div className="flex h-16 items-center justify-between px-5">
              <Brand collapsed={false} appLabel={appLabel} />
              <button onClick={() => setDrawer(false)} aria-label="Close menu" className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-surface-raised"><X className="h-5 w-5" /></button>
            </div>
            <NavGroups nav={nav} pathname={pathname} collapsed={false} />
            <UserCard roleLabel={roleLabel} userName={userName} userEmail={userEmail} onLogout={onLogout} collapsed={false} />
          </div>
        </div>
      )}

      {/* ---------- Content ---------- */}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-canvas/85 px-4 backdrop-blur sm:px-6 lg:px-8">
          <button onClick={() => setDrawer(true)} aria-label="Open menu" className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-surface-raised"><Menu className="h-5 w-5" /></button>
          <Image src="/brand/safewatch-logo.png" alt="" width={32} height={32} className="lg:hidden h-8 w-8 rounded-lg" />
          <nav aria-label="Breadcrumb" className="min-w-0 truncate text-sm">
            <span className="hidden text-foreground-muted sm:inline">{appLabel} / </span>
            <span className="font-semibold">{current?.label ?? 'SafeWatch'}</span>
          </nav>
          <div className="ml-auto flex items-center gap-1.5">
            <button onClick={openPalette} className="hidden md:inline-flex h-9 w-64 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm text-foreground-muted hover:text-foreground">
              <Search className="h-4 w-4" aria-hidden /> Search pages…
              <kbd className="ml-auto rounded border border-border px-1.5 text-[11px]">Ctrl K</kbd>
            </button>
            <button onClick={openPalette} aria-label="Search" className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-surface-raised"><Search className="h-5 w-5" /></button>
            <Link href={bellHref ?? '#'} aria-label={`Alerts${bellCount ? `: ${bellCount} need review` : ''}`}
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-surface-raised">
              <Bell className="h-4 w-4" aria-hidden />
              {bellCount > 0 && <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-accent px-1 text-center text-[10px] font-bold leading-[18px] text-on-accent">{bellCount}</span>}
            </Link>
            <ThemeToggle />
          </div>
        </header>
        <main className="px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
