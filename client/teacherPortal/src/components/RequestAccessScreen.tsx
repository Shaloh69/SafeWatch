'use client';
/**
 * Request access (S6.4, R-19 amended 2026-11-09): a would-be instructor asks for an account; an
 * administrator approves it in the Admin Console (Alerts → approvals) and only then does the
 * account exist. Public page, Teacher Portal only (admins are never self-requested).
 *
 * Layout: the shared split `AuthFrame`, after Untitled UI's "sign-up split" pattern with a
 * requirement checklist and a steps panel (TRACK-RULES §2c). Scheme from Figma; Figma's own
 * sign-up frames were unstyled drafts (FIGMA-INVENTORY).
 *
 * Talks to the live API only: GET /api/access-requests/departments, POST /api/access-requests.
 * The API answers every accepted submission with the same message (no account enumeration), so
 * the success state never claims "request created", only what happens next.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import axios from 'axios';
import {
  AlertTriangle, ArrowLeft, ArrowRight, Building2, CheckCircle2, ChevronDown, Circle, Eye, EyeOff, Lock, Mail, MailCheck,
  ShieldCheck, User, UserPlus, WifiOff,
} from 'lucide-react';
import AuthFrame from '@/components/AuthFrame';

type Dept = { id: number; name: string };
type FormState = 'idle' | 'submitting' | 'error' | 'success';
const API = process.env.NEXT_PUBLIC_API_URL;

export default function RequestAccessScreen() {
  const [depts, setDepts] = useState<Dept[] | null>(null);
  const [deptErr, setDeptErr] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [dept, setDept] = useState('');
  const [password, setPassword] = useState('');
  const [website, setWebsite] = useState(''); // honeypot: humans never see or fill it
  const [showPw, setShowPw] = useState(false);
  const [state, setState] = useState<FormState>('idle');
  const [error, setError] = useState<{ kind: 'offline' | 'limit' | 'other'; msg: string } | null>(null);
  const [received, setReceived] = useState('');

  useEffect(() => {
    axios.get<Dept[]>(`${API}/api/access-requests/departments`)
      .then(({ data }) => setDepts(data))
      .catch(() => { setDepts([]); setDeptErr(true); });
  }, []);

  const longEnough = password.length >= 8;
  const busy = state === 'submitting';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!longEnough) { setState('error'); setError({ kind: 'other', msg: 'Password must be at least 8 characters.' }); return; }
    setState('submitting'); setError(null);
    try {
      const { data } = await axios.post(`${API}/api/access-requests`, {
        name: name.trim(), email: email.trim(), password, department_id: dept ? Number(dept) : undefined, website,
      });
      setReceived(data?.message ?? '');
      setState('success');
    } catch (err) {
      setState('error');
      if (axios.isAxiosError(err) && !err.response) setError({ kind: 'offline', msg: 'Cannot reach the server. Check the connection and try again.' });
      else if (axios.isAxiosError(err) && err.response?.status === 429) setError({ kind: 'limit', msg: 'Too many requests from this network. Please try again in an hour.' });
      else setError({ kind: 'other', msg: (axios.isAxiosError(err) && err.response?.data?.error) || 'Something went wrong. Please try again.' });
    }
  }

  const input =
    'w-full h-12 rounded-lg bg-surface border border-border pl-11 pr-4 text-[15px] text-foreground ' +
    'placeholder:text-foreground-muted/70 transition-colors hover:border-foreground-muted/50 ' +
    'focus:outline-none focus:border-accent focus:ring-4 focus:ring-accent/20 disabled:opacity-60';

  return (
    <AuthFrame appLabel="Instructor Portal" panel={<StepsPanel done={state === 'success'} />}>
      {state === 'success' ? (
        <div role="status">
          <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-compliant/15 text-compliant"><MailCheck className="h-7 w-7" /></span>
          <h1 className="mt-6 text-[36px] sm:text-[40px] font-extrabold leading-[1.05] tracking-tight">Request sent</h1>
          <p className="mt-3 text-[15px] text-foreground-muted">{received}</p>
          <ol className="mt-6 space-y-3 rounded-xl border border-border bg-surface p-4 text-sm">
            <li className="flex gap-3"><CheckCircle2 className="h-5 w-5 shrink-0 text-compliant" /><span><b>Sent.</b> Your name, email and department are with the administrator.</span></li>
            <li className="flex gap-3"><Circle className="h-5 w-5 shrink-0 text-foreground-muted" /><span><b>Review.</b> The administrator checks that you teach in the workshop.</span></li>
            <li className="flex gap-3"><Circle className="h-5 w-5 shrink-0 text-foreground-muted" /><span><b>Log in</b> with <span className="font-mono">{email.trim()}</span> and the password you just chose.</span></li>
          </ol>
          <Link href="/login" className="mt-8 inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-border bg-surface text-base font-semibold hover:bg-surface-raised">
            <ArrowLeft className="h-5 w-5" /> Back to log in
          </Link>
        </div>
      ) : (
        <>
          <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-accent">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />Instructor Portal
          </p>
          <h1 className="mt-3 text-[36px] sm:text-[42px] font-extrabold leading-[1.05] tracking-tight">Request access</h1>
          <p className="mt-3 text-[15px] text-foreground-muted">For workshop instructors. An administrator reviews every request before the account exists.</p>

          <form onSubmit={submit} className="mt-7 space-y-4" noValidate={false}>
            <Field id="name" label="Full name" Icon={User}>
              <input id="name" required minLength={2} maxLength={150} autoComplete="name" placeholder="As it appears on your faculty ID"
                value={name} disabled={busy} onChange={(e) => setName(e.target.value)} className={input} />
            </Field>
            <Field id="email" label="School email" Icon={Mail}>
              <input id="email" type="email" required maxLength={255} autoComplete="email" placeholder="you@school.edu.ph"
                value={email} disabled={busy} onChange={(e) => setEmail(e.target.value)} className={input} />
            </Field>
            <Field id="dept" label="Department" Icon={Building2}>
              <select id="dept" required={!deptErr} value={dept} disabled={busy || depts === null} onChange={(e) => setDept(e.target.value)}
                className={`${input} appearance-none ${dept ? '' : 'text-foreground-muted/70'}`}>
                <option value="">{depts === null ? 'Loading departments…' : deptErr ? 'Departments unavailable (optional)' : 'Choose your department'}</option>
                {(depts ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-foreground-muted" aria-hidden />
            </Field>
            <Field id="password" label="Choose a password" Icon={Lock}>
              <input id="password" type={showPw ? 'text' : 'password'} required minLength={8} maxLength={128} autoComplete="new-password"
                placeholder="At least 8 characters" value={password} disabled={busy} onChange={(e) => setPassword(e.target.value)} className={`${input} pr-12`} />
              <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-md text-foreground-muted hover:text-foreground hover:bg-surface-raised">
                {showPw ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
              </button>
            </Field>
            <p className={`-mt-1 flex items-center gap-2 text-xs font-medium ${longEnough ? 'text-compliant' : 'text-foreground-muted'}`}>
              {longEnough ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />} At least 8 characters. You&apos;ll log in with it once approved.
            </p>

            {/* honeypot: off-screen, unfocusable, unlabelled for people; bots fill every field */}
            <div className="absolute -left-[9999px] h-0 w-0 overflow-hidden" aria-hidden>
              <label htmlFor="website">Website</label>
              <input id="website" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
            </div>

            <div aria-live="polite">
              {state === 'error' && error && (
                <div role="alert" className="flex items-start gap-3 rounded-lg border border-violation/40 bg-violation/10 px-4 py-3 text-sm">
                  {error.kind === 'offline' ? <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-violation" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-violation" />}
                  <span>{error.msg}</span>
                </div>
              )}
            </div>

            <button type="submit" disabled={busy}
              className="group w-full h-12 rounded-lg bg-accent text-on-accent text-base font-semibold shadow-[0_8px_24px_-8px_rgb(var(--accent-rgb)/0.6)] hover:bg-accent-hover focus:outline-none focus-visible:ring-4 focus-visible:ring-accent/30 disabled:opacity-70 inline-flex items-center justify-center gap-2 transition-colors">
              {busy ? <span className="h-5 w-5 rounded-full border-2 border-on-accent/40 border-t-on-accent animate-spin" aria-hidden /> : <UserPlus className="h-5 w-5" aria-hidden />}
              {busy ? 'Sending…' : 'Send request'}
            </button>
          </form>

          <p className="mt-7 border-t border-border pt-5 text-sm text-foreground-muted">
            Already have an account? <Link href="/login" className="font-semibold text-foreground underline decoration-accent decoration-2 underline-offset-4 hover:text-accent">Log in</Link>
          </p>
        </>
      )}
    </AuthFrame>
  );
}

function Field({ id, label, Icon, children }: { id: string; label: string; Icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
      <div className="relative">
        <Icon className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-foreground-muted" aria-hidden />
        {children}
      </div>
    </div>
  );
}

/** Brand panel: how access works, as a vertical stepper (sign-up-split-with-steps pattern). */
function StepsPanel({ done }: { done: boolean }) {
  const steps = [
    { Icon: UserPlus, t: 'Send your request', d: 'Name, school email, department and the password you want.' },
    { Icon: ShieldCheck, t: 'An administrator reviews it', d: 'Only workshop instructors get an account. Students never log in.' },
    { Icon: ArrowRight, t: 'Log in to the Instructor Portal', d: 'See your classes, identify unknown students, and review replays.' },
  ];
  return (
    <>
      <div className="relative max-w-[520px]">
        <h2 className="text-[52px] font-extrabold leading-[1.02] tracking-tight">Join your<br />workshop.</h2>
        <p className="mt-4 text-[17px] text-on-accent/85">Instructor accounts are approved by the SafeWatch administrator, so student footage stays with the people who teach them.</p>
      </div>
      <div className="relative mx-auto w-full max-w-[480px] rounded-2xl bg-on-accent/10 p-7 ring-1 ring-on-accent/25 backdrop-blur-sm shadow-[0_30px_60px_-24px_rgb(var(--shadow-rgb)/0.45)]">
      <p className="mb-5 text-xs font-semibold uppercase tracking-[0.18em] text-on-accent/80">How access works</p>
      <ol>
        {steps.map(({ Icon, t, d }, i) => {
          const active = done ? i === 1 : i === 0;
          const complete = done && i === 0;
          return (
            <li key={t} className="relative flex gap-4 pb-8 last:pb-0">
              {i < steps.length - 1 && <span className="absolute left-5 top-11 bottom-1 w-px bg-on-accent/35" />}
              <span className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${complete ? 'bg-on-accent text-accent' : active ? 'bg-on-accent/25 ring-2 ring-on-accent' : 'bg-on-accent/15'}`}>
                {complete ? <CheckCircle2 className="h-5 w-5" /> : <Icon className="h-5 w-5" />}
              </span>
              <span className="pt-1">
                <span className="block text-[17px] font-semibold">{t}</span>
                <span className="mt-1 block text-sm text-on-accent/80">{d}</span>
              </span>
            </li>
          );
        })}
      </ol>
      </div>
      <p className="relative text-sm text-on-accent/80">Students appear in replays only. They never get logins.</p>
    </>
  );
}
