'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';

const PAGES = [
  { label: 'Dashboard',     href: '/dashboard' },
  { label: 'Schedules',     href: '/schedules' },
  { label: 'Instructors',   href: '/teachers' },
  { label: 'Cameras',       href: '/cameras' },
  { label: 'Students',      href: '/students' },
  { label: 'Database',      href: '/attendance' },
  { label: 'Alerts',        href: '/alerts' },
  { label: 'Settings',      href: '/settings' },
  { label: 'Replays',       href: '/live-cameras' },
];

// Cmd+K (Mac) / Ctrl+K (Windows/Linux) quick navigation — the
// Kiranism-starter-derived pattern the design doc names
// (SAFEWATCH_DESIGN_AND_HOSTING.md §2). Built on cmdk directly (the same
// headless primitive that ecosystem's own command palettes use) rather than
// through shadcn's CLI, which currently targets Tailwind v4 and breaks this
// project's v3 build (confirmed while building the login screens).
export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const router = useRouter();

  useEffect(() => {
    function down(e: KeyboardEvent) {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(o => !o);
      }
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, []);

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/60" onClick={() => setOpen(false)}>
      <div onClick={e => e.stopPropagation()} className="w-full max-w-lg">
        <Command
          label="Command Menu"
          className="bg-surface-raised border border-border rounded-xl shadow-2xl overflow-hidden"
        >
          <Command.Input
            autoFocus
            placeholder="Jump to a page…"
            className="w-full bg-transparent px-4 py-3 text-sm text-foreground placeholder:text-foreground-muted outline-none border-b border-border"
          />
          <Command.List className="max-h-80 overflow-y-auto p-2">
            <Command.Empty className="px-3 py-6 text-center text-sm text-foreground-muted">
              No pages match.
            </Command.Empty>
            {PAGES.map(p => (
              <Command.Item
                key={p.href}
                onSelect={() => go(p.href)}
                className="px-3 py-2 rounded text-sm text-foreground cursor-pointer data-[selected=true]:bg-accent/20 data-[selected=true]:text-accent"
              >
                {p.label}
              </Command.Item>
            ))}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
