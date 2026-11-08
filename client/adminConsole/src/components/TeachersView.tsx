'use client';
/**
 * Instructors (admin). Layout after team-directory templates (Untitled UI "team members": search,
 * card grid, profile side panel) per TRACK-RULES §2c. Content from Figma "Admin Teachers":
 * instructor list, profile card, today's activity. Avatars are initials (P1).
 * Data and actions: live APIserver (GET/POST/DELETE /api/teachers, schedules, attendance, requests).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { AlertTriangle, CalendarClock, Hourglass, Mail, Plus, RefreshCw, Search, Trash2, UserPlus, X } from 'lucide-react';
import api from '@/lib/api';
import { errMsg, type AdminRequest } from '@/lib/useDatabaseData';
import { type Attendance, type Schedule, localDate, scheduleStatuses, sessionDay, timeRange, toMin } from '@/lib/format';
import { Skeleton } from '@/components/Skeleton';

interface Teacher { id: number; name: string; email: string; created_at: string }
interface Info { todays: Schedule[]; mine: Schedule[]; week: Schedule[]; present: number; viol: number; pending: AdminRequest[]; live?: Schedule; next?: Schedule }
const clean = (n: string) => n.replace(/^\[FX\]\s*/, '');
const initials = (n: string) => n.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

export default function TeachersView() {
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [requests, setRequests] = useState<(AdminRequest & { requested_by: number })[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const [t, s, a, r] = await Promise.all([
        api.get<Teacher[]>('/api/teachers'), api.get<Schedule[]>('/api/schedules'),
        api.get<Attendance[]>('/api/attendance'), api.get<(AdminRequest & { requested_by: number })[]>('/api/requests?status=pending'),
      ]);
      setTeachers(t.data); setSchedules(s.data); setAttendance(a.data); setRequests(r.data); setState('ready'); setError('');
    } catch (e) { setError(errMsg(e)); setState((x) => (x === 'ready' ? 'ready' : 'error')); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const now = new Date();
  const today = localDate(now);
  const weekEnd = localDate(new Date(now.getTime() + 6 * 86400000));
  const statuses = useMemo(() => scheduleStatuses(schedules.filter((s) => sessionDay(s) === today), now), [schedules, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const info = (t: Teacher): Info => {
    const mine = schedules.filter((s) => s.teacher_id === t.id);
    const todays = mine.filter((s) => sessionDay(s) === today).sort((a, b) => toMin(a.start_time) - toMin(b.start_time));
    const week = mine.filter((s) => sessionDay(s) >= today && sessionDay(s) <= weekEnd);
    const live = todays.find((s) => statuses.get(s.id) === 'active');
    const next = todays.find((s) => statuses.get(s.id) === 'next' || statuses.get(s.id) === 'later');
    const ids = new Set(todays.map((s) => s.id));
    const att = attendance.filter((a) => ids.has(a.schedule_id));
    return { mine, todays, week, live, next, present: new Set(att.map((a) => a.student_id)).size, viol: att.filter((a) => a.ppe_status === 'NON_COMPLIANT').length,
      pending: requests.filter((r) => r.requested_by === t.id) };
  };
  const shown = teachers.filter((t) => !q || `${t.name} ${t.email}`.toLowerCase().includes(q.toLowerCase()));
  const open = teachers.find((t) => t.id === openId) ?? null;
  const loading = state === 'loading';

  return (
    <div className="mx-auto max-w-[1320px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-extrabold tracking-tight">Instructors</h1>
          <p className="mt-1 text-[15px] text-foreground-muted">{loading ? 'Loading…' : `${teachers.length} instructor accounts · ${teachers.filter((t) => info(t).live).length} teaching right now`}</p>
        </div>
        <div className="flex gap-2">
          <label className="relative"><span className="sr-only">Search instructors</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search instructors" className="h-10 w-56 rounded-lg border border-border bg-surface pl-9 pr-3 text-sm focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/20" /></label>
          <button onClick={() => setAdding(true)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover"><UserPlus className="h-4 w-4" /> Add instructor</button>
        </div>
      </div>

      {state === 'error' && (
        <div role="alert" className="mt-5 flex items-center gap-3 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 text-violation" /> {error} Instructors can&apos;t load.
          <button onClick={load} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Retry</button>
        </div>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {loading && [0, 1, 2].map((i) => <Skeleton key={i} className="h-[188px] rounded-2xl" />)}
        {!loading && shown.map((t) => {
          const i = info(t);
          return (
            <button key={t.id} onClick={() => setOpenId(t.id)} className="group rounded-2xl border border-border bg-surface p-5 text-left transition-colors hover:border-foreground-muted/40">
              <div className="flex items-start gap-4">
                <span className="relative inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-accent text-lg font-bold text-on-accent">
                  {initials(t.name)}
                  {i.live && <span className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-compliant ring-4 ring-surface" title="Teaching now" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[17px] font-semibold">{t.name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 truncate text-sm text-foreground-muted"><Mail className="h-3.5 w-3.5 shrink-0" />{t.email}</span>
                </span>
                {i.pending.length > 0 && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-pending/15 px-2 py-1 text-xs font-semibold text-pending"><Hourglass className="h-3 w-3" />{i.pending.length}</span>}
              </div>
              <p className={`mt-4 flex items-center gap-2 rounded-xl px-3 py-2 text-sm ${i.live ? 'bg-compliant/10' : 'bg-canvas'}`}>
                <CalendarClock className={`h-4 w-4 shrink-0 ${i.live ? 'text-compliant' : 'text-foreground-muted'}`} />
                <span className="truncate">{i.live ? <>Teaching <b>{i.live.subject_code ?? clean(i.live.class_name)}</b> until {timeRange(i.live.start_time, i.live.end_time).split('-')[1]}</>
                  : i.next ? <>Next: <b>{i.next.subject_code ?? clean(i.next.class_name)}</b> · {timeRange(i.next.start_time, i.next.end_time)}</> : 'No more classes today'}</span>
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                {[['Today', i.todays.length], ['This week', i.week.length], ['Present today', i.present]].map(([k, v]) => (
                  <div key={k as string} className="rounded-xl border border-border py-2"><p className="text-lg font-bold tabular-nums">{v}</p><p className="text-[11px] text-foreground-muted">{k}</p></div>
                ))}
              </div>
            </button>
          );
        })}
        {!loading && state !== 'error' && shown.length === 0 && (
          <p className="col-span-full rounded-2xl border border-border bg-surface px-5 py-12 text-center text-sm text-foreground-muted">{q ? 'No instructor matches that search.' : 'No instructor accounts yet. Add one to assign classes.'}</p>
        )}
      </div>

      {open && <Profile t={open} info={info(open)} onClose={() => setOpenId(null)} onDeleted={() => { setOpenId(null); load(); }} />}
      {adding && <AddSheet onClose={() => setAdding(false)} onAdded={() => { setAdding(false); load(); }} />}
    </div>
  );
}

function SheetFrame({ title, kicker, onClose, children, footer }: { title: string; kicker: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={title}>
      <button className="absolute inset-0 bg-[rgb(var(--shadow-rgb)/0.55)]" aria-label="Close" onClick={onClose} />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-[460px] flex-col border-l border-border bg-surface shadow-2xl animate-[sw-sheet-r_220ms_ease-out_both]">
        <header className="flex items-start gap-3 border-b border-border p-5">
          <div className="min-w-0 flex-1"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-foreground-muted">{kicker}</p><h2 className="mt-1 truncate text-2xl font-bold">{title}</h2></div>
          <button onClick={onClose} aria-label="Close" className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-surface-raised"><X className="h-5 w-5" /></button>
        </header>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <footer className="border-t border-border p-5">{footer}</footer>}
      </aside>
    </div>
  );
}

function Profile({ t, info: i, onClose, onDeleted }: { t: Teacher; info: Info; onClose: () => void; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState('');
  const upcoming = i.mine.filter((s) => sessionDay(s) > localDate(new Date())).sort((a, b) => (sessionDay(a) + a.start_time).localeCompare(sessionDay(b) + b.start_time)).slice(0, 5);
  async function del() {
    setErr('');
    try { await api.delete(`/api/teachers/${t.id}`); toast.success('Instructor removed'); onDeleted(); }
    catch (e) { setErr(errMsg(e)); setConfirm(false); }
  }
  return (
    <SheetFrame kicker="Instructor" title={t.name} onClose={onClose}
      footer={confirm
        ? <div className="flex gap-2"><button onClick={() => setConfirm(false)} className="h-10 flex-1 rounded-lg border border-border text-sm font-medium">Cancel</button><button onClick={del} className="h-10 flex-1 rounded-lg bg-violation text-sm font-semibold text-on-accent">Remove account</button></div>
        : <button onClick={() => setConfirm(true)} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-violation/50 text-sm font-semibold text-violation hover:bg-violation/10"><Trash2 className="h-4 w-4" /> Remove instructor</button>}>
      <div className="flex items-center gap-4">
        <span className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-accent text-xl font-bold text-on-accent">{initials(t.name)}</span>
        <div className="min-w-0"><p className="truncate text-sm text-foreground-muted">{t.email}</p><p className="text-xs text-foreground-muted">Account since {t.created_at.slice(0, 10)}</p></div>
      </div>
      {err && <p role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-violation/40 bg-violation/10 px-4 py-3 text-sm"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-violation" />{err}</p>}
      {confirm && <p className="mt-4 rounded-lg bg-violation/10 px-4 py-3 text-sm">Removing the account stops this instructor from logging in. Instructors who still have classes can&apos;t be removed.</p>}
      <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
        {[['Classes today', i.todays.length], ['Present today', i.present], ['Violations', i.viol]].map(([k, v]) => (
          <div key={k as string} className="rounded-xl bg-canvas py-3"><dd className={`text-xl font-bold tabular-nums ${k === 'Violations' && v ? 'text-violation' : ''}`}>{v as number}</dd><dt className="text-[11px] text-foreground-muted">{k}</dt></div>
        ))}
      </dl>
      <h3 className="mt-6 text-sm font-semibold">Today&apos;s activity</h3>
      <ol className="mt-2 space-y-2 border-l border-border pl-4">
        {i.todays.map((s) => (
          <li key={s.id} className="relative"><span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ${i.live?.id === s.id ? 'bg-compliant' : 'bg-foreground-muted'}`} />
            <Link href={`/attendance?schedule=${s.id}`} className="block rounded-lg px-2 py-1 hover:bg-surface-raised"><span className="font-medium">{s.subject_code ?? clean(s.class_name)}</span> <span className="text-sm text-foreground-muted">· {timeRange(s.start_time, s.end_time)}</span></Link></li>
        ))}
        {i.todays.length === 0 && <li className="text-sm text-foreground-muted">No classes today.</li>}
      </ol>
      {upcoming.length > 0 && (<>
        <h3 className="mt-6 text-sm font-semibold">Upcoming</h3>
        <ul className="mt-2 space-y-1.5 text-sm">{upcoming.map((s) => <li key={s.id} className="flex justify-between rounded-lg bg-canvas px-3 py-2"><span>{s.subject_code ?? clean(s.class_name)}</span><span className="text-foreground-muted">{sessionDay(s)} · {timeRange(s.start_time, s.end_time)}</span></li>)}</ul>
      </>)}
      {i.pending.length > 0 && (<>
        <h3 className="mt-6 text-sm font-semibold">Waiting for your approval</h3>
        <ul className="mt-2 space-y-1.5 text-sm">{i.pending.map((r) => <li key={r.id} className="flex items-center gap-2 rounded-lg bg-pending/10 px-3 py-2"><Hourglass className="h-4 w-4 text-pending" />{r.type === 'delete_attendance' ? 'Delete a detection' : r.type === 'dismiss_unknown' ? 'Dismiss an unknown face' : 'Add a subject'}{r.reason ? <span className="truncate text-foreground-muted">· {r.reason}</span> : null}</li>)}</ul>
      </>)}
    </SheetFrame>
  );
}

function AddSheet({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const field = 'h-10 w-full rounded-lg border border-border bg-canvas px-3 text-sm focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/20';
  const valid = f.name.trim() && /\S+@\S+\.\S+/.test(f.email) && f.password.length >= 8;
  async function submit() {
    setBusy(true); setErr('');
    try { await api.post('/api/teachers', f); toast.success(`${f.name} can now log in`); onAdded(); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame kicker="New account" title="Add an instructor" onClose={onClose}
      footer={<button disabled={!valid || busy} onClick={submit} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50"><Plus className="h-4 w-4" />{busy ? 'Creating…' : 'Create account'}</button>}>
      <div className="space-y-4">
        <label className="block"><span className="mb-1.5 block text-sm font-medium">Full name</span><input className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Engr. Maria Santos" /></label>
        <label className="block"><span className="mb-1.5 block text-sm font-medium">Email</span><input type="email" className={field} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="name@school.edu.ph" /></label>
        <label className="block"><span className="mb-1.5 block text-sm font-medium">Temporary password</span><input type="text" className={field} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder="At least 8 characters" />
          <span className="mt-1 block text-xs text-foreground-muted">Share it privately; the instructor logs in with it.</span></label>
        {err && <p role="alert" className="flex items-start gap-2 rounded-lg border border-violation/40 bg-violation/10 px-4 py-3 text-sm"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-violation" />{err}</p>}
      </div>
    </SheetFrame>
  );
}
