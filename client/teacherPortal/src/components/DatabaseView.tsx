'use client';
/**
 * Database: every detection (one walk-by each) with its PPE outcome, plus the Unknowns to identify.
 * Layout after shadcn's "tasks" data-table block (toolbar with search + faceted filters, row
 * actions) with a right-side detail Sheet (TRACK-RULES §2c). Content from Figma "Admin Database",
 * "Full Database", "IF UNKNOWN / IF NOT STUDENT / IF DELETE / WHEN REIDENTIFY": outcome
 * (full PPE / lacking PPE / unknown), "THIS IS … ?", Coverall · Eye shield · Steel-toe,
 * MY STUDENT / NOT MY STUDENT / INSTRUCTOR, and "Waiting for admin approval" (R-20).
 * TWIN COMPONENT: identical in both apps. Admin acts directly; a teacher files requests.
 * All data and actions go to the live APIserver (useDatabaseData).
 */
import { useEffect, useMemo, useState } from 'react';
import CropImage from '@/components/CropImage';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle, CheckCircle2, ClipboardList, Download, UserPlus, ChevronRight, CircleHelp, Clock3, GraduationCap, Hourglass, RefreshCw, Search,
  Clapperboard, Film, ShieldCheck, ShieldX, Trash2, UserCheck, UserRound, UserX, X,
} from 'lucide-react';
import useDatabaseData, { type Student, errMsg } from '@/lib/useDatabaseData';
import useRoll, { type Roll, hasStarted } from '@/lib/useRoll';
import { type Attendance, type Schedule, clock, dbWall, localDate, sessionDay, timeAgo, violationLabel } from '@/lib/format';
import { Skeleton } from '@/components/Skeleton';
import ReplayPlayer from '@/components/ReplayPlayer';
import useEvents, { type EventDetail } from '@/lib/useEvents';

type Role = 'admin' | 'teacher';
type Outcome = 'compliant' | 'violation' | 'unchecked' | 'unknown';
interface Row {
  key: string; kind: 'student' | 'unknown'; id: number; name: string; number: string | null;
  scheduleId: number | null; className: string; camera: string | null; at: Date; outcome: Outcome;
  violations: string[]; face: string | null; person: string | null; source: 'camera' | 'manual';
  events: number[];   // S6.3b: replay clip ids of this walk-by (oldest first)
  ppe: 'compliant' | 'violation' | 'unchecked';   // D-27: PPE is checked for Unknowns too
  maybe?: { id: number | null; name: string | null; distance: number | null };
  // per PPE item, from the selected walk-by's frames (2026-11-19): lets an undetermined walk-by still show what was seen
  items?: Partial<Record<ItemKey, ItemState>>;
}
type ItemKey = 'coverall' | 'eye shield' | 'steel-toe shoes';
type ItemState = 'ok' | 'missing' | 'unknown';
type Walk = { n: number; ppe: Row['ppe']; violations: string[]; items: Row['items'] };
const clean = (n: string) => n.replace(/^\[FX\]\s*/, '');
const PPE_ITEMS = [
  { key: 'coverall', label: 'Coverall' },
  { key: 'eye shield', label: 'Eye shield' },
  { key: 'steel-toe shoes', label: 'Steel-toe' },
] as const;
const OUTCOME: Record<Outcome, { label: string; chip: string }> = {
  compliant: { label: 'Full PPE', chip: 'bg-compliant/15 text-compliant' },
  violation: { label: 'Lacking PPE', chip: 'bg-violation/15 text-violation' },
  unchecked: { label: 'Not checked', chip: 'bg-surface-raised text-foreground-muted' },
  unknown: { label: 'Unknown', chip: 'bg-pending/15 text-pending' },
};

const ppeOf = (s: string | null | undefined): Row['ppe'] => (s === 'COMPLIANT' ? 'compliant' : s === 'NON_COMPLIANT' ? 'violation' : 'unchecked');

/** Status of one PPE item for a row: ok / missing / unknown */
function itemState(r: Row, item: string): ItemState {
  const seen = r.items?.[item as ItemKey];
  if (seen) return seen;
  if (r.ppe === 'compliant') return 'ok';
  if (r.ppe !== 'violation') return 'unknown';
  return r.violations.some((v) => violationLabel(v).startsWith(item.split(' ')[0])) ? 'missing' : 'ok';
}

/** Per item for one walk-by, from its box JSON (the subject's track), with the worker's rule: within a frame improper
 *  wins; an item is MISSING only if the stored verdict says so (majority, worker side), WORN if it was seen proper,
 *  else not seen. Coverall = top + bottom: missing if the verdict names either, worn only if both were seen proper. */
function itemsFromFrames(a: EventDetail['annotations'], violations: string[]): Row['items'] | undefined {
  if (!a?.frames?.length) return undefined;
  const seenProper: Record<string, boolean> = {};
  for (const f of a.frames) {
    const subj = new Set(f.boxes.filter((b) => b.cls === 'person' && b.subject).map((b) => b.track));
    if (!subj.size) continue;
    const cats: Record<string, string> = {};
    for (const b of f.boxes) {
      const m = /^(eyeshield|upper_ppe|lower_ppe|steel_toe)_(proper|improper)$/.exec(b.cls);
      if (m && subj.has(b.track) && cats[m[1]] !== 'improper') cats[m[1]] = m[2];
    }
    for (const [c, st] of Object.entries(cats)) if (st === 'proper') seenProper[c] = true;
  }
  // MISSING exactly as the rest of the sheet reads a verdict (violationLabel knows the current *_improper names and the
  // older *_missing ones); the frames only tell WORN from not seen
  const missing = (item: ItemKey) => violations.some((v) => violationLabel(v).startsWith(item.split(' ')[0]));
  const st = (item: ItemKey, proper: boolean): ItemState => (missing(item) ? 'missing' : proper ? 'ok' : 'unknown');
  return {
    'eye shield': st('eye shield', !!seenProper.eyeshield),
    'steel-toe shoes': st('steel-toe shoes', !!seenProper.steel_toe),
    coverall: st('coverall', !!seenProper.upper_ppe && !!seenProper.lower_ppe),
  };
}

function PpeIcons({ row }: { row: Row }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {PPE_ITEMS.map((it) => {
        const st = itemState(row, it.key);
        return (
          <span key={it.key} title={`${it.label}: ${st === 'ok' ? 'worn' : st === 'missing' ? 'missing' : 'not checked'}`}
            className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[11px] font-semibold ${st === 'ok' ? 'bg-compliant/15 text-compliant' : st === 'missing' ? 'bg-violation/15 text-violation' : 'bg-surface-raised text-foreground-muted'}`}>
            {st === 'ok' ? <ShieldCheck className="h-3 w-3" aria-hidden /> : st === 'missing' ? <ShieldX className="h-3 w-3" aria-hidden /> : <CircleHelp className="h-3 w-3" aria-hidden />}
            {it.label}
          </span>
        );
      })}
    </span>
  );
}

function Thumb({ url, size = 40 }: { url: string | null; size?: number }) {
  return (
    <span className="relative shrink-0 overflow-hidden rounded-lg bg-surface-raised" style={{ width: size, height: size }}>
      {url ? <CropImage src={url} alt="" fill sizes={`${size}px`} className="object-cover" /> : <UserRound className="absolute inset-0 m-auto h-1/2 w-1/2 text-foreground-muted" />}
    </span>
  );
}

function Confirm({ title, body, confirm, danger, onCancel, onConfirm, busy, children }: {
  title: string; body: string; confirm: string; danger?: boolean; busy?: boolean; onCancel: () => void; onConfirm: () => void; children?: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-label={title}>
      <button className="absolute inset-0 bg-[rgb(var(--shadow-rgb)/0.6)]" aria-label="Cancel" onClick={onCancel} />
      <div className="relative w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl animate-[sw-rise_180ms_ease-out_both]">
        <h3 className="text-lg font-semibold">{title}</h3>
        <p className="mt-2 text-sm text-foreground-muted">{body}</p>
        {children}
        <div className="mt-6 flex justify-end gap-2">
          <button onClick={onCancel} className="h-10 rounded-lg border border-border px-4 text-sm font-medium hover:bg-surface-raised">Cancel</button>
          <button onClick={onConfirm} disabled={busy}
            className={`h-10 rounded-lg px-4 text-sm font-semibold text-on-accent disabled:opacity-60 ${danger ? 'bg-violation hover:opacity-90' : 'bg-accent hover:bg-accent-hover'}`}>{busy ? 'Working…' : confirm}</button>
        </div>
      </div>
    </div>
  );
}

export default function DatabaseView({ role, initialOutcome = 'all', title = 'Database' }: { role: Role; initialOutcome?: Outcome | 'all'; title?: string }) {
  const { attendance, unknowns, schedules, students, requests, state, error, reload, actions } = useDatabaseData();
  const params = useSearchParams();
  const [q, setQ] = useState('');
  const [sched, setSched] = useState<string>(params.get('schedule') ?? 'today');
  const [outcome, setOutcome] = useState<Outcome | 'all'>(initialOutcome);
  // ?open=u<unknown id> | a<attendance id>: opens that row's sheet (deep link from Replays, S6.3b)
  const [openKey, setOpenKey] = useState<string | null>(() => (/^[ua]\d+$/.test(params.get('open') ?? '') ? params.get('open') : null));
  const today = localDate(new Date());
  const loading = state === 'loading';

  const rows = useMemo<Row[]>(() => {
    const fromAtt = attendance.map((a: Attendance): Row => ({
      key: `a${a.id}`, kind: 'student', id: a.id, name: a.student_name, number: a.student_number, scheduleId: a.schedule_id,
      className: clean(a.class_name), camera: a.camera_name, at: dbWall(a.detected_at), source: a.source,
      outcome: a.ppe_status === 'COMPLIANT' ? 'compliant' : a.ppe_status === 'NON_COMPLIANT' ? 'violation' : 'unchecked',
      violations: a.violations ?? [], face: a.face_crop_url, person: a.person_crop_url, events: a.event_ids ?? [], ppe: ppeOf(a.ppe_status),
    }));
    const fromUnk = unknowns.map((u): Row => ({
      key: `u${u.id}`, kind: 'unknown', id: u.id, name: 'Unknown student', number: null, scheduleId: u.schedule_id,
      className: u.class_name ? clean(u.class_name) : 'No class linked', camera: u.camera_name, at: dbWall(u.detected_at), source: 'camera',
      outcome: 'unknown', violations: u.violations ?? [], face: u.face_crop_url, person: u.person_crop_url, events: u.event_ids ?? [], ppe: ppeOf(u.ppe_status),
      maybe: { id: u.possible_match_student_id ?? null, name: u.possible_match_name, distance: u.possible_match_distance },
    }));
    return [...fromUnk, ...fromAtt].sort((a, b) => b.at.getTime() - a.at.getTime());
  }, [attendance, unknowns]);

  const todayIds = useMemo(() => new Set(schedules.filter((s) => sessionDay(s) === today).map((s) => s.id)), [schedules, today]);
  const scoped = rows.filter((r) => sched === 'all' ? true : sched === 'today' ? (r.scheduleId ? todayIds.has(r.scheduleId) : localDate(r.at) === today) : String(r.scheduleId) === sched);
  const counts = { all: scoped.length, compliant: 0, violation: 0, unchecked: 0, unknown: 0 } as Record<Outcome | 'all', number>;
  scoped.forEach((r) => counts[r.outcome]++);
  const shown = scoped.filter((r) => (outcome === 'all' || r.outcome === outcome)
    && (!q || `${r.name} ${r.number ?? ''} ${r.className}`.toLowerCase().includes(q.toLowerCase())));
  const open = rows.find((r) => r.key === openKey) ?? null;
  const oneClass = /^\d+$/.test(sched) ? schedules.find((s) => String(s.id) === sched) ?? null : null;
  const [marking, setMarking] = useState(false);
  // R-1: the class roll of the chosen session; refetched whenever the attendance list reloads (socket, mark, delete).
  const { roll, state: rollState, error: rollError, reload: reloadRoll } = useRoll(oneClass?.id ?? null, attendance);
  const pendingFor = (r: Row) => requests.find((x) => x.status === 'pending' && x.target_id === r.id && (r.kind === 'student' ? x.type === 'delete_attendance' : x.type === 'dismiss_unknown'));

  useEffect(() => { if (openKey && !open && state === 'ready') setOpenKey(null); }, [openKey, open, state]);

  return (
    <div className="mx-auto max-w-[1320px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-extrabold tracking-tight">{title}</h1>
          <p className="mt-1 text-[15px] text-foreground-muted">Every walk-by the camera recorded, with its PPE result. Unknown faces wait here until someone identifies them.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {oneClass && (
            <>
              <button onClick={() => setMarking(true)} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-raised"><UserPlus className="h-4 w-4" /> Mark present</button>
              <button onClick={async () => { try { await actions.exportCsv(oneClass.id, `attendance-${sessionDay(oneClass)}-${(oneClass.subject_code ?? 'class').replace(/\s+/g, '')}.csv`); toast.success('CSV downloaded'); } catch (e) { toast.error(errMsg(e)); } }}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-raised"><Download className="h-4 w-4" /> Export CSV</button>
            </>
          )}
          <button onClick={reload} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Refresh</button>
        </div>
      </div>

      {state === 'error' && (
        <div role="alert" className="mt-5 flex items-center gap-3 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 text-violation" /> {error} The detections can&apos;t load.
          <button onClick={reload} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Retry</button>
        </div>
      )}

      {/* Toolbar */}
      <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center">
        <label className="relative flex-1 lg:max-w-xs">
          <span className="sr-only">Search</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people or classes"
            className="h-10 w-full rounded-lg border border-border bg-surface pl-9 pr-3 text-sm placeholder:text-foreground-muted/70 focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/20" />
        </label>
        <label className="sr-only" htmlFor="sched">Class</label>
        <select id="sched" value={sched} onChange={(e) => setSched(e.target.value)}
          className="h-10 rounded-lg border border-border bg-surface px-3 text-sm focus:border-accent focus:outline-none">
          <option value="today">Today&apos;s classes</option>
          <option value="all">All dates</option>
          {schedules.map((s) => <option key={s.id} value={s.id}>{s.subject_code ? `${s.subject_code} · ` : ''}{clean(s.class_name)} · {sessionDay(s)}</option>)}
        </select>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Outcome">
          {(['all', 'unknown', 'violation', 'compliant', 'unchecked'] as const).map((o) => (
            <button key={o} onClick={() => setOutcome(o)} aria-pressed={outcome === o}
              className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm transition-colors ${outcome === o ? 'border-accent/60 bg-accent/10 text-foreground' : 'border-border text-foreground-muted hover:text-foreground'}`}>
              {o === 'all' ? 'All' : OUTCOME[o].label}
              <span className="rounded bg-surface-raised px-1.5 text-xs tabular-nums">{loading ? '…' : counts[o]}</span>
            </button>
          ))}
        </div>
      </div>

      {oneClass && <RollCard cls={oneClass} role={role} roll={roll} state={rollState} error={rollError} onRetry={reloadRoll}
        onMark={async (id) => { await actions.markPresent(id, oneClass.id); reload(); }} />}

      {/* Table (desktop) / cards (phone) */}
      <div className="mt-4 overflow-hidden rounded-2xl border border-border bg-surface">
        <table className="hidden w-full text-left text-sm md:table">
          <thead className="whitespace-nowrap border-b border-border bg-canvas/50 text-xs uppercase tracking-wider text-foreground-muted">
            <tr><th className="px-4 py-3 font-medium">Person</th><th className="px-4 py-3 font-medium">Class</th><th className="px-4 py-3 font-medium">Seen</th>
              <th className="px-4 py-3 font-medium">PPE</th><th className="px-4 py-3 font-medium">Outcome</th><th className="px-4 py-3" /></tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading && [0, 1, 2, 3, 4].map((i) => <tr key={i}><td colSpan={6} className="px-4 py-2"><Skeleton className="h-10 w-full" /></td></tr>)}
            {!loading && shown.map((r) => {
              const pend = pendingFor(r);
              return (
                <tr key={r.key} onClick={() => setOpenKey(r.key)} className="cursor-pointer hover:bg-surface-raised/60">
                  <td className="px-4 py-2.5"><span className="flex items-center gap-3"><Thumb url={r.face} />
                    <span className="min-w-0"><span className={`block truncate font-medium ${r.kind === 'unknown' ? 'text-pending' : ''}`}>{r.name}</span>
                      <span className="block truncate text-xs text-foreground-muted">{r.number ?? (r.maybe?.name ? `possibly ${r.maybe.name}` : '—')}</span></span></span></td>
                  <td className="px-4 py-2.5"><span className="block max-w-[220px] truncate">{r.className}</span><span className="text-xs text-foreground-muted">{r.camera ?? 'manual mark'}</span></td>
                  <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{clock(r.at)}<span className="block text-xs text-foreground-muted">{timeAgo(r.at)}</span></td>
                  <td className="px-4 py-2.5"><PpeIcons row={r} /></td>
                  <td className="px-4 py-2.5"><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${OUTCOME[r.outcome].chip}`}>{OUTCOME[r.outcome].label}</span>
                    {pend && <span className="ml-1.5 inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-surface-raised px-2 py-1 text-xs text-foreground-muted"><Hourglass className="h-3 w-3" />awaiting admin</span>}</td>
                  <td className="px-4 py-2.5 text-right"><span className="inline-flex items-center gap-1 text-xs font-medium text-foreground-muted">{r.kind === 'unknown' ? 'Identify' : 'View'} <ChevronRight className="h-4 w-4" /></span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <ul className="divide-y divide-border md:hidden">
          {loading && [0, 1, 2].map((i) => <li key={i} className="p-3"><Skeleton className="h-14 w-full" /></li>)}
          {!loading && shown.map((r) => (
            <li key={r.key}><button onClick={() => setOpenKey(r.key)} className="flex w-full items-center gap-3 p-3 text-left hover:bg-surface-raised/60">
              <Thumb url={r.face} size={48} />
              <span className="min-w-0 flex-1"><span className={`block truncate font-medium ${r.kind === 'unknown' ? 'text-pending' : ''}`}>{r.name}</span>
                <span className="block truncate text-xs text-foreground-muted">{r.className} · {clock(r.at)}</span></span>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${OUTCOME[r.outcome].chip}`}>{OUTCOME[r.outcome].label}</span>
            </button></li>
          ))}
        </ul>
        {!loading && state !== 'error' && shown.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <CheckCircle2 className="h-9 w-9 text-compliant" />
            <p className="font-medium">{outcome === 'unknown' ? 'No unknown faces to identify' : 'No detections match'}</p>
            <p className="text-sm text-foreground-muted">{q || outcome !== 'all' ? 'Try clearing the search or filters.' : 'Nothing was recorded for this selection.'}</p>
          </div>
        )}
      </div>
      {!loading && <p className="mt-3 text-xs text-foreground-muted">Showing {shown.length} of {scoped.length} detections</p>}

      {marking && oneClass && (
        <MarkPresent cls={oneClass} students={students} roll={roll} presentIds={new Set(attendance.filter((a) => a.schedule_id === oneClass.id).map((a) => a.student_id))}
          onClose={() => setMarking(false)} onSubmit={async (id) => { await actions.markPresent(id, oneClass.id); reload(); }} />
      )}
      {open && <DetailSheet row={open} role={role} students={students} pending={!!pendingFor(open)} actions={actions} onClose={() => setOpenKey(null)} onDone={reload} />}
    </div>
  );
}

function MarkPresent({ cls, students, roll, presentIds, onClose, onSubmit }: {
  cls: { class_name: string; subject_code?: string | null }; students: Student[]; roll: Roll | null; presentIds: Set<number>; onClose: () => void; onSubmit: (id: number) => Promise<void>;
}) {
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  // R-1: the class list's absentees first (they may be pre-registered, with no face yet), then everyone else not seen.
  const listed = roll?.has_roster ? roll.students.filter((s) => s.status === 'absent') : [];
  const listedIds = new Set(listed.map((s) => s.id));
  const others = students.filter((s) => s.is_enrolled && s.name !== 'Unknown' && !presentIds.has(s.id) && !listedIds.has(s.id));
  const opt = (s: { id: number; name: string; student_number: string | null }) => <option key={s.id} value={s.id}>{clean(s.name)}{s.student_number ? ` · ${s.student_number}` : ''}</option>;
  return (
    <Confirm title="Mark a student present" confirm="Mark present" busy={busy} onCancel={onClose}
      body={`For when the camera missed someone in ${cls.subject_code ?? clean(cls.class_name)}. Recorded as a manual mark with no PPE check.`}
      onConfirm={async () => { if (!pick) return; setBusy(true); try { await onSubmit(Number(pick)); toast.success('Marked present'); onClose(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); } }}>
      <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Student" className="mt-4 h-10 w-full rounded-lg border border-border bg-canvas px-3 text-sm">
        <option value="">{listed.length || others.length ? 'Choose a student not yet seen…' : 'Everyone enrolled is already present'}</option>
        {listed.length > 0 ? (
          <>
            <optgroup label="On the class list">{listed.map(opt)}</optgroup>
            {others.length > 0 && <optgroup label="Not on the class list">{others.map(opt)}</optgroup>}
          </>
        ) : others.map(opt)}
      </select>
    </Confirm>
  );
}

const initials = (n: string) => clean(n).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

/** R-1 / D-6: the roll of one session against its class list: present / absent (or "expected" before the start) /
 *  seen but not on the list, with a quick manual mark for an absentee. No list = no absentees, said plainly. */
function RollCard({ cls, role, roll, state, error, onRetry, onMark }: {
  cls: Schedule; role: Role; roll: Roll | null; state: string; error: string; onRetry: () => void; onMark: (id: number) => Promise<void>;
}) {
  const [busyId, setBusyId] = useState<number | null>(null);
  const started = hasStarted(cls);
  if (state === 'error') {
    return (
      <div role="alert" className="mt-4 flex items-center gap-3 rounded-2xl border border-violation/40 bg-violation/10 px-5 py-3 text-sm">
        <AlertTriangle className="h-4 w-4 shrink-0 text-violation" /> {error} The class roll can&apos;t load.
        <button onClick={onRetry} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Retry</button>
      </div>
    );
  }
  if (!roll) return <Skeleton className="mt-4 h-[104px] w-full rounded-2xl" />;
  if (!roll.has_roster) {
    return (
      <div className="mt-4 flex items-start gap-3 rounded-2xl border border-dashed border-border bg-surface px-5 py-4 text-sm">
        <ClipboardList className="mt-0.5 h-5 w-5 shrink-0 text-foreground-muted" strokeWidth={1.75} />
        <div>
          <p className="font-medium">No class list for this session</p>
          <p className="mt-0.5 text-foreground-muted">
            Only who was seen can be counted ({roll.counts.present}), not who is absent.{' '}
            {role === 'admin' ? <>Set the list in <Link href="/schedules" className="font-medium text-link underline">Schedules</Link>.</> : 'Ask the admin to set the class list.'}
          </p>
        </div>
      </div>
    );
  }
  const { roster, present, absent, not_on_roster: extra } = roll.counts;
  const pct = roster ? Math.round((present / roster) * 100) : 0;
  const absentees = roll.students.filter((s) => s.status === 'absent');
  const extras = roll.students.filter((s) => s.status === 'not_on_roster');
  const tiles: [string, number, string][] = [
    ['Present', present, 'text-compliant'],
    [started ? 'Absent' : 'Expected', absent, started && absent ? 'text-violation' : 'text-foreground-muted'],
    ['Not on list', extra, extra ? 'text-pending' : 'text-foreground-muted'],
  ];
  return (
    <section aria-label="Class roll" className="mt-4 rounded-2xl border border-border bg-surface p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-foreground-muted">Class roll</p>
          <p className="mt-1 text-[26px] font-bold leading-none tabular-nums">{present}<span className="ml-1.5 text-[15px] font-medium text-foreground-muted">of {roster} on the list present</span></p>
          <div className="mt-3 h-2 max-w-md overflow-hidden rounded-full bg-surface-raised" role="progressbar" aria-label="Share of the class list present" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-compliant transition-[width] duration-500 ease-out" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-2 sm:w-[360px]">
          {tiles.map(([k, v, tone]) => (
            <div key={k} className="rounded-xl bg-canvas px-3 py-2.5">
              <dt className="truncate text-xs text-foreground-muted">{k}</dt>
              <dd className={`mt-0.5 text-xl font-bold tabular-nums ${tone}`}>{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      {absentees.length > 0 ? (
        <div className="mt-4 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">{started ? 'Absent' : 'Expected'} <span className="font-normal text-foreground-muted">· {started ? 'on the list, not seen by the camera and not marked present' : 'the class hasn’t started yet'}</span></h3>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {absentees.map((s) => (
              <li key={s.id} className="flex items-center gap-3 rounded-xl border border-border px-3 py-2">
                <span aria-hidden className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${started ? 'bg-violation/15 text-violation' : 'bg-surface-raised text-foreground-muted'}`}>{initials(s.name)}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{clean(s.name)}</span><span className="block truncate text-xs tabular-nums text-foreground-muted">{s.student_number ?? 'no student no.'}</span></span>
                {started && (
                  <button disabled={busyId !== null} aria-label={`Mark ${clean(s.name)} present`}
                    onClick={async () => { setBusyId(s.id); try { await onMark(s.id); toast.success(`${clean(s.name)} marked present`); } catch (e) { toast.error(errMsg(e)); } finally { setBusyId(null); } }}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-semibold hover:bg-surface-raised disabled:opacity-50">
                    <UserCheck className="h-3.5 w-3.5" />{busyId === s.id ? 'Saving…' : 'Mark present'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-4 flex items-center gap-2 border-t border-border pt-4 text-sm text-foreground-muted"><CheckCircle2 className="h-4 w-4 text-compliant" /> Everyone on the class list is present.</p>
      )}
      {extras.length > 0 && (
        <p className="mt-3 text-xs text-foreground-muted"><span className="font-semibold text-pending">Not on the class list:</span> {extras.map((s) => clean(s.name)).join(', ')} {extras.length === 1 ? 'was' : 'were'} seen or marked in this session.</p>
      )}
    </section>
  );
}

function DetailSheet({ row, role, students, pending, actions, onClose, onDone }: {
  row: Row; role: Role; students: Student[]; pending: boolean; onClose: () => void; onDone: () => void;
  actions: ReturnType<typeof useDatabaseData>['actions'];
}) {
  const [mode, setMode] = useState<'mine' | 'notmine' | 'instructor' | null>(null);
  const [pick, setPick] = useState<string>(row.maybe?.id ? String(row.maybe.id) : '');
  const [newName, setNewName] = useState('');
  const [newNo, setNewNo] = useState('');
  const [confirm, setConfirm] = useState<null | 'delete' | 'dismiss' | 'instructor'>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  // 2026-11-19 (owner: the replay said 'lacking PPE', the list said 'Not checked'): a student's PPE check follows the
  // walk-by shown in the replay (the attendance row only carries the walk-by that created it)
  const [walk, setWalk] = useState<Walk | null>(null);
  const shownPpe: Row = walk ? { ...row, ppe: walk.ppe, violations: walk.violations, items: walk.items } : row;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !confirm) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [confirm, onClose]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); toast.success(ok); setConfirm(null); onDone(); if (!ok.startsWith('Request')) onClose(); }
    catch (e) { toast.error(errMsg(e)); }
    finally { setBusy(false); }
  }

  const enrolled = students.filter((s) => s.is_enrolled && s.name !== 'Unknown');
  const isUnknown = row.kind === 'unknown';

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={isUnknown ? 'Identify unknown student' : `Detection: ${row.name}`}>
      <button className="absolute inset-0 bg-[rgb(var(--shadow-rgb)/0.55)]" aria-label="Close" onClick={onClose} />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-[480px] flex-col border-l border-border bg-surface shadow-2xl animate-[sw-sheet-r_220ms_ease-out_both]">
        <header className="flex items-start gap-3 border-b border-border p-5">
          <div className="min-w-0 flex-1">
            <p className={`text-xs font-semibold uppercase tracking-[0.14em] ${isUnknown ? 'text-pending' : 'text-foreground-muted'}`}>{isUnknown ? 'Unknown student' : 'Detection'}</p>
            <h2 className="mt-1 truncate text-2xl font-bold">{isUnknown ? 'Who is this?' : row.name}</h2>
            <p className="mt-1 text-sm text-foreground-muted">{row.className} · {clock(row.at)} · {row.camera ?? 'manual mark'}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-surface-raised"><X className="h-5 w-5" /></button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* S6.3b: the walk-by itself (replay clip + boxes), so the person is seen walking, not just a crop. */}
          <WalkByReplay row={row} onWalk={setWalk} />

          {row.events.length ? (
            /* the clip is the main evidence: the crops shrink to a strip so the actions stay above the fold */
            <div className="flex items-center gap-3">
              {[['Face', row.face, 'w-16'], ['Full body', row.person, 'w-12']].map(([label, url, w]) => (
                <figure key={label} className={`relative h-16 ${w} shrink-0 overflow-hidden rounded-lg border border-border bg-canvas`}>
                  {url ? <CropImage src={url} alt={`${label} crop`} fill sizes="64px" className="object-cover" /> : <UserRound className="absolute inset-0 m-auto h-1/2 w-1/2 text-foreground-muted" />}
                </figure>
              ))}
              <p className="text-xs text-foreground-muted">Face and full-body crops from the sharpest frame of this walk-by.</p>
            </div>
          ) : (row.face || row.person) && (
            <div className="grid grid-cols-[1fr_1.4fr] items-start gap-3">
              {[['Face', row.face], ['Full body', row.person]].map(([label, url]) => (
                <figure key={label} className="overflow-hidden rounded-xl border border-border bg-canvas">
                  <div className="relative aspect-[3/4]">{url ? <CropImage src={url} alt={`${label} crop`} fill sizes="240px" className="object-cover" /> : <span className="absolute inset-0 flex items-center justify-center text-xs text-foreground-muted">no image</span>}</div>
                  <figcaption className="px-3 py-2 text-xs text-foreground-muted">{label}</figcaption>
                </figure>
              ))}
            </div>
          )}

          {!isUnknown && (
            <section>
              <h3 className="text-sm font-semibold">PPE check</h3>
              {walk && row.events.length > 1 && <p className="mt-0.5 text-xs text-foreground-muted">On walk-by {walk.n}, the one in the replay above.</p>}
              <PpeList row={shownPpe} />
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-canvas p-3"><dt className="text-xs text-foreground-muted">Attendance</dt><dd className="mt-0.5 font-medium">Present{row.source === 'manual' ? ' (manual)' : ''}</dd></div>
                <div className="rounded-xl bg-canvas p-3"><dt className="text-xs text-foreground-muted">Student no.</dt><dd className="mt-0.5 font-medium tabular-nums">{row.number ?? '—'}</dd></div>
              </dl>
            </section>
          )}

          {isUnknown && (
            <section>
              {row.maybe?.name && (
                <button onClick={() => { setMode('mine'); setPick(String(row.maybe?.id ?? '')); }}
                  className="mb-4 flex w-full items-center gap-3 rounded-xl border border-pending/40 bg-pending/10 px-4 py-3 text-left text-sm hover:bg-pending/15">
                  <CircleHelp className="h-5 w-5 shrink-0 text-pending" />
                  <span className="flex-1">This might be <b>{row.maybe.name}</b>.<span className="block text-xs text-foreground-muted">A close but uncertain face match. Confirm only if you recognise them.</span></span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
              <h3 className="text-sm font-semibold">Who walked past?</h3>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {([['mine', 'My student', UserCheck], ['notmine', 'Not my student', UserX], ['instructor', 'Instructor', GraduationCap]] as const).map(([m, label, Icon]) => (
                  <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-xs font-semibold transition-colors ${mode === m ? 'border-accent bg-accent/10' : 'border-border hover:bg-surface-raised'}`}>
                    <Icon className="h-5 w-5" />{label}
                  </button>
                ))}
              </div>

              {mode === 'mine' && (
                <div className="mt-4 space-y-3 rounded-xl border border-border p-4">
                  <label className="block text-sm font-medium" htmlFor="pick">Existing student</label>
                  <select id="pick" value={pick} onChange={(e) => setPick(e.target.value)} className="h-10 w-full rounded-lg border border-border bg-canvas px-3 text-sm">
                    <option value="">New student (type the name below)</option>
                    {enrolled.map((s) => <option key={s.id} value={s.id}>{s.name}{s.student_number ? ` · ${s.student_number}` : ''}</option>)}
                  </select>
                  {!pick && (
                    <div className="grid grid-cols-[1.4fr_1fr] gap-2">
                      <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Full name" aria-label="Full name" className="h-10 rounded-lg border border-border bg-canvas px-3 text-sm" />
                      <input value={newNo} onChange={(e) => setNewNo(e.target.value)} placeholder="Student no." aria-label="Student number" className="h-10 rounded-lg border border-border bg-canvas px-3 text-sm" />
                    </div>
                  )}
                  <p className="text-xs text-foreground-muted">Their face is saved so the camera recognises them next time they walk past.</p>
                  <button disabled={busy || (!pick && !newName.trim())}
                    onClick={() => run(() => actions.enroll(row.id, pick ? { existing_student_id: Number(pick) } : { name: newName.trim(), student_number: newNo.trim() || undefined }), 'Student identified')}
                    className="h-10 w-full rounded-lg bg-accent text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50">{busy ? 'Saving…' : 'Confirm identity'}</button>
                </div>
              )}
              {mode === 'notmine' && (
                <div className="mt-4 rounded-xl border border-border p-4 text-sm">
                  {pending ? <p className="flex items-center gap-2 text-foreground-muted"><Hourglass className="h-4 w-4" /> Waiting for admin approval.</p> : (
                    <>
                      <p className="text-foreground-muted">{role === 'admin' ? 'Dismiss this face: no student record is created.' : 'Ask the admin to dismiss this face (R-20). It stays in the list until they approve.'}</p>
                      <button onClick={() => setConfirm('dismiss')} className="mt-3 h-10 w-full rounded-lg border border-border font-semibold hover:bg-surface-raised">{role === 'admin' ? 'Dismiss' : 'Request dismissal'}</button>
                    </>
                  )}
                </div>
              )}
              {mode === 'instructor' && (
                <div className="mt-4 rounded-xl border border-border p-4 text-sm">
                  <p className="text-foreground-muted">Mark this sighting as an instructor walking past. It leaves the queue and does not count as attendance.</p>
                  <button onClick={() => setConfirm('instructor')} className="mt-3 h-10 w-full rounded-lg bg-accent font-semibold text-on-accent hover:bg-accent-hover">Mark as instructor</button>
                </div>
              )}
            </section>
          )}

          {isUnknown && (
            <section>
              <h3 className="text-sm font-semibold">PPE check</h3>
              <p className="mt-0.5 text-xs text-foreground-muted">{walk && row.events.length > 1 ? `On walk-by ${walk.n}, the one in the replay above.` : 'Checked on this walk-by, before they were named.'}</p>
              <PpeList row={shownPpe} />
            </section>
          )}
        </div>

        {!isUnknown && (
          <footer className="border-t border-border p-5">
            {pending ? (
              <p className="flex items-center gap-2 rounded-lg bg-surface-raised px-4 py-3 text-sm text-foreground-muted"><Clock3 className="h-4 w-4" /> Deletion requested · waiting for admin approval</p>
            ) : (
              <button onClick={() => setConfirm('delete')} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-violation/50 text-sm font-semibold text-violation hover:bg-violation/10">
                <Trash2 className="h-4 w-4" /> {role === 'admin' ? 'Delete detection' : 'Request deletion'}
              </button>
            )}
          </footer>
        )}
      </aside>

      {confirm === 'delete' && (
        <Confirm danger title={role === 'admin' ? 'Delete this detection?' : 'Ask the admin to delete it?'}
          body={role === 'admin' ? `${row.name}'s walk-by at ${clock(row.at)} is removed from attendance. This can't be undone.` : 'The admin reviews your request. The detection stays until they approve.'}
          confirm={role === 'admin' ? 'Delete' : 'Send request'} busy={busy} onCancel={() => setConfirm(null)}
          onConfirm={() => run(() => role === 'admin' ? actions.deleteAttendance(row.id) : actions.request('delete_attendance', row.id, reason || undefined), role === 'admin' ? 'Detection deleted' : 'Request sent to the admin')}>
          {role === 'teacher' && <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder="Why? (optional)" aria-label="Reason" className="mt-4 w-full rounded-lg border border-border bg-canvas p-3 text-sm" />}
        </Confirm>
      )}
      {confirm === 'dismiss' && (
        <Confirm title={role === 'admin' ? 'Dismiss this unknown face?' : 'Ask the admin to dismiss it?'}
          body={role === 'admin' ? 'It leaves the queue. No student record is created.' : 'It stays in your queue until the admin approves.'}
          confirm={role === 'admin' ? 'Dismiss' : 'Send request'} busy={busy} onCancel={() => setConfirm(null)}
          onConfirm={() => run(() => role === 'admin' ? actions.dismiss(row.id) : actions.request('dismiss_unknown', row.id, reason || undefined), role === 'admin' ? 'Unknown dismissed' : 'Request sent to the admin')}>
          {role === 'teacher' && <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder="Why? (optional)" aria-label="Reason" className="mt-4 w-full rounded-lg border border-border bg-canvas p-3 text-sm" />}
        </Confirm>
      )}
      {confirm === 'instructor' && (
        <Confirm title="Mark as instructor?" body="This sighting leaves the unknown queue and is not counted as a student." confirm="Mark as instructor" busy={busy}
          onCancel={() => setConfirm(null)} onConfirm={() => run(() => actions.instructor(row.id), 'Marked as instructor')} />
      )}
    </div>
  );
}

/** The replay clip(s) of one walk-by inside the detail sheet (S6.3b, R-14/R-15). Same player and
 *  signed-clip flow as the Replays page; names relabel live after an Unknown is named. */
function WalkByReplay({ row, onWalk }: { row: Row; onWalk?: (w: Walk | null) => void }) {
  const [idx, setIdx] = useState(0);
  const evId = row.events[Math.min(idx, row.events.length - 1)] ?? null;
  const { detail, detailState, error, refreshClip } = useEvents(null, evId);
  // tell the sheet which walk-by's verdict is on screen (its PPE check shows the same)
  useEffect(() => {
    if (!onWalk) return;
    onWalk(detail && detail.id === evId ? { n: Math.min(idx, row.events.length - 1) + 1, ppe: ppeOf(detail.ppe_status), violations: detail.violations ?? [],
      items: itemsFromFrames(detail.annotations, detail.violations ?? []) } : null);
  }, [detail, evId, idx, row.events.length, onWalk]);

  if (!row.events.length) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-dashed border-border px-4 py-3 text-sm text-foreground-muted">
        <Clapperboard className="h-5 w-5 shrink-0" strokeWidth={1.5} />
        <span>{row.source === 'manual' ? 'Marked by hand, so there is no replay clip.' : 'No replay clip yet. The class recording hasn’t been processed.'}</span>
      </div>
    );
  }
  return (
    <section aria-label="Walk-by replay">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Film className="h-4 w-4 text-foreground-muted" />Walk-by replay</h3>
        <Link href={`/replays?schedule=${row.scheduleId ?? ''}&event=${evId}`} className="text-xs font-medium text-link underline">Open in Replays</Link>
      </div>
      {row.events.length > 1 && (
        <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Walk-bys">
          {row.events.map((id, i) => (
            <button key={id} onClick={() => setIdx(i)} aria-pressed={i === idx}
              className={`h-8 rounded-lg border px-3 text-xs font-semibold ${i === idx ? 'border-accent/60 bg-accent/10' : 'border-border text-foreground-muted hover:text-foreground'}`}>Walk-by {i + 1}</button>
          ))}
        </div>
      )}
      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        {detail && detail.id === evId ? <ReplayPlayer detail={detail} onClipError={refreshClip} /> : (
          <div className="pin-dark relative flex aspect-video flex-col items-center justify-center gap-2 bg-canvas p-4 text-center text-foreground">
            {detailState === 'error' ? <><AlertTriangle className="h-6 w-6 text-violation" /><p className="text-sm font-semibold">Couldn&apos;t load this replay</p><p className="text-xs text-foreground-muted">{error}</p></>
              : <Skeleton className="absolute inset-0 rounded-none" />}
          </div>
        )}
      </div>
    </section>
  );
}

/** The three PPE items for one walk-by (students and Unknowns alike, D-27). */
function PpeList({ row }: { row: Row }) {
  return (
    <ul className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border">
      {PPE_ITEMS.map((it) => {
        const s = itemState(row, it.key);
        return (
          <li key={it.key} className="flex items-center gap-3 px-4 py-3 text-sm">
            {s === 'ok' ? <ShieldCheck className="h-5 w-5 text-compliant" /> : s === 'missing' ? <ShieldX className="h-5 w-5 text-violation" /> : <CircleHelp className="h-5 w-5 text-foreground-muted" />}
            <span className="flex-1">{it.label}</span>
            <span className={`text-xs font-semibold ${s === 'ok' ? 'text-compliant' : s === 'missing' ? 'text-violation' : 'text-foreground-muted'}`}>{s === 'ok' ? 'Worn' : s === 'missing' ? 'Missing' : row.items ? 'Not seen' : 'Not checked'}</span>
          </li>
        );
      })}
    </ul>
  );
}
