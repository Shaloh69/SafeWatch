'use client';
/**
 * Student profile page (S6.4). Layout after admin-template profile pages (TailAdmin "Profile",
 * shadcn dashboard: identity header card, KPI strip, two-column detail) per TRACK-RULES §2c; Figma
 * has no student frame, so its scheme and components only. TWIN COMPONENT: identical in both apps.
 *
 * Live API only: /api/students/:id, /api/attendance?student_id= and /api/events?student_id= (both
 * S-3 scoped server-side: a teacher sees this student only inside their own classes).
 * Charts follow the dataviz rules: PPE meters are magnitude (one neutral ink, value printed as text);
 * status colour only next to an icon + word.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import CropImage from '@/components/CropImage';
import Link from 'next/link';
import {
  AlertTriangle, ArrowLeft, CalendarCheck, CircleHelp, Clapperboard, Footprints, Pencil, RefreshCw, ShieldCheck, ShieldX, UserRound,
} from 'lucide-react';
import api from '@/lib/api';
import { errMsg } from '@/lib/useDatabaseData';
import useEvents, { type ReplayEvent } from '@/lib/useEvents';
import { type Attendance, clock, dbWall, timeAgo, violationLabel } from '@/lib/format';
import { Skeleton } from '@/components/Skeleton';
import ReplayPlayer from '@/components/ReplayPlayer';

type Role = 'admin' | 'teacher';
// S-12: `mine: false` = another class's student, sent name-only (no thumbnail, enroller or dates) to a teacher.
interface Student { id: number; name: string; student_number: string | null; is_enrolled: number; thumbnail_url: string | null; created_at?: string; enrolled_by_name?: string | null; mine?: boolean }
const clean = (n: string) => n.replace(/^\[FX\]\s*/, '');
const ITEMS = [{ key: 'coverall', label: 'Coverall' }, { key: 'eye', label: 'Eye shield' }, { key: 'steel', label: 'Steel-toe shoes' }] as const;
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

export default function StudentProfileView({ id, role }: { id: number; role: Role }) {
  const [student, setStudent] = useState<Student | null>(null);
  const [rows, setRows] = useState<Attendance[]>([]);
  const [events, setEvents] = useState<ReplayEvent[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'missing'>('loading');
  const [error, setError] = useState('');
  const [evId, setEvId] = useState<number | null>(null);
  const { detail, detailState, error: evErr, refreshClip } = useEvents(null, evId);

  const load = useCallback(async () => {
    try {
      const [s, a, e] = await Promise.all([
        api.get<Student>(`/api/students/${id}`), api.get<Attendance[]>(`/api/attendance?student_id=${id}`), api.get<ReplayEvent[]>(`/api/events?student_id=${id}`),
      ]);
      setStudent(s.data); setRows(a.data); setEvents(e.data); setState('ready'); setError('');
    } catch (e) {
      const status = (e as { response?: { status?: number } }).response?.status;
      setError(errMsg(e)); setState(status === 404 ? 'missing' : 'error');
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (evId === null && events.length) setEvId(events[0].id); }, [events, evId]);

  const k = useMemo(() => {
    const camera = rows.filter((r) => r.source === 'camera');
    const checked = camera.filter((r) => r.ppe_status === 'COMPLIANT' || r.ppe_status === 'NON_COMPLIANT');
    const missing = (key: string) => checked.filter((r) => r.ppe_status === 'NON_COMPLIANT' && (r.violations ?? []).some((v) => violationLabel(v).startsWith(key))).length;
    const classes = new Map<number, Attendance[]>();
    rows.forEach((r) => classes.set(r.schedule_id, [...(classes.get(r.schedule_id) ?? []), r]));
    const sorted = [...rows].sort((a, b) => dbWall(b.detected_at).getTime() - dbWall(a.detected_at).getTime());
    return {
      walkbys: camera.length, checked: checked.length, full: checked.filter((r) => r.ppe_status === 'COMPLIANT').length,
      items: ITEMS.map((it) => ({ ...it, missing: missing(it.key), worn: checked.length - missing(it.key) })),
      classes: [...classes.entries()].map(([sid, list]) => ({ sid, list, first: list.reduce((m, r) => (dbWall(r.detected_at) < dbWall(m.detected_at) ? r : m)) }))
        .sort((a, b) => dbWall(b.first.detected_at).getTime() - dbWall(a.first.detected_at).getTime()),
      last: sorted[0],
    };
  }, [rows]);

  if (state === 'missing') return (
    <div className="mx-auto flex max-w-[640px] flex-col items-center gap-3 py-24 text-center">
      <CircleHelp className="h-10 w-10 text-foreground-muted" /><h1 className="text-2xl font-bold">Student not found</h1>
      <p className="text-sm text-foreground-muted">This record doesn&apos;t exist any more, or the link is wrong.</p>
      <Link href="/students" className="mt-2 inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-medium hover:bg-surface-raised"><ArrowLeft className="h-4 w-4" />All students</Link>
    </div>
  );
  // Nothing loaded: show the error alone. Empty cards would read as "never seen / no violations",
  // a false all-clear about a real student.
  if (state === 'error' && !student) return (
    <div className="mx-auto max-w-[1320px]">
      <Link href="/students" className="inline-flex items-center gap-1.5 text-sm text-foreground-muted hover:text-foreground"><ArrowLeft className="h-4 w-4" />Students</Link>
      <div role="alert" className="mt-4 flex items-center gap-3 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm">
        <AlertTriangle className="h-4 w-4 text-violation" /> {error} This profile can&apos;t load, so nothing about this student is shown.
        <button onClick={load} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Retry</button>
      </div>
    </div>
  );
  const loading = state === 'loading';
  const unnamed = !student || student.name === 'Unknown';            // a face that no teacher has named yet
  const noFace = !!student && !unnamed && student.is_enrolled !== 1; // pre-registered by name, no face photos
  const other = student?.mine === false;                              // S-12: not this teacher's student (name only)

  return (
    <div className="mx-auto max-w-[1320px]">
      <Link href="/students" className="inline-flex items-center gap-1.5 text-sm text-foreground-muted hover:text-foreground"><ArrowLeft className="h-4 w-4" />Students</Link>
      {state === 'error' && (
        <div role="alert" className="mt-4 flex items-center gap-3 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 text-violation" /> {error} This profile can&apos;t load.
          <button onClick={load} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Retry</button>
        </div>
      )}

      {/* Identity header card */}
      <section className="mt-4 flex flex-col gap-5 rounded-2xl border border-border bg-surface p-5 sm:flex-row sm:items-center">
        <span className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-surface-raised">
          {student?.thumbnail_url ? <CropImage src={student.thumbnail_url} alt="" fill sizes="80px" className="object-cover" /> : <UserRound className="absolute inset-0 m-auto h-9 w-9 text-foreground-muted" />}
        </span>
        <div className="min-w-0 flex-1">
          {loading ? <><Skeleton className="h-8 w-56" /><Skeleton className="mt-2 h-4 w-40" /></> : (
            <>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-foreground-muted">Student</p>
              <h1 className={`mt-0.5 truncate text-[28px] font-extrabold tracking-tight ${unnamed ? 'text-pending' : ''}`}>{student?.name ?? '—'}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground-muted">
                <span className="tabular-nums">{student?.student_number ?? 'No student number'}</span>
                <span>{other ? 'Not one of your students, so only their name is shown' : unnamed ? 'Waiting for a name' : noFace ? 'No face photos yet, so the camera can’t recognise them' : `Named by ${student?.enrolled_by_name ?? 'the admin'}`}</span>
                {!other && <span>On record since {student?.created_at ? new Date(student.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</span>}
              </p>
            </>
          )}
        </div>
        {!other && <Link href={`/students?open=${id}`} className="inline-flex h-10 shrink-0 items-center gap-2 self-start rounded-lg border border-border px-4 text-sm font-medium hover:bg-surface-raised sm:self-center">
          <Pencil className="h-4 w-4" />Name &amp; face photos
        </Link>}
      </section>

      {/* KPI strip */}
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { Icon: CalendarCheck, label: 'Classes attended', value: String(k.classes.length), sub: role === 'teacher' ? 'in your classes' : 'all classes' },
          { Icon: Footprints, label: 'Walk-bys recorded', value: String(k.walkbys), sub: `${rows.length - k.walkbys} marked by hand` },
          { Icon: ShieldCheck, label: 'Full PPE', value: k.checked ? `${pct(k.full, k.checked)}%` : '—', sub: k.checked ? `${k.full} of ${k.checked} checked walk-bys` : 'nothing checked yet' },
          { Icon: Clapperboard, label: 'Last seen', value: k.last ? timeAgo(dbWall(k.last.detected_at)) : 'never', sub: k.last ? clean(k.last.class_name) : 'no walk-bys yet' },
        ].map(({ Icon, label, value, sub }) => (
          <div key={label} className="rounded-2xl border border-border bg-surface p-4">
            <p className="flex items-center gap-2 text-sm text-foreground-muted"><Icon className="h-4 w-4" />{label}</p>
            <div className="mt-1 text-[26px] font-bold tabular-nums">{loading ? <Skeleton className="h-8 w-16" /> : state === 'error' ? '—' : value}</div>
            <p className="truncate text-xs text-foreground-muted">{loading ? '' : sub}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="min-w-0 space-y-6">
          {/* PPE by item: magnitude meters, one neutral ink; the number is text */}
          <section className="rounded-2xl border border-border bg-surface p-5">
            <h2 className="font-semibold">PPE by item</h2>
            <p className="text-sm text-foreground-muted">Share of checked walk-bys with each item worn.</p>
            <ul className="mt-4 space-y-4">
              {k.items.map((it) => (
                <li key={it.key} title={`${it.label}: worn on ${it.worn} of ${k.checked} checked walk-bys`}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium">{it.label}</span>
                    <span className="tabular-nums text-foreground-muted">{k.checked ? <><b className="text-foreground">{pct(it.worn, k.checked)}%</b> · {it.worn}/{k.checked}</> : 'not checked yet'}</span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-surface-raised">
                    <div className="h-2 rounded-full bg-foreground/80 transition-[width] duration-500" style={{ width: `${pct(it.worn, k.checked)}%` }} />
                  </div>
                  {it.missing > 0 && <p className="mt-1 flex items-center gap-1.5 text-xs text-foreground-muted"><ShieldX className="h-3.5 w-3.5 text-violation" />Missing on {it.missing} walk-by{it.missing === 1 ? '' : 's'}</p>}
                </li>
              ))}
            </ul>
          </section>

          {/* Attendance history by class */}
          <section className="overflow-hidden rounded-2xl border border-border bg-surface">
            <h2 className="border-b border-border px-5 py-4 font-semibold">Attendance by class</h2>
            <ul className="divide-y divide-border">
              {loading && [0, 1, 2].map((i) => <li key={i} className="px-5 py-3"><Skeleton className="h-10 w-full" /></li>)}
              {!loading && k.classes.map(({ sid, list, first }) => {
                const bad = list.some((r) => r.ppe_status === 'NON_COMPLIANT');
                const ok = list.some((r) => r.ppe_status === 'COMPLIANT');
                return (
                  <li key={sid}><Link href={`/attendance?schedule=${sid}&open=a${first.id}`} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-surface-raised/60">
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{clean(first.class_name)}</span>
                      <span className="block text-xs text-foreground-muted">{first.session_date?.slice(0, 10)} · first seen {clock(dbWall(first.detected_at))}{list.length > 1 ? ` · ${list.length} walk-bys` : ''}</span></span>
                    {first.source === 'manual' && list.length === 1 ? <span className="rounded-full bg-surface-raised px-2.5 py-1 text-xs font-semibold text-foreground-muted">Manual mark</span>
                      : bad ? <span className="inline-flex items-center gap-1 rounded-full bg-violation/15 px-2.5 py-1 text-xs font-semibold text-violation"><ShieldX className="h-3.5 w-3.5" />Lacking PPE</span>
                      : ok ? <span className="inline-flex items-center gap-1 rounded-full bg-compliant/15 px-2.5 py-1 text-xs font-semibold text-compliant"><ShieldCheck className="h-3.5 w-3.5" />Full PPE</span>
                      : <span className="rounded-full bg-surface-raised px-2.5 py-1 text-xs font-semibold text-foreground-muted">Not checked</span>}
                  </Link></li>
                );
              })}
              {!loading && state === 'ready' && k.classes.length === 0 && <li className="px-5 py-10 text-center text-sm text-foreground-muted">{role === 'teacher' ? 'Not seen in any of your classes yet.' : 'Not seen in any class yet.'}</li>}
            </ul>
          </section>
        </div>

        {/* Walk-by replays */}
        <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-surface">
          <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-4">
            <h2 className="font-semibold">Walk-by replays</h2>
            <span className="text-sm text-foreground-muted">{loading ? '' : `${events.length} clip${events.length === 1 ? '' : 's'}`}</span>
          </div>
          {detail && detail.id === evId ? <ReplayPlayer detail={detail} onClipError={refreshClip} /> : (
            <div className="pin-dark relative flex aspect-video flex-col items-center justify-center gap-2 bg-canvas p-6 text-center text-foreground">
              {loading || (evId && detailState !== 'error') ? <Skeleton className="absolute inset-0 rounded-none" />
                : detailState === 'error' ? <><AlertTriangle className="h-7 w-7 text-violation" /><p className="font-semibold">Couldn&apos;t load this replay</p><p className="text-sm text-foreground-muted">{evErr}</p></>
                : <><Clapperboard className="h-9 w-9 text-foreground-muted" strokeWidth={1.5} /><p className="font-semibold">No replays yet</p><p className="max-w-sm text-sm text-foreground-muted">Clips appear after each class recording is processed.</p></>}
            </div>
          )}
          <ul className="max-h-[320px] divide-y divide-border overflow-y-auto">
            {events.map((e) => (
              <li key={e.id}><button onClick={() => setEvId(e.id)} aria-pressed={e.id === evId}
                className={`flex w-full items-center gap-3 px-5 py-3 text-left text-sm ${e.id === evId ? 'bg-accent/10' : 'hover:bg-surface-raised/60'}`}>
                <span className="w-16 shrink-0 tabular-nums text-foreground-muted">{clock(dbWall(e.started_at))}</span>
                <span className="min-w-0 flex-1 truncate">{e.camera_name}</span>
                {e.ppe_status === 'NON_COMPLIANT' ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-violation"><ShieldX className="h-3.5 w-3.5" />No {(e.violations ?? []).map(violationLabel).join(', ')}</span>
                  : e.ppe_status === 'COMPLIANT' ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-compliant"><ShieldCheck className="h-3.5 w-3.5" />Full PPE</span>
                  : <span className="text-xs text-foreground-muted">Not checked</span>}
              </button></li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
