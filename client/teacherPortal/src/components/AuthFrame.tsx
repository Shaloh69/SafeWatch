'use client';
/**
 * Split-screen auth frame (form side + red brand panel), shared by Login and Request access.
 * TWIN COMPONENT: identical in adminConsole and teacherPortal (TRACK-RULES §5).
 * Layout after Untitled UI's open-source "login split mockup" / "sign-up split" patterns
 * (TRACK-RULES §2c); scheme and brand from Figma "Thesis UI" (red, black canvas, Outfit, logo tile).
 */
import Image from 'next/image';
import ThemeToggle from '@/components/ThemeToggle';

export function Wordmark({ className = '' }: { className?: string }) {
  return <span className={`font-sans font-extrabold leading-[0.85] tracking-tight ${className}`}>SAFE<br />WATCH</span>;
}

export default function AuthFrame({ appLabel, panel, children }: { appLabel: string; panel: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="relative min-h-screen bg-canvas text-foreground lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* ---------- Form side ---------- */}
      <section className="relative flex min-h-screen flex-col px-6 sm:px-12 lg:px-16 py-6 lg:py-8">
        {/* Mobile brand band (the brand panel collapses into this) */}
        <div className="lg:hidden -mx-6 sm:-mx-12 -mt-6 mb-8 bg-accent hazard-stripes px-6 sm:px-12 pt-6 pb-8 flex items-center gap-4">
          <Image src="/brand/safewatch-logo.png" alt="" width={64} height={64} className="h-16 w-16 rounded-2xl" />
          <Wordmark className="text-on-accent text-[34px]" />
          <ThemeToggle className="ml-auto border-on-accent/40 text-on-accent hover:bg-on-accent/10 hover:text-on-accent" />
        </div>

        <header className="hidden lg:flex items-center gap-3">
          <Image src="/brand/safewatch-logo.png" alt="" width={44} height={44} className="h-11 w-11 rounded-xl" />
          <Wordmark className="text-[19px]" />
          <span className="ml-3 rounded-full border border-border px-3 py-1 text-xs font-medium text-foreground-muted">{appLabel}</span>
          <ThemeToggle className="ml-auto" />
        </header>

        <main className="flex flex-1 items-center">
          <div className="w-full max-w-[420px] mx-auto lg:mx-0 lg:ml-[8%] animate-[sw-rise_420ms_ease-out_both]">{children}</div>
        </main>

        <footer className="text-xs text-foreground-muted">SafeWatch · Attendance and PPE monitoring</footer>
      </section>

      {/* ---------- Brand panel (desktop) ---------- */}
      <aside className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-accent hazard-stripes text-on-accent p-14" aria-hidden>
        <Wordmark className="pointer-events-none absolute -bottom-10 -left-4 text-[220px] text-on-accent/[0.09] select-none" />
        {panel}
      </aside>
    </div>
  );
}
