'use client';
/**
 * Camera health (S6.4, admin). Layout after uptime-monitor templates (Better Stack / Uptime Kuma
 * status monitors, TRACK-RULES §2c): an overall status banner → KPI tiles → one monitor card per
 * camera with a 14-day strip, the facts that answer "is it recording, is it being processed", and
 * the class windows that produced nothing. Figma supplies the scheme only.
 * Strip colours use the emphasis pair validated for Analytics (neutral ink vs violation red, CVD
 * ΔE 14.5 dark / 10.7 light); status words always carry an icon. Recorder (MediaMTX) state and the
 * processing backlog are shown as UNKNOWN / NOT TRACKED when the API can't know them, never as fine.
 */
import { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, CameraOff, CheckCircle2, Clapperboard, Cpu, Info, ListTodo, RefreshCw, Video, XCircle,
} from 'lucide-react';
import useCameraHealth, { type Backlog, type CameraHealth, type HealthDay } from '@/lib/useCameraHealth';
import { clock, dbUtc, dbWall, duration, timeAgo, timeRange } from '@/lib/format';
import { Skeleton } from '@/components/Skeleton';
import { workerSummary, type WorkerStatus } from '@/lib/workerStatus';

const tok = (v: string, a = 1) => `rgb(var(${v}) / ${a})`;
const clean = (n: string) => n.replace(/^\[FX\]\s*/, '');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const parse = (s: string) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const dayLong = (s: string) => { const d = parse(s); return `${WD[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`; };
const dayShort = (s: string) => { const d = parse(s); return `${d.getDate()} ${MON[d.getMonth()]}`; };

const VERDICT = {
  ok: { label: 'Healthy', Icon: CheckCircle2, chip: 'bg-compliant/15 text-compliant' },
  attention: { label: 'Needs attention', Icon: AlertTriangle, chip: 'bg-pending/15 text-pending' },
  down: { label: 'Down', Icon: XCircle, chip: 'bg-violation/15 text-violation' },
} as const;

function cellStyle(d: HealthDay) {
  if (!d.classes) return { background: tok('--bg-surface-raised-rgb') };
  if (d.silent) return { background: tok('--status-violation-rgb') };
  return { background: tok('--text-muted-rgb') };
}
function cellText(d: HealthDay) {
  if (!d.classes) return `${dayLong(d.date)} · no class window`;
  return `${dayLong(d.date)} · ${d.classes} class window${d.classes > 1 ? 's' : ''} · ${d.walkbys} walk-by${d.walkbys === 1 ? '' : 's'}${d.silent ? ` · ${d.silent} with none` : ''}`;
}

function Monitor({ c, recorderKnown }: { c: CameraHealth; recorderKnown: boolean }) {
  const [hover, setHover] = useState<HealthDay | null>(null);
  const v = VERDICT[c.verdict];
  const win = c.window;
  const recording = !c.recorder.reachable ? { text: 'Recorder unreachable', sub: 'state unknown', tone: 'text-foreground-muted' }
    : win?.state === 'in_session' ? (c.recorder.publishing ? { text: 'Recording', sub: `${clean(win.class_name)} until ${timeRange(win.start_time, win.end_time).split('–')[1]?.trim() ?? ''}`, tone: 'text-compliant' }
      : { text: 'Not receiving video', sub: 'class in session', tone: 'text-violation' })
    : { text: 'Idle', sub: win ? `next window ${timeRange(win.start_time, win.end_time)}` : 'no more classes today', tone: 'text-foreground-muted' };
  const facts = [
    { k: 'Last walk-by recorded', v: c.last_walkby_at ? timeAgo(dbWall(c.last_walkby_at)) : 'never' },
    { k: 'Last processed', v: c.last_processed_at ? timeAgo(dbUtc(c.last_processed_at)) : 'never' },
    { k: `${c.status === 'online' ? 'Online' : c.status === 'error' ? 'Error' : 'Offline'} since`, v: timeAgo(dbUtc(c.status_since)) },
    { k: 'Class window', v: win ? `${win.state === 'in_session' ? 'In session' : 'Next'} · ${timeRange(win.start_time, win.end_time)}` : 'none left today' },
  ];
  return (
    <li className="rounded-2xl border border-border bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-raised">
            {c.status === 'online' ? <Video className="h-5 w-5" aria-hidden /> : <CameraOff className="h-5 w-5 text-foreground-muted" aria-hidden />}
          </span>
          <div className="min-w-0"><h3 className="truncate font-semibold">{c.name}</h3><p className="truncate text-sm text-foreground-muted">{c.location}</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {recorderKnown && <span className={`text-xs font-medium ${recording.tone}`}>{recording.text}<span className="font-normal text-foreground-muted"> · {recording.sub}</span></span>}
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${v.chip}`}><v.Icon className="h-3.5 w-3.5" aria-hidden />{v.label}</span>
        </div>
      </div>

      {/* 14-day strip: one cell per day; the readout below names the hovered/focused day */}
      <div className="mt-4">
        <div className="flex gap-[3px]" role="list" aria-label={`${c.name}: class windows per day`} onMouseLeave={() => setHover(null)}>
          {c.days.map((d) => (
            <span key={d.date} role="listitem" tabIndex={0} aria-label={cellText(d)}
              onMouseEnter={() => setHover(d)} onFocus={() => setHover(d)} onBlur={() => setHover(null)}
              className={`h-9 flex-1 rounded-[4px] outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-foreground ${hover && hover.date !== d.date ? 'opacity-60' : ''}`}
              style={cellStyle(d)} />
          ))}
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-3 text-xs text-foreground-muted">
          <span>{dayShort(c.days[0].date)}</span>
          <span className="min-w-0 truncate text-center font-medium text-foreground" aria-live="polite">{hover ? cellText(hover) : ''}</span>
          <span>Today</span>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {facts.map((f) => (
          <div key={f.k} className="rounded-xl bg-canvas p-3"><dt className="text-xs text-foreground-muted">{f.k}</dt><dd className="mt-0.5 truncate text-sm font-semibold">{f.v}</dd></div>
        ))}
      </dl>

      {(c.reasons.length > 0 || c.silent_sessions.length > 0) && (
        <div className="mt-4 rounded-xl border border-border px-4 py-3 text-sm">
          {c.reasons.map((r) => <p key={r} className="flex items-center gap-2"><AlertTriangle className={`h-4 w-4 shrink-0 ${c.verdict === 'down' ? 'text-violation' : 'text-pending'}`} aria-hidden />{r}</p>)}
          {c.silent_sessions.length > 0 && (
            <ul className="mt-2 space-y-1 text-foreground-muted">
              {c.silent_sessions.slice(0, 5).map((s) => (
                <li key={s.schedule_id} className="flex flex-wrap gap-x-2"><span className="tabular-nums">{dayLong(s.date)} · {timeRange(s.start_time, s.end_time)}</span><span className="text-foreground">{clean(s.class_name)}</span><span>· recorded nobody</span></li>
              ))}
              {c.silent_sessions.length > 5 && <li>+ {c.silent_sessions.length - 5} more</li>}
            </ul>
          )}
          <Link href="/cameras" className="mt-2 inline-block text-xs font-medium text-link hover:underline">Check the camera in Cameras</Link>
        </div>
      )}
    </li>
  );
}

/** S3.0 backlog tile: how much recorded video waits for the offline worker and whether it finishes before the next
 *  class window. Unknown is said as unknown (no measured speed yet), never as fine. */
function backlogTile(b: Backlog, w?: WorkerStatus): { value: string; foot: string; bad?: boolean } {
  if (!b.tracked) return { value: 'Not tracked', foot: b.reason };
  const failedNote = b.gave_up ? `${b.gave_up} segment${b.gave_up > 1 ? 's' : ''} failed to process` : '';
  if (b.pending_video_s === 0) {
    return b.gave_up ? { value: 'Up to date', foot: failedNote, bad: true }
      : { value: 'Up to date', foot: b.last_done_at ? `last segment processed ${timeAgo(dbWall(b.last_done_at))}` : 'nothing recorded yet' };
  }
  const video = `${duration(b.pending_video_s)} of video`;
  // R-28: a night-only worker that is off on schedule is not a failure: the queue is processed when its window opens
  if (w?.state === 'off_schedule') {
    const from = w.schedule?.window.split('-')[0] ?? '';
    return { value: b.estimate_s != null ? `~${duration(b.estimate_s)}` : `${duration(b.pending_video_s)} queued`,
      foot: failedNote || `${video} · processed from ${from}`, bad: !!b.gave_up };
  }
  // R-28: an estimate assumes a worker is running; with none (or an older API that doesn't say), no time is promised
  if (w && w.state !== 'running' && w.state !== 'untracked') return { value: `${duration(b.pending_video_s)} queued`, foot: `${video} waiting · AI worker not running`, bad: true };
  const next = b.next_window_at ? clock(dbWall(b.next_window_at)) : null;
  if (b.estimate_s == null) return { value: `${duration(b.pending_video_s)} queued`, foot: failedNote || `${video} · speed not measured yet`, bad: !!b.gave_up };
  const value = `~${duration(b.estimate_s)}`;
  if (b.keeps_up === false) return { value, foot: failedNote || `${video} · falls behind: next class opens ${next}`, bad: true };
  return { value, foot: failedNote || `${video} · ${b.keeps_up ? `done before the next class${next ? ` (${next})` : ''}` : 'no class window coming'}`, bad: !!b.gave_up };
}

/** R-28: the worker runs on another machine. A camera can record perfectly while nothing gets processed, so the worker's
 *  heartbeat gets its own line: red when it went quiet, amber when stopped / never run, a quiet line when it is fine. */
function WorkerNotice({ w }: { w: WorkerStatus }) {
  const s = workerSummary(w);
  const box = { ok: 'border-border bg-surface', bad: 'border-violation/40 bg-violation/10', warn: 'border-pending/40 bg-pending/10', muted: 'border-border bg-surface' }[s.tone];
  const icon = { ok: 'text-compliant', bad: 'text-violation', warn: 'text-pending', muted: 'text-foreground-muted' }[s.tone];
  const Icon = s.tone === 'ok' ? Cpu : s.tone === 'bad' ? XCircle : s.tone === 'warn' ? AlertTriangle : Info;
  return (
    <div className={`flex flex-wrap items-start gap-3 rounded-xl border px-4 py-3 text-sm ${box}`} data-worker-state={w.state} role={s.tone === 'bad' ? 'alert' : undefined}>
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${icon}`} aria-hidden />
      <span className="min-w-0 flex-1"><span className={`font-semibold ${s.tone === 'ok' || s.tone === 'muted' ? '' : icon}`}>{s.title}</span><span className="text-foreground-muted"> · {s.sub}</span></span>
      <Link href="/settings" className="text-xs font-medium text-link hover:underline">Detection settings</Link>
    </div>
  );
}

export default function CameraHealthView() {
  const { data, state, refreshing, error, reload } = useCameraHealth(14);
  const loading = state === 'loading' && !data;
  const failed = state === 'error';
  const d = failed ? null : data;
  const cams = d?.cameras ?? [];
  const down = cams.filter((c) => c.verdict === 'down').length;
  const attention = cams.filter((c) => c.verdict === 'attention').length;
  const online = cams.filter((c) => c.status === 'online').length;
  const windows = cams.reduce((n, c) => n + c.days.reduce((m, x) => m + x.classes, 0), 0);
  const silent = cams.reduce((n, c) => n + c.days.reduce((m, x) => m + x.silent, 0), 0);
  const processed = cams.map((c) => c.last_processed_at).filter(Boolean).map((s) => dbUtc(s!)).sort((a, b) => b.getTime() - a.getTime())[0];

  const banner = !d ? null : cams.length === 0 ? null
    : down || attention ? { Icon: down ? XCircle : AlertTriangle, tone: down ? 'border-violation/40 bg-violation/10' : 'border-pending/40 bg-pending/10', icon: down ? 'text-violation' : 'text-pending',
      text: [down && `${down} camera${down > 1 ? 's' : ''} down`, attention && `${attention} camera${attention > 1 ? 's need' : ' needs'} attention`].filter(Boolean).join(' · ') }
      : { Icon: CheckCircle2, tone: 'border-compliant/40 bg-compliant/10', icon: 'text-compliant', text: 'All cameras healthy' };

  const tiles = [
    { label: 'Cameras online', Icon: Video, value: d ? `${online}/${cams.length}` : '—', foot: d ? (cams.length - online ? `${cams.length - online} offline` : 'all online') : '' },
    { label: 'Class windows covered', Icon: Clapperboard, value: d ? (windows ? `${Math.round(((windows - silent) / windows) * 100)}%` : '—') : '—', foot: d ? (windows ? `${windows - silent} of ${windows} produced walk-bys` : 'no class windows yet') : '' },
    { label: 'Last processed', Icon: Cpu, value: d ? (processed ? timeAgo(processed) : 'never') : '—', foot: d ? 'newest walk-by written' : '' },
    { label: 'Processing backlog', Icon: ListTodo, ...(d ? backlogTile(d.backlog, d.worker) : { value: '—', foot: '' }) },
  ];

  return (
    <div className="mx-auto max-w-[1320px] space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-accent">{d ? `Last ${d.range.days} days · ${dayShort(d.range.from)} – ${dayShort(d.range.to)}` : 'Monitor'}</p>
          <h1 className="mt-1 text-[30px] font-extrabold leading-tight tracking-tight sm:text-[34px]">Camera health</h1>
          <p className="mt-1 text-[15px] text-foreground-muted">Is every camera covering its class windows, and is the footage being processed?</p>
        </div>
        <button onClick={reload} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-raised">
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden /> Refresh
        </button>
      </div>

      {failed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 text-violation" aria-hidden /> {error} Camera health can&apos;t be checked right now.
          <button onClick={reload} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Retry</button>
        </div>
      )}
      {banner && (
        <div className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold ${banner.tone}`}>
          <banner.Icon className={`h-5 w-5 ${banner.icon}`} aria-hidden />{banner.text}
        </div>
      )}
      {d?.worker && <WorkerNotice w={d.worker} />}
      {d && !d.recorder_reachable && cams.length > 0 && (
        <p className="flex items-start gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm text-foreground-muted">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>The recorder (MediaMTX) isn&apos;t reachable from the API server, so live recording state is unknown. Coverage below comes from the walk-bys in the database.</span>
        </p>
      )}

      <div className={`grid grid-cols-2 gap-3 xl:grid-cols-4 ${refreshing && d ? 'opacity-60 transition-opacity' : 'transition-opacity'}`}>
        {tiles.map(({ label, Icon, value, foot, bad }: { label: string; Icon: typeof Video; value: string; foot: string; bad?: boolean }) => (
          <div key={label} className="rounded-2xl border border-border bg-surface p-4" data-tile={label}>
            <span className="flex items-center gap-2 text-sm text-foreground-muted"><Icon className="h-4 w-4" aria-hidden />{label}</span>
            <span className={`mt-2 flex items-center gap-2 text-[26px] font-bold leading-tight ${bad && !failed ? 'text-violation' : ''}`}>{loading ? <Skeleton className="h-8 w-16" /> : failed ? <span className="text-foreground-muted">—</span> : <>{bad && <AlertTriangle className="h-5 w-5 shrink-0" aria-label="needs attention" />}{value}</>}</span>
            <span className={`mt-1 block truncate text-xs ${bad && !failed ? 'text-violation' : 'text-foreground-muted'}`} title={failed ? undefined : foot}>{failed ? 'unavailable' : foot}</span>
          </div>
        ))}
      </div>

      {!failed && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-foreground-muted">
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-[3px]" style={{ background: tok('--text-muted-rgb') }} />Class windows with walk-bys</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-[3px]" style={{ background: tok('--status-violation-rgb') }} /><CameraOff className="h-3.5 w-3.5 text-violation" aria-hidden />A class window that recorded nobody</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-[3px] border border-border" style={{ background: tok('--bg-surface-raised-rgb') }} />No class</span>
        </div>
      )}

      <ul className={`space-y-4 ${refreshing && d ? 'opacity-60 transition-opacity' : 'transition-opacity'}`}>
        {loading && [0, 1].map((i) => <li key={i}><Skeleton className="h-[220px] w-full rounded-2xl" /></li>)}
        {d && cams.length === 0 && (
          <li className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-surface px-6 py-14 text-center">
            <CameraOff className="h-10 w-10 text-foreground-muted" aria-hidden />
            <h2 className="text-lg font-semibold">No cameras yet</h2>
            <p className="max-w-md text-sm text-foreground-muted">Add a camera in Cameras; its class windows and walk-bys show up here.</p>
            <Link href="/cameras" className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-on-accent hover:bg-accent-hover">Open Cameras</Link>
          </li>
        )}
        {cams.map((c) => <Monitor key={c.id} c={c} recorderKnown={d!.recorder_reachable} />)}
      </ul>
    </div>
  );
}
