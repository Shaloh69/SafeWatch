'use client';
/**
 * Replays (R-14 / R-18: replaces Live Cameras; there is no live feed). Layout after video-library /
 * NVR event-review templates (class list → player with box overlay → per-class walk-by timeline +
 * event grid) per TRACK-RULES §2c; Figma's Camera page supplies the content (camera, subject,
 * instructor, time, event list). TWIN COMPONENT: identical in both apps.
 *
 * Data: the S3.0 events API (one event per walk-by: signed clip URL + per-frame box JSON). A class
 * with no events yet is either still recording or waiting for the after-class processing job; the
 * class list says which, and how many detections were already logged for it.
 */
import { useEffect, useMemo, useState } from 'react';
import CropImage from '@/components/CropImage';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, CircleHelp, Clapperboard, Film, Radio, RefreshCw, ShieldCheck, ShieldX, UserRound } from 'lucide-react';
import useDatabaseData from '@/lib/useDatabaseData';
import useEvents, { type EventSummary, type ReplayEvent } from '@/lib/useEvents';
import { type Schedule, clock, dbWall, duration, localDate, scheduleStatuses, sessionDay, timeRange, toMin, violationLabel } from '@/lib/format';
import { Skeleton } from '@/components/Skeleton';
import ReplayPlayer from '@/components/ReplayPlayer';
import LiveView from '@/components/LiveView';
import RawFootage from '@/components/RawFootage';

type Role = 'admin' | 'teacher';
type Tab = 'live' | 'recordings';
type Kind = 'all' | 'student' | 'unknown' | 'violation';
const clean = (n: string) => n.replace(/^\[FX\]\s*/, '');

function Verdict({ e }: { e: ReplayEvent }) {
  if (e.kind === 'unknown' && e.unknown_status && e.unknown_status !== 'pending')
    return <span className="text-xs font-semibold text-foreground-muted">{e.unknown_status === 'instructor' ? 'Instructor' : 'Dismissed'}</span>;
  if (e.kind === 'unknown') return <span className="inline-flex items-center gap-1 text-xs font-semibold text-pending"><CircleHelp className="h-3.5 w-3.5" />Identify</span>;
  if (e.ppe_status === 'NON_COMPLIANT') return <span className="inline-flex items-center gap-1 text-xs font-semibold text-violation"><ShieldX className="h-3.5 w-3.5" />No {(e.violations ?? []).map(violationLabel).join(', ')}</span>;
  if (e.ppe_status === 'COMPLIANT') return <span className="inline-flex items-center gap-1 text-xs font-semibold text-compliant"><ShieldCheck className="h-3.5 w-3.5" />Full PPE</span>;
  return <span className="text-xs font-semibold text-foreground-muted">PPE not checked</span>;
}

/** Class-list badge (S3.0 backlog): recording now → processing (with the measured estimate) → failed → replay count. */
function classBadge(s: EventSummary | undefined, recording: boolean): [string, string] {
  const p = s?.processing;
  if (recording) return [s?.events ? `Recording · ${s.events}` : 'Recording', 'bg-compliant/15 text-compliant'];
  if (p && p.pending > 0) return [p.estimate_s != null ? `Processing · ~${duration(p.estimate_s)}` : 'Processing', 'bg-pending/15 text-pending'];
  if (p && p.failed > 0 && !s?.events) return ['Processing failed', 'bg-violation/15 text-violation'];
  if (s && s.events > 0) return [`${s.events} replay${s.events === 1 ? '' : 's'}`, 'bg-accent/15 text-accent'];
  if (p && p.done > 0) return ['No walk-bys', 'bg-surface-raised text-foreground-muted'];
  return ['Awaiting processing', 'bg-surface-raised text-foreground-muted'];
}

export default function ReplaysView({ role }: { role: Role }) {
  const { attendance, unknowns, schedules, state, error, reload } = useDatabaseData();
  const today = localDate(new Date());
  // Only classes that have started (a future class has no recording yet), newest first.
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const classes = useMemo(() => [...schedules].filter((s) => sessionDay(s) < today || (sessionDay(s) === today && toMin(s.start_time) <= nowMin))
    .sort((a, b) => (sessionDay(b) + b.start_time).localeCompare(sessionDay(a) + a.start_time)), [schedules, today, nowMin]);
  const detections = (id: number) => attendance.filter((a) => a.schedule_id === id && a.source === 'camera').length + unknowns.filter((u) => u.schedule_id === id).length;
  const statuses = useMemo(() => scheduleStatuses(schedules.filter((s) => sessionDay(s) === today), new Date()), [schedules, today]);

  // Deep link (S6.3b): /replays?schedule=<id>&event=<id> from a Database / Unknowns detail sheet.
  const params = useSearchParams();
  const intParam = (k: string) => { const v = Number(params.get(k)); return Number.isInteger(v) && v > 0 ? v : null; };
  const [sel, setSel] = useState<number | null>(() => intParam('schedule'));
  const [kind, setKind] = useState<Kind>('all');
  const [evId, setEvId] = useState<number | null>(() => intParam('event'));
  // Live | Recordings bar (owner 2026-11-17, R-14 amended). Recordings stays the default so deep links keep working.
  const [tab, setTab] = useState<Tab>(() => (params.get('tab') === 'live' ? 'live' : 'recordings'));
  const pickTab = (t: Tab) => {
    setTab(t);
    const u = new URL(window.location.href);
    if (t === 'live') u.searchParams.set('tab', 'live'); else u.searchParams.delete('tab');
    window.history.replaceState(null, '', u.toString());
  };
  const { summary, events, listState, detail, detailState, error: evError, reload: evReload, refreshClip } = useEvents(sel, evId);
  const cls: Schedule | undefined = classes.find((c) => c.id === sel);
  // default class: the newest one that has replays, else the newest started one
  useEffect(() => {
    if (sel === null && classes.length) setSel((classes.find((c) => summary.has(c.id)) ?? classes[0]).id);
  }, [sel, classes, summary]);

  // camera filter (owner 2026-11-19: "filter both perspectives"): the cameras this class's walk-bys came from
  const [cam, setCam] = useState<number | 'all'>('all');
  useEffect(() => { setCam('all'); }, [sel]);
  const cams = useMemo(() => [...new Map(events.map((e) => [e.camera_id, e.camera_name] as const)).entries()].sort((a, b) => a[0] - b[0]), [events]);
  const shown = events.filter((e) => (cam === 'all' || e.camera_id === cam)
    && (kind === 'all' || (kind === 'violation' ? e.ppe_status === 'NON_COMPLIANT' : e.kind === kind)));
  const current = events.find((e) => e.id === evId) ?? shown[0];
  // keep the open replay in step with the list (first load, class switch, filter)
  useEffect(() => { if (current && current.id !== evId) setEvId(current.id); }, [current, evId]);
  const loading = state === 'loading';
  const live = cls ? sessionDay(cls) === today && statuses.get(cls.id) === 'active' : false;
  const proc = cls ? summary.get(cls.id)?.processing : undefined;
  const span = cls ? [toMin(cls.start_time), toMin(cls.end_time)] : [0, 1];
  const pos = (d: Date) => `${Math.min(100, Math.max(0, ((d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60 - span[0]) / (span[1] - span[0])) * 100))}%`;
  const pick = (id: number) => setEvId(id);
  // opens that walk-by's own detail sheet (Identify for an Unknown), not just the list
  const href = (e: ReplayEvent) => {
    const open = e.kind === 'unknown' && e.unknown_detection_id ? `u${e.unknown_detection_id}` : e.attendance_log_id ? `a${e.attendance_log_id}` : '';
    return `${e.kind === 'unknown' && role === 'teacher' ? '/unknowns' : '/attendance'}?schedule=${cls?.id}${open ? `&open=${open}` : ''}`;
  };

  return (
    <div className="mx-auto max-w-[1320px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-extrabold tracking-tight">Replays</h1>
          <p className="mt-1 text-[15px] text-foreground-muted">
            {tab === 'live'
              ? 'Live video of the cameras, without detection boxes. Detections come from the recordings, processed into one replay per walk-by.'
              : 'Each class is recorded, then processed into one replay per walk-by with its detections.'}
          </p>
        </div>
        {tab === 'recordings' && <button onClick={() => { reload(); evReload(); }} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Refresh</button>}
      </div>

      <div role="tablist" aria-label="Replays view" className="mt-5 inline-flex rounded-lg border border-border bg-surface p-1">
        {([['live', 'Live', Radio], ['recordings', 'Recordings', Film]] as const).map(([t, label, Icon]) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => pickTab(t)}
            className={`inline-flex h-9 items-center gap-2 rounded-md px-4 text-sm font-semibold transition-colors ${tab === t ? 'bg-accent text-on-accent' : 'text-foreground-muted hover:text-foreground'}`}>
            <Icon className="h-4 w-4" />{label}
          </button>
        ))}
      </div>

      {tab === 'live' ? <LiveView role={role} /> : <>
      {(state === 'error' || listState === 'error') && <p role="alert" className="mt-5 flex items-center gap-2 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm"><AlertTriangle className="h-4 w-4 text-violation" />{error || evError}</p>}

      <div className="mt-6 grid gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
        {/* Class list */}
        <aside className="min-w-0">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-foreground-muted">Recorded classes</h2>
          <ul className="flex gap-2 overflow-x-auto pb-1 xl:max-h-[680px] xl:flex-col xl:overflow-y-auto">
            {loading && [0, 1, 2].map((i) => <li key={i}><Skeleton className="h-16 w-64 xl:w-full" /></li>)}
            {!loading && classes.map((c) => {
              const active = c.id === cls?.id;
              const rec = sessionDay(c) === today && statuses.get(c.id) === 'active';
              const s = summary.get(c.id);
              const badge = classBadge(s, rec);
              return (
                <li key={c.id} className="shrink-0 xl:shrink">
                  <button onClick={() => { setSel(c.id); setEvId(null); setKind('all'); }} aria-pressed={active}
                    className={`w-64 rounded-xl border px-4 py-3 text-left transition-colors xl:w-full ${active ? 'border-accent/60 bg-accent/10' : 'border-border bg-surface hover:bg-surface-raised'}`}>
                    <span className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{c.subject_code ?? clean(c.class_name)}</span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge[1]}`}>{badge[0]}</span></span>
                    <span className="mt-0.5 block truncate text-xs text-foreground-muted">{sessionDay(c)} · {timeRange(c.start_time, c.end_time)}{role === 'admin' ? ` · ${c.teacher_name}` : ''}</span>
                    <span className="mt-1 block text-xs text-foreground-muted">
                      {s ? <>{s.violations > 0 && <span className="text-violation">{s.violations} lacking PPE · </span>}{s.unknowns > 0 && <span className="text-pending">{s.unknowns} unknown · </span>}{detections(c.id)} detections</> : `${detections(c.id)} detection${detections(c.id) === 1 ? '' : 's'} logged`}
                    </span>
                  </button>
                </li>
              );
            })}
            {state === 'ready' && classes.length === 0 && <li className="text-sm text-foreground-muted">No recorded classes yet.</li>}
            {state === 'error' && classes.length === 0 && <li className="text-sm text-foreground-muted">Classes couldn&apos;t be loaded.</li>}
          </ul>
        </aside>

        {/* Player + timeline */}
        <section className="min-w-0 space-y-4">
          <div className="overflow-hidden rounded-2xl border border-border bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2 truncate text-sm font-semibold"><Film className="h-4 w-4 shrink-0 text-foreground-muted" />{cls ? `${cls.subject_code ?? clean(cls.class_name)} · ${current?.camera_name ?? 'Camera'}` : 'Replays'}</p>
                {current && <p className="mt-0.5 text-xs text-foreground-muted">{clock(dbWall(current.started_at))} · <span className={current.kind === 'unknown' ? 'text-pending' : 'text-foreground'}>{current.label}</span></p>}
              </div>
              {current && <Verdict e={current} />}
            </div>

            {detail && current && detail.id === current.id ? (
              <ReplayPlayer detail={detail} onClipError={refreshClip} />
            ) : (
              <div className="pin-dark relative flex aspect-video flex-col items-center justify-center gap-3 bg-canvas p-6 text-center text-foreground">
                {(listState === 'loading' || detailState === 'loading' || (current && !detail)) && detailState !== 'error' ? <Skeleton className="absolute inset-0 rounded-none" /> : (
                  <>
                    <Clapperboard className="h-10 w-10 text-foreground-muted" strokeWidth={1.5} />
                    {state === 'error' || listState === 'error' ? <><p className="text-lg font-semibold">Replays couldn&apos;t be loaded</p><p className="max-w-md text-sm text-foreground-muted">Nothing is shown rather than a guess. Check the connection and press Refresh.</p></>
                      : detailState === 'error' ? <><p className="text-lg font-semibold">Couldn&apos;t load this replay</p><p className="max-w-md text-sm text-foreground-muted">{evError}</p></>
                      : live ? <><p className="text-lg font-semibold">Class in progress</p><p className="max-w-md text-sm text-foreground-muted">This class is being recorded. Replays appear as each finished recording segment is processed, a few minutes behind.</p></>
                      : proc && proc.pending > 0 ? <><p className="text-lg font-semibold">Processing</p><p className="max-w-md text-sm text-foreground-muted">{proc.pending} recording segment{proc.pending === 1 ? ' is' : 's are'} waiting for the offline processor{proc.estimate_s != null ? `, about ${duration(proc.estimate_s)} left` : ''}. Replays appear here as each one finishes.</p></>
                      : proc && proc.failed > 0 && !summary.get(cls!.id)?.events ? <><p className="text-lg font-semibold text-violation">Processing failed</p><p className="max-w-md text-sm text-foreground-muted">{proc.failed} recording segment{proc.failed === 1 ? '' : 's'} of this class couldn&apos;t be processed after several tries. An admin can see the error on Camera health.</p></>
                      : proc && proc.done > 0 ? <><p className="text-lg font-semibold">No walk-bys recorded</p><p className="max-w-md text-sm text-foreground-muted">This class&apos;s recording was processed and nobody walked through the camera&apos;s entrance.</p></>
                      : <><p className="text-lg font-semibold">Not processed yet</p><p className="max-w-md text-sm text-foreground-muted">The recording of this class hasn&apos;t been processed into replays yet. {cls && detections(cls.id) > 0 ? `${detections(cls.id)} detections are already logged in the Database.` : ''}</p></>}
                  </>
                )}
              </div>
            )}

            {/* class timeline with a tick per walk-by */}
            <div className="border-t border-border px-5 py-4">
              <div className="relative h-8 rounded-lg bg-canvas">
                {events.map((e) => (
                  <button key={e.id} onClick={() => pick(e.id)} aria-label={`${e.label} at ${clock(dbWall(e.started_at))}`} style={{ left: pos(dbWall(e.started_at)) }}
                    className={`absolute top-1 h-6 w-1.5 -translate-x-1/2 rounded-full ${e.kind === 'unknown' ? 'bg-pending' : e.ppe_status === 'NON_COMPLIANT' ? 'bg-violation' : e.ppe_status === 'COMPLIANT' ? 'bg-compliant' : 'bg-foreground-muted'} ${current?.id === e.id ? 'ring-2 ring-foreground ring-offset-1 ring-offset-canvas' : ''}`} />
                ))}
              </div>
              {cls && <div className="mt-1 flex justify-between text-[11px] text-foreground-muted"><span>{timeRange(cls.start_time, cls.start_time).split('-')[0]}</span><span>{events.length} walk-by{events.length === 1 ? '' : 's'}</span><span>{timeRange(cls.end_time, cls.end_time).split('-')[0]}</span></div>}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter walk-bys">
              {([['all', 'All'], ['student', 'Students'], ['unknown', 'Unknown'], ['violation', 'Lacking PPE']] as const).map(([k, l]) => (
                <button key={k} onClick={() => setKind(k)} aria-pressed={kind === k} className={`h-9 rounded-lg border px-3 text-sm ${kind === k ? 'border-accent/60 bg-accent/10' : 'border-border text-foreground-muted hover:text-foreground'}`}>{l}</button>
              ))}
              {cams.length > 1 && (
                <div className="flex flex-wrap gap-1.5 border-l border-border pl-1.5" role="group" aria-label="Filter by camera">
                  {([['all', 'All cameras'], ...cams] as const).map(([id, name]) => (
                    <button key={id} onClick={() => setCam(id)} aria-pressed={cam === id} className={`h-9 rounded-lg border px-3 text-sm ${cam === id ? 'border-accent/60 bg-accent/10' : 'border-border text-foreground-muted hover:text-foreground'}`}>{clean(String(name))}</button>
                  ))}
                </div>
              )}
            </div>
            {current && (current.kind !== 'unknown' || current.unknown_status === 'pending') && <Link href={href(current)} className="text-sm text-link underline">{current.kind === 'unknown' ? 'Identify this student' : 'Open in the Database'}</Link>}
          </div>
          <ul aria-label="Walk-bys" className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {listState === 'loading' && [0, 1, 2].map((i) => <li key={i}><Skeleton className="h-20" /></li>)}
            {listState !== 'loading' && shown.map((e) => (
              <li key={e.id}>
                <button onClick={() => pick(e.id)} aria-pressed={current?.id === e.id} className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors ${current?.id === e.id ? 'border-accent/60 bg-accent/5' : 'border-border bg-surface hover:bg-surface-raised'}`}>
                  <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-surface-raised">{e.face_crop_url ? <CropImage src={e.face_crop_url} alt="" fill sizes="56px" className="object-cover" /> : <UserRound className="absolute inset-0 m-auto h-6 w-6 text-foreground-muted" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate font-medium ${e.kind === 'unknown' ? 'text-pending' : ''}`}>{e.kind === 'unknown' ? 'Unknown student' : e.label}</span>
                    <span className="block text-xs text-foreground-muted">{clock(dbWall(e.started_at))} · {e.camera_name}</span>
                    <span className="mt-1 block"><Verdict e={e} /></span>
                  </span>
                </button>
              </li>
            ))}
            {listState === 'ready' && shown.length === 0 && <li className="col-span-full rounded-xl border border-border bg-surface px-5 py-10 text-center text-sm text-foreground-muted">{events.length === 0 ? 'No replays for this class yet.' : 'No walk-bys match this filter.'}</li>}
          </ul>
          {cls && <RawFootage scheduleId={cls.id} />}
        </section>
      </div>
      </>}
    </div>
  );
}
