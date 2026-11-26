'use client';
/**
 * Schedules. Layout after calendar week-view templates (Google Calendar / shadcn calendar blocks):
 * week navigator, department tabs, a day×hour grid with class blocks, a list view grouped by
 * department, a detail sheet and a "New schedule" sheet (TRACK-RULES §2c). Content from Figma
 * "Admin Scheds" / "Instructor Scheds": grouped by department (Mechanical / Marine / Industrial),
 * subject, EDP code, instructor, day, time, status (R-22).
 * TWIN COMPONENT: identical in both apps. Admin creates/deletes and sets each session's class list (R-1);
 * a teacher sees their own, read-only.
 * Data and actions: live APIserver (useSchedulesData).
 */
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  AlertTriangle, CalendarDays, CheckSquare, ChevronLeft, ChevronRight, LayoutGrid, List, ListChecks, Plus, RefreshCw, Search, Square, Trash2, Users, Video, X,
} from 'lucide-react';
import useSchedulesData, { type NewSchedule, type Semester } from '@/lib/useSchedulesData';
import { errMsg } from '@/lib/useDatabaseData';
import { type Schedule, WEEKDAYS, localDate, scheduleStatuses, sessionDay, timeRange, toMin } from '@/lib/format';
import { Skeleton } from '@/components/Skeleton';
import useRoll, { type RosterStudent, hasStarted, laterSessions, rosterApi } from '@/lib/useRoll';

type Role = 'admin' | 'teacher';
const clean = (n: string) => n.replace(/^\[FX\]\s*/, '');
// Department colours from existing tokens only (no new literals): brand red, link teal, pending yellow.
const DEPT_TONES = [
  { bar: 'border-l-accent', bg: 'bg-accent/15', dot: 'bg-accent' },
  { bar: 'border-l-link', bg: 'bg-link/15', dot: 'bg-link' },
  { bar: 'border-l-pending', bg: 'bg-pending/15', dot: 'bg-pending' },
];
const PX_PER_MIN = 0.8;

/** Side-by-side columns for overlapping classes (calendar-template behaviour). */
function layoutDay(items: Schedule[]) {
  const sorted = [...items].sort((a, b) => toMin(a.start_time) - toMin(b.start_time));
  const out = new Map<number, { col: number; cols: number }>();
  let cluster: Schedule[] = []; let clusterEnd = -1; let colEnds: number[] = [];
  const flush = () => { const n = colEnds.length; cluster.forEach((c) => { const o = out.get(c.id)!; out.set(c.id, { col: o.col, cols: n }); }); cluster = []; colEnds = []; };
  for (const s of sorted) {
    const st = toMin(s.start_time), en = toMin(s.end_time);
    if (st >= clusterEnd) flush();
    let col = colEnds.findIndex((e) => e <= st);
    if (col < 0) { col = colEnds.length; colEnds.push(en); } else colEnds[col] = en;
    out.set(s.id, { col, cols: 1 }); cluster.push(s); clusterEnd = Math.max(clusterEnd, en);
  }
  flush();
  return out;
}

function startOfWeek(d: Date) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
function addDays(d: Date, n: number) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }

export default function ScheduleView({ role }: { role: Role }) {
  const { schedules, subjects, departments, teachers, cameras, attendance, semesters, state, error, reload, actions } = useSchedulesData(role);
  const [week, setWeek] = useState(() => startOfWeek(new Date()));
  const [dept, setDept] = useState<number | 'all'>('all');
  const [view, setView] = useState<'week' | 'list'>('week');
  // Phones get the agenda list by default (a 7-day grid is unreadable at 390px).
  useEffect(() => { if (window.matchMedia('(max-width: 767px)').matches) setView('list'); }, []);
  const [openId, setOpenId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const loading = state === 'loading';
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const dayKeys = days.map(localDate);

  const tone = (deptId?: number | null) => {
    const i = departments.findIndex((d) => d.id === deptId);
    return i < 0 ? { bar: 'border-l-foreground-muted', bg: 'bg-surface-raised', dot: 'bg-foreground-muted' } : DEPT_TONES[i % DEPT_TONES.length];
  };
  const filtered = schedules.filter((s) => dept === 'all' || s.department_id === dept);
  const inWeek = filtered.filter((s) => dayKeys.includes(sessionDay(s)));
  // Hour range fits the week's classes (default 6a-9p).
  const H0 = Math.min(6 * 60, ...inWeek.map((s) => Math.floor(toMin(s.start_time) / 60) * 60));
  const H1 = Math.max(21 * 60, ...inWeek.map((s) => Math.ceil(toMin(s.end_time) / 60) * 60));
  const statuses = useMemo(() => scheduleStatuses(schedules.filter((s) => sessionDay(s) === localDate(now)), now), [schedules]); // eslint-disable-line react-hooks/exhaustive-deps
  const stat = (s: Schedule) => sessionDay(s) < localDate(now) ? 'done' : sessionDay(s) > localDate(now) ? 'later' : statuses.get(s.id) ?? 'later';
  const counts = (id: number) => {
    const rows = attendance.filter((a) => a.schedule_id === id);
    return { present: new Set(rows.map((r) => r.student_id)).size, viol: rows.filter((r) => r.ppe_status === 'NON_COMPLIANT').length };
  };
  const open = schedules.find((s) => s.id === openId) ?? null;
  const weekLabel = `${days[0].toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${days[6].toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;

  return (
    <div className="mx-auto max-w-[1320px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-extrabold tracking-tight">{role === 'admin' ? 'Schedules' : 'My schedule'}</h1>
          <p className="mt-1 text-[15px] text-foreground-muted">Detection runs only inside these class windows. Outside them, nothing is recorded.</p>
        </div>
        {role === 'admin' && (
          <button onClick={() => setCreating(true)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover"><Plus className="h-4 w-4" /> New schedule</button>
        )}
      </div>

      {state === 'error' && (
        <div role="alert" className="mt-5 flex items-center gap-3 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 text-violation" /> {error} Schedules can&apos;t load.
          <button onClick={reload} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Retry</button>
        </div>
      )}

      {/* Toolbar */}
      <div className="mt-6 flex flex-col gap-3 xl:flex-row xl:items-center">
        <div className="flex items-center gap-2">
          <button onClick={() => setWeek(addDays(week, -7))} aria-label="Previous week" className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-surface hover:bg-surface-raised"><ChevronLeft className="h-4 w-4" /></button>
          <button onClick={() => setWeek(startOfWeek(new Date()))} className="h-10 whitespace-nowrap rounded-lg border border-border bg-surface px-3 text-sm font-medium hover:bg-surface-raised">This week</button>
          <button onClick={() => setWeek(addDays(week, 7))} aria-label="Next week" className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-surface hover:bg-surface-raised"><ChevronRight className="h-4 w-4" /></button>
          <span className="ml-2 inline-flex items-center gap-2 text-[15px] font-semibold"><CalendarDays className="h-4 w-4 text-foreground-muted" />{weekLabel}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 xl:ml-auto">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Department">
            <button role="tab" aria-selected={dept === 'all'} onClick={() => setDept('all')}
              className={`h-9 rounded-lg border px-3 text-sm ${dept === 'all' ? 'border-accent/60 bg-accent/10' : 'border-border text-foreground-muted hover:text-foreground'}`}>All departments</button>
            {departments.map((d) => (
              <button key={d.id} role="tab" aria-selected={dept === d.id} onClick={() => setDept(d.id)}
                className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm ${dept === d.id ? 'border-accent/60 bg-accent/10' : 'border-border text-foreground-muted hover:text-foreground'}`}>
                <span className={`h-2 w-2 rounded-full ${tone(d.id).dot}`} />{d.name.replace(' Engineering', '')}
              </button>
            ))}
          </div>
          <div className="inline-flex rounded-lg border border-border bg-surface p-0.5" role="tablist" aria-label="View">
            {([['week', LayoutGrid, 'Week'], ['list', List, 'List']] as const).map(([v, Icon, label]) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm ${view === v ? 'bg-surface-raised font-medium' : 'text-foreground-muted'}`}><Icon className="h-4 w-4" />{label}</button>
            ))}
          </div>
        </div>
      </div>

      {/* Week grid */}
      {view === 'week' && (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-border bg-surface">
          <div className="grid min-w-[900px] grid-cols-[56px_repeat(7,minmax(0,1fr))]">
            <div className="border-b border-border" />
            {days.map((d, i) => {
              const isToday = localDate(d) === localDate(now);
              return (
                <div key={i} className="border-b border-l border-border px-3 py-2.5">
                  <p className={`text-xs font-medium uppercase tracking-wider ${isToday ? 'text-accent' : 'text-foreground-muted'}`}>{WEEKDAYS[d.getDay()].slice(0, 3)}</p>
                  <p className={`mt-0.5 inline-flex h-7 min-w-[28px] items-center justify-center rounded-full text-[15px] font-bold ${isToday ? 'bg-accent px-2 text-on-accent' : ''}`}>{d.getDate()}</p>
                </div>
              );
            })}
            {/* hour labels */}
            <div className="relative" style={{ height: (H1 - H0) * PX_PER_MIN }}>
              {Array.from({ length: (H1 - H0) / 60 + 1 }, (_, i) => H0 + i * 60).map((m) => (
                <span key={m} className="absolute right-2 -translate-y-1/2 text-[11px] text-foreground-muted" style={{ top: (m - H0) * PX_PER_MIN }}>{`${Math.floor(m / 60) % 12 || 12}${m < 720 ? 'a' : 'p'}`}</span>
              ))}
            </div>
            {days.map((d, i) => {
              const key = localDate(d);
              const isToday = key === localDate(now);
              const nowMin = now.getHours() * 60 + now.getMinutes();
              return (
                <div key={i} className={`relative border-l border-border ${isToday ? 'bg-accent/[0.03]' : ''}`} style={{ height: (H1 - H0) * PX_PER_MIN }}>
                  {Array.from({ length: (H1 - H0) / 60 }, (_, h) => <div key={h} className="absolute inset-x-0 border-t border-border/60" style={{ top: h * 60 * PX_PER_MIN }} />)}
                  {isToday && nowMin > H0 && nowMin < H1 && (
                    <div className="absolute inset-x-0 z-10 h-0.5 bg-accent" style={{ top: (nowMin - H0) * PX_PER_MIN }}><span className="absolute -left-1 -top-[3px] h-2 w-2 rounded-full bg-accent" /></div>
                  )}
                  {loading && i === 0 && <Skeleton className="absolute inset-x-2 top-4 h-24" />}
                  {(() => { const dayItems = inWeek.filter((s) => sessionDay(s) === key); const lay = layoutDay(dayItems); return dayItems.map((s) => {
                    const t = tone(s.department_id);
                    const { col, cols } = lay.get(s.id) ?? { col: 0, cols: 1 };
                    const top = (Math.max(toMin(s.start_time), H0) - H0) * PX_PER_MIN;
                    const h = Math.max((Math.min(toMin(s.end_time), H1) - Math.max(toMin(s.start_time), H0)) * PX_PER_MIN, 28);
                    const st = stat(s);
                    return (
                      <button key={s.id} onClick={() => setOpenId(s.id)} style={{ top, height: h, left: `calc(${(col / cols) * 100}% + 4px)`, width: `calc(${100 / cols}% - 8px)` }}
                        className={`absolute overflow-hidden rounded-lg border-l-4 ${t.bar} ${t.bg} px-2 py-1.5 text-left text-xs transition-transform hover:-translate-y-px hover:shadow-lg ${st === 'done' ? 'opacity-60' : ''}`}>
                        <span className="flex items-center gap-1.5 font-semibold">{st === 'active' && <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-compliant" />}<span className="truncate">{s.subject_code ?? clean(s.class_name)}</span></span>
                        <span className="block truncate text-foreground-muted">{timeRange(s.start_time, s.end_time)}</span>
                        {h > 60 && <span className="block truncate text-foreground-muted">{role === 'admin' ? s.teacher_name : clean(s.class_name)}</span>}
                      </button>
                    );
                  }); })()}
                </div>
              );
            })}
          </div>
          {!loading && inWeek.length === 0 && <p className="border-t border-border px-5 py-4 text-sm text-foreground-muted">No classes this week{dept !== 'all' ? ' in this department' : ''}.</p>}
        </div>
      )}

      {/* List grouped by department */}
      {view === 'list' && (
        <div className="mt-4 space-y-5">
          {loading && <Skeleton className="h-40 w-full rounded-2xl" />}
          {!loading && [...departments, { id: -1, name: 'No subject linked' }].map((d) => {
            const rows = inWeek.filter((s) => (s.department_id ?? -1) === d.id).sort((a, b) => (sessionDay(a) + a.start_time).localeCompare(sessionDay(b) + b.start_time));
            if (!rows.length) return null;
            return (
              <section key={d.id} className="overflow-hidden rounded-2xl border border-border bg-surface">
                <h2 className="flex items-center gap-2 border-b border-border px-5 py-3 text-[15px] font-semibold uppercase tracking-wide"><span className={`h-2.5 w-2.5 rounded-full ${tone(d.id).dot}`} />{d.name}<span className="ml-1 text-xs font-normal normal-case text-foreground-muted">{rows.length} class{rows.length > 1 ? 'es' : ''}</span></h2>
                <ul className="divide-y divide-border md:hidden">
                  {rows.map((s) => (
                    <li key={s.id}><button onClick={() => setOpenId(s.id)} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-raised/60">
                      <span className="min-w-0 flex-1"><span className="block font-semibold">{s.subject_code ?? clean(s.class_name)} <span className="font-normal text-foreground-muted">· EDP {s.edp_code ?? '—'}</span></span>
                        <span className="block truncate text-xs text-foreground-muted">{WEEKDAYS[new Date(sessionDay(s) + 'T00:00').getDay()]} · {timeRange(s.start_time, s.end_time)}{role === 'admin' ? ` · ${s.teacher_name}` : ''}</span></span>
                      <StatusChip st={stat(s)} /></button></li>
                  ))}
                </ul>
                <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="whitespace-nowrap text-xs uppercase tracking-wider text-foreground-muted"><tr>
                    <th className="px-5 py-2.5 font-medium">Subject</th><th className="px-5 py-2.5 font-medium">EDP code</th>{role === 'admin' && <th className="px-5 py-2.5 font-medium">Instructor</th>}
                    <th className="px-5 py-2.5 font-medium">Day</th><th className="px-5 py-2.5 font-medium">Time</th><th className="px-5 py-2.5 font-medium">Status</th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {rows.map((s) => {
                      const st = stat(s);
                      return (
                        <tr key={s.id} onClick={() => setOpenId(s.id)} className="cursor-pointer hover:bg-surface-raised/60">
                          <td className="px-5 py-3"><span className="font-semibold">{s.subject_code ?? '—'}</span><span className="block text-xs text-foreground-muted">{s.subject_title ?? clean(s.class_name)}</span></td>
                          <td className="px-5 py-3 tabular-nums">{s.edp_code ?? '—'}</td>
                          {role === 'admin' && <td className="whitespace-nowrap px-5 py-3">{s.teacher_name}</td>}
                          <td className="whitespace-nowrap px-5 py-3">{WEEKDAYS[new Date(sessionDay(s) + 'T00:00').getDay()]}</td>
                          <td className="whitespace-nowrap px-5 py-3 tabular-nums">{timeRange(s.start_time, s.end_time)}</td>
                          <td className="px-5 py-3"><StatusChip st={st} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></div>
              </section>
            );
          })}
          {!loading && inWeek.length === 0 && <p className="rounded-2xl border border-border bg-surface px-5 py-10 text-center text-sm text-foreground-muted">No classes this week.</p>}
        </div>
      )}

      {open && <ScheduleSheet s={open} all={schedules} role={role} st={stat(open)} counts={counts(open.id)} cameras={cameras} onClose={() => setOpenId(null)}
        onDelete={async () => { try { await actions.remove(open.id); toast.success('Schedule deleted'); setOpenId(null); reload(); } catch (e) { toast.error(errMsg(e)); } }} />}
      {creating && <CreateSheet subjects={subjects} teachers={teachers} cameras={cameras} semesters={semesters} onClose={() => setCreating(false)}
        onCreate={async (body) => {
          const r = await actions.create(body);
          if (r.data.created) {   // R-2 repeat: one class per date; dates that clash were skipped and are named
            const n = r.data.created.length, k = r.data.skipped?.length ?? 0;
            toast.success(`${n} class${n === 1 ? '' : 'es'} created, ${r.data.created[0].date} to ${r.data.created[n - 1].date}`);
            if (k) toast.warning(`${k} date${k === 1 ? '' : 's'} skipped (the same instructor already has a class then): ${r.data.skipped!.slice(0, 4).map((x) => x.date).join(', ')}${k > 4 ? '…' : ''}`);
          } else toast.success(r.data.roster_copied_from ? 'Schedule created · class list copied from the last session' : 'Schedule created');
          setCreating(false); setWeek(startOfWeek(new Date(body.session_date + 'T00:00'))); reload();
        }} />}
    </div>
  );
}

function StatusChip({ st }: { st: string }) {
  const m: Record<string, [string, string]> = {
    active: ['In session', 'bg-compliant/15 text-compliant'], next: ['Next', 'bg-pending/15 text-pending'],
    later: ['Upcoming', 'bg-surface-raised text-foreground-muted'], done: ['Done', 'bg-surface-raised text-foreground-muted'],
  };
  const [label, cls] = m[st] ?? m.later;
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{label}</span>;
}

function Sheet({ title, kicker, onClose, children, footer }: { title: string; kicker: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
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

function ScheduleSheet({ s, all, role, st, counts, cameras, onClose, onDelete }: {
  s: Schedule; all: Schedule[]; role: Role; st: string; counts: { present: number; viol: number }; cameras: { id: number; name: string; status: string }[]; onClose: () => void; onDelete: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [editing, setEditing] = useState(false);
  const { roll, state: rollState, error: rollError, reload: reloadRoll } = useRoll(s.id);
  const cams = cameras.filter((c) => s.camera_ids.includes(c.id));
  const started = hasStarted(s);
  const listed = roll?.students.filter((x) => x.on_roster) ?? [];
  if (editing && role === 'admin') {
    return <RosterEditor s={s} later={laterSessions(all, s)} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reloadRoll(); }} />;
  }
  return (
    <Sheet kicker={s.department_name ?? 'Class'} title={s.subject_code ?? clean(s.class_name)} onClose={onClose}
      footer={<div className="flex gap-2">
        <Link href={`/attendance?schedule=${s.id}`} className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-accent text-sm font-semibold text-on-accent hover:bg-accent-hover"><Users className="h-4 w-4" /> Open detections</Link>
        {role === 'admin' && (confirm
          ? <button onClick={onDelete} className="h-10 rounded-lg bg-violation px-4 text-sm font-semibold text-on-accent">Confirm delete</button>
          : <button onClick={() => setConfirm(true)} aria-label="Delete schedule" className="inline-flex h-10 items-center gap-2 rounded-lg border border-violation/50 px-4 text-sm font-semibold text-violation hover:bg-violation/10"><Trash2 className="h-4 w-4" /> Delete</button>)}
      </div>}>
      <p className="text-[15px]">{s.subject_title ?? clean(s.class_name)}</p>
      <div className="mt-2"><StatusChip st={st} /></div>
      <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
        {[['EDP code', s.edp_code ?? '—'], ['Instructor', s.teacher_name], ['Date', `${WEEKDAYS[new Date(sessionDay(s) + 'T00:00').getDay()]}, ${sessionDay(s)}`], ['Time', timeRange(s.start_time, s.end_time)],
          ['Present', roll?.has_roster ? `${roll.counts.present} of ${roll.counts.roster}` : String(counts.present)], ['PPE violations', String(counts.viol)]].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-canvas p-3"><dt className="text-xs text-foreground-muted">{k}</dt><dd className={`mt-0.5 font-medium tabular-nums ${k === 'PPE violations' && v !== '0' ? 'text-violation' : ''}`}>{v}</dd></div>
        ))}
      </dl>
      <h3 className="mt-5 text-sm font-semibold">Cameras</h3>
      <ul className="mt-2 space-y-2">
        {cams.map((c) => <li key={c.id} className="flex items-center gap-3 rounded-xl border border-border px-4 py-3 text-sm"><Video className="h-4 w-4 text-foreground-muted" /><span className="flex-1">{c.name}</span>
          <span className={`text-xs font-semibold ${c.status === 'online' ? 'text-compliant' : 'text-foreground-muted'}`}>{c.status}</span></li>)}
        {cams.length === 0 && <li className="text-sm text-foreground-muted">No camera assigned.</li>}
      </ul>
      <section aria-label="Class list" className="mt-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Class list{roll?.has_roster ? <span className="font-normal text-foreground-muted"> · {roll.counts.roster} student{roll.counts.roster === 1 ? '' : 's'}</span> : null}</h3>
          {role === 'admin' && (
            <button onClick={() => setEditing(true)} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-surface-raised">
              <ListChecks className="h-4 w-4" />{roll?.has_roster ? 'Edit list' : 'Set class list'}
            </button>
          )}
        </div>
        {rollState === 'error' && <p role="alert" className="mt-2 text-sm text-violation">{rollError}</p>}
        {!roll && rollState !== 'error' && <Skeleton className="mt-2 h-24 w-full rounded-xl" />}
        {roll && !roll.has_roster && (
          <p className="mt-2 rounded-xl border border-dashed border-border px-4 py-3 text-sm text-foreground-muted">
            No class list yet, so absences can&apos;t be counted.{role === 'teacher' ? ' The admin sets it.' : ' A new session of this class copies the latest list.'}
          </p>
        )}
        {roll?.has_roster && (
          <ul className="mt-2 max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border">
            {listed.map((x) => {
              const [label, cls] = x.status === 'present' ? ['Present', 'bg-compliant/15 text-compliant']
                : started ? ['Absent', 'bg-violation/15 text-violation'] : ['Expected', 'bg-surface-raised text-foreground-muted'];
              return (
                <li key={x.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{clean(x.name)}</span><span className="block truncate text-xs tabular-nums text-foreground-muted">{x.student_number ?? 'no student no.'}</span></span>
                  <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{label}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {confirm && <p className="mt-4 rounded-lg bg-violation/10 px-4 py-3 text-sm">Deleting removes this class and every detection recorded in it. Press <b>Confirm delete</b> to continue.</p>}
    </Sheet>
  );
}

/** R-1: the admin's class-list editor for one session (named students only; the server re-checks). */
function RosterEditor({ s, later, onClose, onSaved }: { s: Schedule; later: Schedule[]; onClose: () => void; onSaved: () => void }) {
  const [all, setAll] = useState<RosterStudent[] | null>(null);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [initial, setInitial] = useState('');
  const [q, setQ] = useState('');
  const [toLater, setToLater] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const key = (ids: Iterable<number>) => [...ids].sort((a, b) => a - b).join(',');
  const load = async () => {
    setErr('');
    try {
      const [cands, cur] = await Promise.all([rosterApi.candidates(), rosterApi.list(s.id)]);
      const ids = new Set(cur.map((x) => x.id));
      setAll(cands); setSel(ids); setInitial(key(ids));
    } catch (e) { setErr(errMsg(e)); }
  };
  useEffect(() => { load(); }, [s.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = (all ?? []).filter((x) => !q || `${x.name} ${x.student_number ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const changed = key(sel) !== initial;
  const toggle = (id: number) => setSel((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function save() {
    setBusy(true); setErr('');
    try {
      const r = await rosterApi.save(s.id, [...sel], toLater && later.length > 0);
      toast.success(`Class list saved: ${r.count} student${r.count === 1 ? '' : 's'}${r.sessions > 1 ? ` on ${r.sessions} sessions` : ''}`);
      onSaved();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet kicker={`Class list · ${s.subject_code ?? clean(s.class_name)} · ${sessionDay(s)}`} title="Who should attend?" onClose={onClose}
      footer={<div className="space-y-3">
        {later.length > 0 && (
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={toLater} onChange={(e) => setToLater(e.target.checked)} className="mt-0.5 h-4 w-4 accent-accent" />
            <span>Also use this list for the {later.length} later session{later.length === 1 ? '' : 's'} of this class<span className="block text-xs text-foreground-muted">Earlier sessions keep their own list, so past absences don&apos;t change.</span></span>
          </label>
        )}
        <div className="flex gap-2">
          <button onClick={onClose} className="h-10 rounded-lg border border-border px-4 text-sm font-medium hover:bg-surface-raised">Cancel</button>
          <button disabled={busy || !all || (!changed && !toLater)} onClick={save} className="h-10 flex-1 rounded-lg bg-accent text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50">{busy ? 'Saving…' : `Save list (${sel.size})`}</button>
        </div>
      </div>}>
      <p className="text-sm text-foreground-muted">Students on the list who aren&apos;t seen by the camera or marked present count as <b className="text-foreground">absent</b>. Only named students can be listed.</p>
      <div className="mt-4 flex items-center gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Search students</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or number"
            className="h-10 w-full rounded-lg border border-border bg-canvas pl-9 pr-3 text-sm placeholder:text-foreground-muted/70 focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/20" />
        </label>
        <button onClick={() => setSel((p) => new Set([...p, ...shown.map((x) => x.id)]))} disabled={!shown.length} className="h-10 whitespace-nowrap rounded-lg border border-border px-3 text-sm hover:bg-surface-raised disabled:opacity-50">Select {q ? 'shown' : 'all'}</button>
        <button onClick={() => setSel(new Set())} disabled={!sel.size} className="h-10 rounded-lg border border-border px-3 text-sm hover:bg-surface-raised disabled:opacity-50">Clear</button>
      </div>
      <p className="mt-3 text-xs text-foreground-muted" aria-live="polite">{sel.size} selected{all ? ` of ${all.length} named students` : ''}</p>
      {err && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-violation/40 bg-violation/10 px-4 py-3 text-sm"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-violation" />{err}
          {!all && <button onClick={load} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold underline"><RefreshCw className="h-3.5 w-3.5" />Retry</button>}</p>
      )}
      {!all && !err && <Skeleton className="mt-3 h-64 w-full rounded-xl" />}
      {all && (
        <ul className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border" aria-label="Students">
          {shown.map((x) => {
            const on = sel.has(x.id);
            return (
              <li key={x.id}>
                <button type="button" role="checkbox" aria-checked={on} onClick={() => toggle(x.id)}
                  className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors ${on ? 'bg-accent/[0.06]' : 'hover:bg-surface-raised/60'}`}>
                  {on ? <CheckSquare className="h-5 w-5 shrink-0 text-accent" /> : <Square className="h-5 w-5 shrink-0 text-foreground-muted" />}
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{clean(x.name)}</span>
                    <span className="block truncate text-xs tabular-nums text-foreground-muted">{x.student_number ?? 'no student no.'}{x.is_enrolled ? '' : ' · no face saved yet'}</span></span>
                </button>
              </li>
            );
          })}
          {shown.length === 0 && <li className="px-4 py-8 text-center text-sm text-foreground-muted">{all.length ? 'No student matches this search.' : 'No named students yet. They appear here once a teacher names them or an admin adds them.'}</li>}
        </ul>
      )}
    </Sheet>
  );
}

// R-2 (owner 2026-11-26): weekdays in the order a school week reads, JS numbering (0 = Sunday)
const REPEAT_DAYS: [number, string][] = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
/** The dates a repeat creates, same rule as the API (services/repeat.js): ticked weekdays from start to until. */
function repeatDates(start: string, until: string, days: number[]) {
  const out: string[] = [];
  if (!start || !until || until < start || !days.length) return out;
  for (let t = Date.parse(`${start}T00:00:00Z`), end = Date.parse(`${until}T00:00:00Z`); t <= end && out.length <= 400; t += 86400000) {
    if (days.includes(new Date(t).getUTCDay())) out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

function CreateSheet({ subjects, teachers, cameras, semesters, onClose, onCreate }: {
  subjects: { id: number; code: string; title: string; edp_code: string; department_name: string }[]; teachers: { id: number; name: string }[];
  cameras: { id: number; name: string; status: string }[]; semesters: Semester[]; onClose: () => void; onCreate: (b: NewSchedule) => Promise<void>;
}) {
  const [f, setF] = useState({ subject: '', teacher: '', date: localDate(new Date()), start: '07:30', end: '09:00', cams: [] as number[] });
  const [rep, setRep] = useState({ on: false, days: [] as number[], mode: 'semester' as 'semester' | 'date', until: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const subj = subjects.find((s) => String(s.id) === f.subject);
  const sem = semesters.find((s) => s.start_date <= f.date && f.date <= s.end_date) ?? null;
  const repUntil = rep.mode === 'semester' ? sem?.end_date ?? '' : rep.until;
  const repDates = rep.on ? repeatDates(f.date, repUntil, rep.days) : [];
  const repOk = !rep.on || (repDates.length > 0 && repDates.length <= 200);
  const valid = f.subject && f.teacher && f.date && f.start < f.end && f.cams.length > 0 && repOk;
  const startRepeat = () => setRep({ on: true, days: [new Date(`${f.date}T00:00:00Z`).getUTCDay()], mode: sem ? 'semester' : 'date', until: '' });
  const field = 'h-10 w-full rounded-lg border border-border bg-canvas px-3 text-sm focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/20';
  const depts = [...new Set(subjects.map((s) => s.department_name))];
  async function submit() {
    setBusy(true); setErr('');
    try {
      await onCreate({ teacher_id: Number(f.teacher), subject_id: subj?.id ?? null, class_name: subj ? `${subj.code} ${subj.title}` : 'Class',
        session_date: f.date, start_time: f.start, end_time: f.end, camera_ids: f.cams,
        ...(rep.on ? { repeat: rep.mode === 'semester' ? { days: rep.days, until_semester: true } : { days: rep.days, until: rep.until } } : {}) });
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet kicker="New schedule" title="Add a class window" onClose={onClose}
      footer={<button disabled={!valid || busy} onClick={submit} className="h-10 w-full rounded-lg bg-accent text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50">{busy ? 'Saving…' : rep.on ? `Create ${repDates.length} class${repDates.length === 1 ? '' : 'es'}` : 'Create schedule'}</button>}>
      <div className="space-y-4">
        <label className="block"><span className="mb-1.5 block text-sm font-medium">Subject</span>
          <select className={field} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })}>
            <option value="">Choose a subject…</option>
            {depts.map((d) => <optgroup key={d} label={d}>{subjects.filter((s) => s.department_name === d).map((s) => <option key={s.id} value={s.id}>{s.code} · {s.title} · EDP {s.edp_code}</option>)}</optgroup>)}
          </select></label>
        <label className="block"><span className="mb-1.5 block text-sm font-medium">Instructor</span>
          <select className={field} value={f.teacher} onChange={(e) => setF({ ...f, teacher: e.target.value })}>
            <option value="">Choose an instructor…</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select></label>
        <div className="grid grid-cols-3 gap-2">
          <label className="col-span-3 block sm:col-span-1"><span className="mb-1.5 block text-sm font-medium">{rep.on ? 'First date' : 'Date'}</span><input type="date" className={field} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium">Start</span><input type="time" className={field} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium">End</span><input type="time" className={field} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
        </div>
        {f.start >= f.end && <p className="text-xs text-violation">End must be after start.</p>}
        <fieldset className="rounded-xl border border-border p-4" aria-label="Repeat">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--accent-rgb))]" checked={rep.on} onChange={(e) => (e.target.checked ? startRepeat() : setRep({ ...rep, on: false }))} />
            Repeat every week
          </label>
          {rep.on && (
            <div className="mt-3 space-y-3">
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2"><span className="text-sm">On</span>
                  <span className="flex gap-1.5">
                    {([['MWF', [1, 3, 5]], ['TThS', [2, 4, 6]]] as [string, number[]][]).map(([l, d]) => (
                      <button type="button" key={l} onClick={() => setRep({ ...rep, days: d })} className="h-7 rounded-md border border-border px-2 text-xs font-semibold text-foreground-muted hover:text-foreground">{l}</button>
                    ))}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Repeat on">
                  {REPEAT_DAYS.map(([d, l]) => {
                    const on = rep.days.includes(d);
                    return <button type="button" key={d} aria-pressed={on} onClick={() => setRep({ ...rep, days: on ? rep.days.filter((x) => x !== d) : [...rep.days, d] })}
                      className={`h-9 w-12 rounded-lg border text-sm ${on ? 'border-accent bg-accent/10 font-semibold' : 'border-border text-foreground-muted hover:text-foreground'}`}>{l}</button>;
                  })}
                </div>
              </div>
              <div className="space-y-2 text-sm">
                <span className="block">Until</span>
                <label className={`flex items-center gap-2 ${sem ? '' : 'opacity-50'}`}>
                  <input type="radio" name="until" disabled={!sem} checked={rep.mode === 'semester'} onChange={() => setRep({ ...rep, mode: 'semester' })} />
                  {sem ? <>End of the semester <span className="text-foreground-muted">({sem.name}, {sem.end_date})</span></> : 'End of the semester (no semester covers the first date: add it in Settings)'}
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="until" checked={rep.mode === 'date'} onChange={() => setRep({ ...rep, mode: 'date' })} />
                  A date
                  <input type="date" aria-label="Repeat until" min={f.date} className="h-9 rounded-lg border border-border bg-canvas px-2 text-sm" value={rep.until}
                    onChange={(e) => setRep({ ...rep, mode: 'date', until: e.target.value })} />
                </label>
              </div>
              <p className={`text-xs ${repOk ? 'text-foreground-muted' : 'text-violation'}`} aria-live="polite">
                {!rep.days.length ? 'Tick at least one day.' : !repUntil ? 'Choose when it ends.' : repDates.length === 0 ? 'None of the ticked days falls in that range.'
                  : repDates.length > 200 ? `That is ${repDates.length} classes; the limit is 200.` : `Creates ${repDates.length} class${repDates.length === 1 ? '' : 'es'}, ${repDates[0]} to ${repDates[repDates.length - 1]}. Each one can still be changed or cancelled on its own.`}
              </p>
            </div>
          )}
        </fieldset>
        <fieldset><legend className="mb-1.5 text-sm font-medium">Cameras</legend>
          <div className="flex flex-wrap gap-2">
            {cameras.map((c) => {
              const on = f.cams.includes(c.id);
              return <button type="button" key={c.id} aria-pressed={on} onClick={() => setF({ ...f, cams: on ? f.cams.filter((x) => x !== c.id) : [...f.cams, c.id] })}
                className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm ${on ? 'border-accent bg-accent/10' : 'border-border text-foreground-muted hover:text-foreground'}`}><Video className="h-4 w-4" />{c.name}</button>;
            })}
          </div></fieldset>
        <p className="rounded-lg bg-canvas px-4 py-3 text-xs text-foreground-muted">Recording and detection start at the class start minus the lead time and stop at the end. Different instructors&apos; classes can share a camera at the same time; one instructor can&apos;t have two at once on it.</p>
        {err && <p role="alert" className="flex items-start gap-2 rounded-lg border border-violation/40 bg-violation/10 px-4 py-3 text-sm"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-violation" />{err}</p>}
      </div>
    </Sheet>
  );
}
