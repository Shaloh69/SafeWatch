'use client';
/**
 * Light/dark toggle (S6.1, DESIGN_AND_HOSTING §3.8). TWIN COMPONENT: identical in both apps.
 * The stored choice is applied before first paint by the inline script in app/layout.tsx
 * (THEME_BOOT_SCRIPT), so there is no flash of the wrong theme.
 */
import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export const THEME_KEY = 'sw-theme';
export const THEME_BOOT_SCRIPT =
  `try{var t=localStorage.getItem('${THEME_KEY}');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}`;

export default function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  useEffect(() => {
    setTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
  }, []);

  function toggle() {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* storage blocked: session-only */ }
    setTheme(next);
  }

  const Icon = theme === 'dark' ? Sun : Moon;
  return (
    <button type="button" onClick={toggle}
      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-foreground-muted hover:text-foreground hover:bg-surface-raised transition-colors ${className}`}>
      <Icon className="h-4 w-4" aria-hidden />
    </button>
  );
}
