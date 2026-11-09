'use client';
/**
 * Login screen. TWIN COMPONENT: identical in adminConsole and teacherPortal (TRACK-RULES §5);
 * each app passes its label and endpoint.
 *
 * Scheme and brand: Figma "Thesis UI" (red #ff3030, black canvas, Outfit/Poppins, the logo
 * tile, and the splash in Desktop 2→4 / iPhone 16 1→2).
 * Layout: split-screen auth with a brand panel and product preview, after Untitled UI's
 * open-source "login split mockup" pattern (TRACK-RULES §2c: Figma's own card was too plain).
 * The preview card reuses Figma's Database states (full PPE / Unknown / lacking PPE) with
 * fixture names only (P1).
 *
 * R-19: accounts are admin-provisioned, so there is no sign-up link, only a note.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import axios from 'axios';
import Cookies from 'js-cookie';
import { toast } from 'sonner';
import {
  AlertTriangle, ArrowRight, CheckCircle2, Eye, EyeOff, HelpCircle, Lock, Mail,
  PlayCircle, ScanFace, ShieldCheck, User, WifiOff,
} from 'lucide-react';
import ThemeToggle from '@/components/ThemeToggle';

type FormState = 'idle' | 'submitting' | 'error' | 'offline' | 'locked' | 'success';
type Phase = 'logo' | 'wordmark' | 'done';
const SPLASH_KEY = 'sw-splash-seen';

function Wordmark({ className = '' }: { className?: string }) {
  return <span className={`font-sans font-extrabold leading-[0.85] tracking-tight ${className}`}>SAFE<br />WATCH</span>;
}

export default function LoginScreen({ appLabel, loginPath }: { appLabel: string; loginPath: string }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [capsOn, setCapsOn] = useState(false);
  const [state, setState] = useState<FormState>('idle');
  const [lockMin, setLockMin] = useState(0); // S-5: minutes until sign-in is allowed again
  const [phase, setPhase] = useState<Phase>('done'); // server render: no splash (no-JS safe)

  useEffect(() => {
    let seen = true;
    try { seen = sessionStorage.getItem(SPLASH_KEY) === '1'; sessionStorage.setItem(SPLASH_KEY, '1'); } catch { /* skip */ }
    if (seen || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setPhase('logo');
    const t1 = setTimeout(() => setPhase('wordmark'), 550);
    const t2 = setTimeout(() => setPhase('done'), 1500);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setState('submitting');
    try {
      const { data } = await axios.post(`${process.env.NEXT_PUBLIC_API_URL}${loginPath}`, { email, password });
      Cookies.set('token', data.token, { expires: 1 });
      Cookies.set('user', JSON.stringify(data.user), { expires: 1 });
      setState('success');
      setTimeout(() => router.push('/dashboard'), 400);
    } catch (err) {
      const offline = axios.isAxiosError(err) && !err.response;
      if (axios.isAxiosError(err) && err.response?.status === 429) {
        // S-5: the server throttles repeated failures; say so instead of "wrong password"
        setLockMin(Math.max(1, Math.ceil(Number(err.response.data?.retry_after_s ?? err.response.headers['retry-after'] ?? 60) / 60)));
        setState('locked');
        toast.error('Too many failed attempts');
        return;
      }
      setState(offline ? 'offline' : 'error');
      toast.error(offline ? 'Cannot reach the server' : 'Invalid email or password');
    }
  }

  const busy = state === 'submitting' || state === 'success';
  const capsCheck = (e: React.KeyboardEvent) => setCapsOn(e.getModifierState?.('CapsLock') ?? false);
  const input =
    'w-full h-12 rounded-lg bg-surface border border-border pl-11 pr-4 text-[15px] text-foreground ' +
    'placeholder:text-foreground-muted/70 transition-colors hover:border-foreground-muted/50 ' +
    'focus:outline-none focus:border-accent focus:ring-4 focus:ring-accent/20 disabled:opacity-60';

  return (
    <div className="relative min-h-screen bg-canvas text-foreground lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* Splash (Figma Desktop 3→4): logo, then logo + wordmark, then reveal */}
      {phase !== 'done' && (
        <div className="fixed inset-0 z-50 bg-accent flex flex-col sm:flex-row items-center justify-center gap-6 sm:gap-8" aria-hidden>
          <Image src="/brand/safewatch-logo.png" alt="" width={170} height={170} priority
            className="w-[120px] h-[120px] sm:w-[170px] sm:h-[170px] animate-[sw-pop_450ms_cubic-bezier(.2,1.4,.4,1)_both]" />
          {phase === 'wordmark' && <Wordmark className="text-on-accent text-[64px] sm:text-[120px] text-center sm:text-left animate-[sw-slide_400ms_ease-out_both]" />}
        </div>
      )}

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
          <div className="w-full max-w-[420px] mx-auto lg:mx-0 lg:ml-[8%] animate-[sw-rise_420ms_ease-out_both]">
            <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-accent">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />{appLabel}
            </p>
            <h1 className="mt-3 text-[40px] sm:text-[46px] font-extrabold leading-[1.05] tracking-tight">Welcome back</h1>
            <p className="mt-3 text-[15px] text-foreground-muted">Log in to review attendance, PPE compliance and replays for the workshop.</p>

            <form onSubmit={handleSubmit} className="mt-8 space-y-5">
              <div>
                <label htmlFor="email" className="mb-2 block text-sm font-medium">Email</label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-foreground-muted" aria-hidden />
                  <input id="email" type="email" autoComplete="username" required placeholder="you@school.edu.ph"
                    value={email} disabled={busy} onChange={(e) => setEmail(e.target.value)} className={input} />
                </div>
              </div>
              <div>
                <label htmlFor="password" className="mb-2 block text-sm font-medium">Password</label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-foreground-muted" aria-hidden />
                  <input id="password" type={showPw ? 'text' : 'password'} autoComplete="current-password" required
                    placeholder="Your password" value={password} disabled={busy}
                    onChange={(e) => setPassword(e.target.value)} onKeyUp={capsCheck} onKeyDown={capsCheck}
                    className={`${input} pr-12`} />
                  <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-md text-foreground-muted hover:text-foreground hover:bg-surface-raised">
                    {showPw ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
                  </button>
                </div>
                {capsOn && <p className="mt-2 text-xs font-medium text-pending">Caps Lock is on</p>}
              </div>

              <div aria-live="polite">
                {(state === 'error' || state === 'offline' || state === 'locked') && (
                  <div role="alert" className="flex items-start gap-3 rounded-lg border border-violation/40 bg-violation/10 px-4 py-3 text-sm">
                    {state === 'offline'
                      ? <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-violation" aria-hidden />
                      : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-violation" aria-hidden />}
                    <span>{state === 'offline'
                      ? 'Cannot reach the server. Check the connection and try again.'
                      : state === 'locked'
                        ? `Too many failed sign-in attempts. For your account's safety, try again in ${lockMin} minute${lockMin === 1 ? '' : 's'}.`
                        : 'That email and password don’t match an account.'}</span>
                  </div>
                )}
              </div>

              <button type="submit" disabled={busy}
                className="group w-full h-12 rounded-lg bg-accent text-on-accent text-base font-semibold shadow-[0_8px_24px_-8px_rgb(var(--accent-rgb)/0.6)] hover:bg-accent-hover focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/30 disabled:opacity-70 inline-flex items-center justify-center gap-2 transition-colors">
                {state === 'submitting' && <span className="h-5 w-5 rounded-full border-2 border-on-accent/40 border-t-on-accent animate-spin" aria-hidden />}
                {state === 'success' ? 'Signed in' : state === 'submitting' ? 'Logging in…' : 'Log in'}
                {state === 'success' ? <CheckCircle2 className="h-5 w-5" aria-hidden />
                  : state !== 'submitting' && <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-0.5" aria-hidden />}
              </button>
            </form>

            <p className="mt-8 border-t border-border pt-6 text-sm text-foreground-muted">
              No account yet? Accounts are created by the SafeWatch administrator.
            </p>
          </div>
        </main>

        <footer className="text-xs text-foreground-muted">SafeWatch · Attendance and PPE monitoring</footer>
      </section>

      {/* ---------- Brand panel (desktop) ---------- */}
      <aside className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-accent hazard-stripes text-on-accent p-14" aria-hidden>
        <Wordmark className="pointer-events-none absolute -bottom-10 -left-4 text-[220px] text-on-accent/[0.09] select-none" />

        <div className="relative max-w-[520px]">
          <h2 className="text-[52px] font-extrabold leading-[1.02] tracking-tight">Every walk-by,<br />checked.</h2>
          <p className="mt-4 text-[17px] text-on-accent/85">
            Attendance and PPE compliance from the workshop camera, reviewed as annotated replays after class.
          </p>
        </div>

        {/* Product preview: Figma Database states, fixture names only */}
        <div className="relative mx-auto w-full max-w-[460px] pin-dark rotate-[-2deg] rounded-2xl bg-canvas p-5 text-foreground shadow-[0_30px_60px_-20px_rgb(var(--shadow-rgb)/0.55)] ring-1 ring-border">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[15px] font-semibold">Welding Fundamentals</p>
              <p className="text-xs text-foreground-muted">Mon · 7:30–9:00 AM · CAM 1</p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-violation/15 px-2.5 py-1 text-[11px] font-semibold text-violation">
              <PlayCircle className="h-3.5 w-3.5" /> 14 replays
            </span>
          </div>
          <ul className="mt-4 space-y-2">
            {[
              { name: 'Test Student A', note: 'Has full PPE', Icon: CheckCircle2, tone: 'text-compliant' },
              { name: 'Unknown student', note: 'Identify this student', Icon: HelpCircle, tone: 'text-pending' },
              { name: 'Test Student F', note: 'Lacking eye shield', Icon: AlertTriangle, tone: 'text-violation' },
            ].map(({ name, note, Icon, tone }) => (
              <li key={name} className="flex items-center gap-3 rounded-[10px] bg-surface-raised px-3 py-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-foreground text-canvas"><User className="h-4 w-4" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{name}</span>
                  <span className="block truncate text-xs text-foreground-muted">{note}</span>
                </span>
                <Icon className={`h-5 w-5 ${tone}`} />
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2 text-[11px] font-medium">
            {[['Coverall', true], ['Eye shield', false], ['Steel-toe', true]].map(([label, ok]) => (
              <span key={label as string} className={`rounded-full px-2.5 py-1 ${ok ? 'bg-compliant/15 text-compliant' : 'bg-violation/15 text-violation'}`}>
                {ok ? '✓' : '✗'} {label as string}
              </span>
            ))}
          </div>
        </div>

        <ul className="relative grid grid-cols-3 gap-6 text-sm">
          {[
            { Icon: ScanFace, t: 'Attendance from a walk-past' },
            { Icon: ShieldCheck, t: 'Coverall, eye shield and steel-toe checks' },
            { Icon: PlayCircle, t: 'Annotated replays per class' },
          ].map(({ Icon, t }) => (
            <li key={t} className="flex flex-col gap-2">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-on-accent/15"><Icon className="h-5 w-5" /></span>
              <span className="font-medium leading-snug">{t}</span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
