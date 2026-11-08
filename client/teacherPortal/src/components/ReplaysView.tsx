'use client';
/**
 * Replays (R-14 / R-18: replaces Live Cameras; there is no live feed). Layout after video-library
 * templates (class list → player area → per-class event timeline) per TRACK-RULES §2c; Figma's
 * Camera page supplies the content (camera, current subject, instructor, time, event list).
 * TWIN COMPONENT: identical in both apps.
 *
 * BLOCKED part (honest state, no mock data): clips + per-frame box JSON come from the offline
 * worker's events API (S3.0), which does not exist yet. Until then the player area says so and the
 * timeline is built from the real detections (attendance + unknowns) of each class.
 */
import { useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { AlertTriangle, CircleHelp, Clapperboard, Film, RefreshCw, ShieldCheck, ShieldX, UserRound } from 'lucide-react';
import useDatabaseData from '@/lib/useDatabaseData';
import { type Schedule, clock, dbWall, localDate, scheduleStatuses, sessionDay, timeRange, toMin, violationLabel } from '@/lib/format';
import { Skeleton } from '@/components/Skeleton';

type Role = 'admin' | 'teacher';
type Kind = 'all' | 'student' | 'unknown' | 'violation';
interface Ev { key: string; at: Date; name: string; kind: 'student' | 'unknown'; ppe: 'COMPLIANT' | 'NON_COMPLIANT' | 'UNKNOWN' | null; violations: string[]; face: string | null; person: string | null; camera: string | null; href: string }
const clean = (n: string) => n.replace(/^\[FX\]\s*/, '');

export default function ReplaysView({ role }: { role: Role }) {
  const { attendance, unknowns, schedules, state, error, reload } = useDatabaseData();
  const today = localDate(new Date());
  // Only classes that have started (a future class has no recording yet), newest first.
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const classes = useMemo(() => [...schedules].filter((s) => sessionDay(s) < today || (sessionDay(s) === today && toMin(s.start_time) <= nowMin))
    .sort((a, b) => (sessionDay(b) + b.start_time).localeCompare(sessionDay(a) + a.start_time)), [schedules, today, nowMin]);
  const walkbys = (id: number) => attendance.filter((a) => a.schedule_id === id && a.source === 'camera').length + unknowns.filter((u) => u.schedule_id === id).length;
  const [sel, setSel] = useState<number | null>(null);
  const [kind, setKind] = useState<Kind>('all');
  const [evKey, setEvKey] = useState<string | null>(null);
  const cls: Schedule | undefined = classes.find((c) => c.id === sel) ?? classes.find((c) => walkbys(c.id) > 0) ?? classes[0];
  const statuses = useMemo(() => scheduleStatuses(schedules.filter((s) => sessionDay(s) === today), new Date()), [schedules, today]);

  const events = useMemo<Ev[]>(() => {
    if (!cls) return [];
    const a = attendance.filter((x) => x.schedule_id === cls.id && x.source === 'camera').map((x): Ev => ({
      key: `a${x.id}`, at: dbWall(x.detected_at), name: x.student_name, kind: 'student', ppe: x.ppe_status, violations: x.violations ?? [],
      face: x.face_crop_url, person: x.person_crop_url, camera: x.camera_name, href: `/attendance?schedule=${cls.id}` }));
    const u = unknowns.filter((x) => x.schedule_id === cls.id).map((x): Ev => ({
      key: `u${x.id}`, at: dbWall(x.detected_at), name: 'Unknown student', kind: 'unknown', ppe: null, violations: [],
      face: x.face_crop_url, person: x.person_crop_url, camera: x.camera_name, href: role === 'admin' ? `/attendance?schedule=${cls.id}` : '/unknowns' }));
    return [...a, ...u].sort((p, q) => p.at.getTime() - q.at.getTime());
  }, [cls, attendance, unknowns, role]);
  const shown = events.filter((e) => kind === 'all' || (kind === 'violation' ? e.ppe === 'NON_COMPLIANT' : e.kind === kind));
  const ev = events.find((e) => e.key === evKey) ?? shown[0];
  const loading = state === 'loading';
  const span = cls ? [toMin(cls.start_time), toMin(cls.end_time)] : [0, 1];
  const pos = (d: Date) => `${Math.min(100, Math.max(0, ((d.getHours() * 60 + d.getMinutes() - span[0]) / (span[1] - span[0])) * 100))}%`;

  return (
    <div className="mx-auto max-w-[1320px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-extrabold tracking-tight">Replays</h1>
          <p className="mt-1 text-[15px] text-foreground-muted">Each class is recorded, then processed after it ends into one replay per walk-by. There is no live view.</p>
        </div>
        <button onClick={reload} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Refresh</button>
      </div>
      {state === 'error' && <p role="alert" className="mt-5 flex items-center gap-2 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm"><AlertTriangle className="h-4 w-4 text-violation" />{error}</p>}

      <div className="mt-6 grid gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
        {/* Class list */}
        <aside className="min-w-0">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-foreground-muted">Recorded classes</h2>
          <ul className="flex gap-2 overflow-x-auto xl:max-h-[620px] xl:flex-col xl:overflow-y-auto">
            {loading && [0, 1, 2].map((i) => <li key={i}><Skeleton className="h-16 w-64 xl:w-full" /></li>)}
            {!loading && classes.map((c) => {
              const active = c.id === cls?.id;
              const live = sessionDay(c) === today && statuses.get(c.id) === 'active';
              const n = walkbys(c.id);
              return (
                <li key={c.id} className="shrink-0 xl:shrink">
                  <button onClick={() => { setSel(c.id); setEvKey(null); }} aria-pressed={active}
                    className={`w-64 rounded-xl border px-4 py-3 text-left transition-colors xl:w-full ${active ? 'border-accent/60 bg-accent/10' : 'border-border bg-surface hover:bg-surface-raised'}`}>
                    <span className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{c.subject_code ?? clean(c.class_name)}</span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${live ? 'bg-compliant/15 text-compliant' : 'bg-surface-raised text-foreground-muted'}`}>{live ? 'Recording' : 'Awaiting processing'}</span></span>
                    <span className="mt-0.5 block truncate text-xs text-foreground-muted">{sessionDay(c)} · {timeRange(c.start_time, c.end_time)}{role === 'admin' ? ` · ${c.teacher_name}` : ''}</span>
                    <span className="mt-1 block text-xs text-foreground-muted">{n} walk-by{n === 1 ? '' : 's'} detected</span>
                  </button>
                </li>
              );
            })}
            {!loading && classes.length === 0 && <li className="text-sm text-foreground-muted">No recorded classes yet.</li>}
          </ul>
        </aside>

        {/* Player + timeline */}
        <section className="min-w-0 space-y-4">
          <div className="overflow-hidden rounded-2xl border border-border bg-surface">
            <div className="pin-dark relative aspect-video bg-canvas">
              {ev?.person && <Image src={ev.person} alt="" fill sizes="900px" className="object-contain opacity-25" />}
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-foreground">
                <Clapperboard className="h-10 w-10 text-foreground-muted" strokeWidth={1.5} />
                <p className="text-lg font-semibold">Replay not processed yet</p>
                <p className="max-w-md text-sm text-foreground-muted">The clip and the boxes drawn on it come from the after-class processing job, which isn&apos;t running yet. The walk-bys below come from the detections already recorded.</p>
              </div>
              {cls && <span className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-full bg-surface-raised px-3 py-1 text-xs font-semibold"><Film className="h-3.5 w-3.5" />{cls.subject_code ?? clean(cls.class_name)} · {ev?.camera ?? 'CAM'}</span>}
            </div>
            {/* scrubber with event ticks */}
            <div className="px-5 py-4">
              <div className="relative h-8 rounded-lg bg-canvas">
                {events.map((e) => (
                  <button key={e.key} onClick={() => setEvKey(e.key)} aria-label={`${e.name} at ${clock(e.at)}`} style={{ left: pos(e.at) }}
                    className={`absolute top-1 h-6 w-1.5 -translate-x-1/2 rounded-full ${e.kind === 'unknown' ? 'bg-pending' : e.ppe === 'NON_COMPLIANT' ? 'bg-violation' : 'bg-compliant'} ${ev?.key === e.key ? 'ring-2 ring-foreground' : ''}`} />
                ))}
              </div>
              {cls && <div className="mt-1 flex justify-between text-[11px] text-foreground-muted"><span>{timeRange(cls.start_time, cls.start_time).split('-')[0]}</span><span>{timeRange(cls.end_time, cls.end_time).split('-')[0]}</span></div>}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter walk-bys">
            {([['all', 'All'], ['student', 'Students'], ['unknown', 'Unknown'], ['violation', 'Lacking PPE']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setKind(k)} aria-pressed={kind === k} className={`h-9 rounded-lg border px-3 text-sm ${kind === k ? 'border-accent/60 bg-accent/10' : 'border-border text-foreground-muted hover:text-foreground'}`}>{l}</button>
            ))}
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {shown.map((e) => (
              <li key={e.key}>
                <button onClick={() => setEvKey(e.key)} className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors ${ev?.key === e.key ? 'border-accent/60 bg-accent/5' : 'border-border bg-surface hover:bg-surface-raised'}`}>
                  <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-surface-raised">{e.face ? <Image src={e.face} alt="" fill sizes="56px" className="object-cover" /> : <UserRound className="absolute inset-0 m-auto h-6 w-6 text-foreground-muted" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate font-medium ${e.kind === 'unknown' ? 'text-pending' : ''}`}>{e.name}</span>
                    <span className="block text-xs text-foreground-muted">{clock(e.at)}</span>
                    <span className={`mt-1 inline-flex items-center gap-1 text-xs font-semibold ${e.kind === 'unknown' ? 'text-pending' : e.ppe === 'NON_COMPLIANT' ? 'text-violation' : e.ppe === 'COMPLIANT' ? 'text-compliant' : 'text-foreground-muted'}`}>
                      {e.kind === 'unknown' ? <><CircleHelp className="h-3.5 w-3.5" />Identify</> : e.ppe === 'NON_COMPLIANT' ? <><ShieldX className="h-3.5 w-3.5" />No {e.violations.map(violationLabel).join(', ')}</> : e.ppe === 'COMPLIANT' ? <><ShieldCheck className="h-3.5 w-3.5" />Full PPE</> : 'Not checked'}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {!loading && shown.length === 0 && <li className="col-span-full rounded-xl border border-border bg-surface px-5 py-10 text-center text-sm text-foreground-muted">No walk-bys {kind === 'all' ? 'recorded in this class' : 'match this filter'}.</li>}
          </ul>
          {ev && <p className="text-sm"><Link href={ev.href} className="text-link underline">Open this walk-by in the Database</Link> to {ev.kind === 'unknown' ? 'identify the student' : 'review or correct it'}.</p>}
        </section>
      </div>
    </div>
  );
}
