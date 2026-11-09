'use client';
/**
 * Cameras (admin). Layout after device-fleet / IoT console templates (status summary, device card
 * grid, add sheet) per TRACK-RULES §2c. Figma has no camera-management frame (FIGMA-INVENTORY:
 * "probably under Settings"); built in Figma's scheme. No live view (R-14): the tile shows status.
 * Data/actions: live APIserver (/api/cameras incl. PUT status / DELETE with the history 409).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Cctv, Footprints, MapPin, Plus, RefreshCw, Trash2, Video, X } from 'lucide-react';
import api from '@/lib/api';
import { errMsg } from '@/lib/useDatabaseData';
import { type Attendance, type Camera, type Schedule, dbWall, localDate, sessionDay, timeAgo, timeRange } from '@/lib/format';
import { Skeleton } from '@/components/Skeleton';
import EntranceRegionEditor, { type Region } from '@/components/EntranceRegionEditor';

type Cam = Camera & { stream_url?: string | null; updated_at: string; entrance_region?: Region | null };
const STATUS = { online: ['Online', 'bg-compliant', 'text-compliant'], offline: ['Offline', 'bg-idle', 'text-foreground-muted'], error: ['Error', 'bg-violation', 'text-violation'] } as const;

export default function CamerasView() {
  const [cams, setCams] = useState<Cam[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [confirmDel, setConfirmDel] = useState<number | null>(null);
  const [regionFor, setRegionFor] = useState<Cam | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, s, a] = await Promise.all([api.get<Cam[]>('/api/cameras'), api.get<Schedule[]>('/api/schedules'), api.get<Attendance[]>('/api/attendance')]);
      setCams(c.data); setSchedules(s.data); setAttendance(a.data); setState('ready'); setError('');
    } catch (e) { setError(errMsg(e)); setState((x) => (x === 'ready' ? 'ready' : 'error')); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const today = localDate(new Date());
  const info = useMemo(() => new Map(cams.map((c) => {
    const rows = attendance.filter((a) => a.camera_name === c.name);
    const last = rows.reduce<Attendance | undefined>((m, a) => (!m || dbWall(a.detected_at) > dbWall(m.detected_at) ? a : m), undefined);
    return [c.id, { classes: schedules.filter((s) => sessionDay(s) === today && s.camera_ids.includes(c.id)), today: rows.filter((a) => localDate(dbWall(a.detected_at)) === today).length, last }];
  })), [cams, schedules, attendance, today]);

  async function setStatus(c: Cam, status: Cam['status']) {
    setBusy(c.id);
    try { await api.put(`/api/cameras/${c.id}/status`, { status }); toast.success(`${c.name} set to ${status}`); load(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); }
  }
  async function remove(c: Cam) {
    setBusy(c.id);
    try { await api.delete(`/api/cameras/${c.id}`); toast.success(`${c.name} removed`); setConfirmDel(null); load(); }
    catch (e) { toast.error(errMsg(e)); setConfirmDel(null); } finally { setBusy(null); }
  }
  const loading = state === 'loading';
  const count = (s: Cam['status']) => cams.filter((c) => c.status === s).length;

  return (
    <div className="mx-auto max-w-[1320px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-extrabold tracking-tight">Cameras</h1>
          <p className="mt-1 text-[15px] text-foreground-muted">Each camera records only during its classes. Footage is processed after class into replays; there is no live view.</p>
        </div>
        <button onClick={() => setAdding(true)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover"><Plus className="h-4 w-4" /> Add camera</button>
      </div>
      {state === 'error' && (
        <div role="alert" className="mt-5 flex items-center gap-3 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 text-violation" /> {error} Camera status is unknown right now.
          <button onClick={load} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Retry</button>
        </div>
      )}

      <div className="mt-6 grid grid-cols-3 gap-3 sm:max-w-xl">
        {(['online', 'offline', 'error'] as const).map((s) => (
          <div key={s} className="rounded-2xl border border-border bg-surface p-4">
            <p className="flex items-center gap-2 text-sm text-foreground-muted"><span className={`h-2 w-2 rounded-full ${STATUS[s][1]}`} />{STATUS[s][0]}</p>
            <div className="mt-1 text-[28px] font-bold tabular-nums">{loading ? <Skeleton className="h-8 w-10" /> : state === 'error' ? '—' : count(s)}</div>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {loading && [0, 1, 2].map((i) => <Skeleton key={i} className="h-[330px] rounded-2xl" />)}
        {!loading && cams.map((c) => {
          const i = info.get(c.id)!;
          const [label, dot, text] = STATUS[c.status];
          return (
            <article key={c.id} className="overflow-hidden rounded-2xl border border-border bg-surface">
              <div className="pin-dark relative flex h-36 items-center justify-center bg-canvas">
                <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'repeating-linear-gradient(0deg, rgb(var(--text-primary-rgb)) 0 1px, transparent 1px 4px)' }} />
                <Cctv className={`h-12 w-12 ${c.status === 'online' ? 'text-foreground' : 'text-foreground-muted'}`} strokeWidth={1.25} />
                <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-surface-raised px-2.5 py-1 text-xs font-semibold text-foreground">
                  <span className={`h-2 w-2 rounded-full ${dot} ${c.status === 'online' ? 'animate-pulse' : ''}`} />{label}</span>
                {i.classes.length > 0 && <span className="absolute right-3 top-3 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-on-accent">{i.classes.length} class{i.classes.length > 1 ? 'es' : ''} today</span>}
              </div>
              <div className="p-5">
                <h2 className="truncate text-[17px] font-semibold">{c.name}</h2>
                <p className="mt-0.5 flex items-center gap-1.5 truncate text-sm text-foreground-muted"><MapPin className="h-3.5 w-3.5 shrink-0" />{c.location}</p>
                <p className="mt-1 truncate font-mono text-xs text-foreground-muted" title="Password hidden">{c.stream_url ?? 'no stream URL set'}</p>
                <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-xl bg-canvas p-3"><dt className="text-xs text-foreground-muted">Detections today</dt><dd className="mt-0.5 font-semibold tabular-nums">{i.today}</dd></div>
                  <div className="rounded-xl bg-canvas p-3"><dt className="text-xs text-foreground-muted">Last sighting</dt><dd className="mt-0.5 truncate font-semibold">{i.last ? timeAgo(dbWall(i.last.detected_at)) : 'never'}</dd></div>
                </dl>
                <div className="mt-2 flex items-center gap-2 rounded-xl bg-canvas px-3 py-2 text-sm">
                  <Footprints className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden />
                  <span className="min-w-0 flex-1 truncate"><span className="text-xs text-foreground-muted">Entrance region </span>
                    <span className="font-semibold" data-testid={`region-state-${c.id}`}>{c.entrance_region ? `${c.entrance_region.length} corners` : 'Whole frame'}</span></span>
                  <button onClick={() => setRegionFor(c)} className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-accent hover:bg-surface-raised">{c.entrance_region ? 'Edit' : 'Draw'}</button>
                </div>
                {i.classes.length > 0 && <p className="mt-3 truncate text-xs text-foreground-muted">Today: {i.classes.map((s) => `${s.subject_code ?? 'class'} ${timeRange(s.start_time, s.end_time)}`).join(' · ')}</p>}
                <div className="mt-4 flex items-center gap-2">
                  <div className="inline-flex flex-1 rounded-lg border border-border bg-canvas p-0.5" role="group" aria-label={`Status of ${c.name}`}>
                    {(['online', 'offline', 'error'] as const).map((s) => (
                      <button key={s} disabled={busy === c.id} onClick={() => s !== c.status && setStatus(c, s)} aria-pressed={c.status === s}
                        className={`h-8 flex-1 rounded-md text-xs font-medium ${c.status === s ? `bg-surface-raised ${STATUS[s][2]}` : 'text-foreground-muted hover:text-foreground'}`}>{STATUS[s][0]}</button>
                    ))}
                  </div>
                  {confirmDel === c.id
                    ? <button onClick={() => remove(c)} className="h-9 rounded-lg bg-violation px-3 text-xs font-semibold text-on-accent">Confirm</button>
                    : <button onClick={() => setConfirmDel(c.id)} aria-label={`Remove ${c.name}`} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-foreground-muted hover:border-violation/50 hover:text-violation"><Trash2 className="h-4 w-4" /></button>}
                </div>
                <p className={`mt-2 text-xs ${text}`}>{c.status === 'online' ? 'Ready to record during its classes.' : c.status === 'error' ? 'Reported a fault. Check the relay Pi.' : 'Not recording. Check its power and network.'}</p>
              </div>
            </article>
          );
        })}
        {!loading && state !== 'error' && cams.length === 0 && <p className="col-span-full rounded-2xl border border-border bg-surface px-5 py-12 text-center text-sm text-foreground-muted">No cameras yet. Add the workshop entrance camera first.</p>}
      </div>
      {regionFor && <EntranceRegionEditor cam={regionFor} onClose={() => setRegionFor(null)} onSaved={() => { setRegionFor(null); load(); }} />}
      {adding && <AddCamera onClose={() => setAdding(false)} onAdded={() => { setAdding(false); load(); }} />}
    </div>
  );
}

function AddCamera({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [f, setF] = useState({ name: '', location: '', stream_url: '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const field = 'h-10 w-full rounded-lg border border-border bg-canvas px-3 text-sm focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/20';
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [onClose]);
  async function submit() {
    setBusy(true); setErr('');
    try { await api.post('/api/cameras', { name: f.name.trim(), location: f.location.trim(), stream_url: f.stream_url.trim() || undefined }); toast.success('Camera added'); onAdded(); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Add a camera">
      <button className="absolute inset-0 bg-[rgb(var(--shadow-rgb)/0.55)]" aria-label="Close" onClick={onClose} />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-[440px] flex-col border-l border-border bg-surface shadow-2xl animate-[sw-sheet-r_220ms_ease-out_both]">
        <header className="flex items-start gap-3 border-b border-border p-5"><div className="flex-1"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-foreground-muted">New device</p><h2 className="mt-1 text-2xl font-bold">Add a camera</h2></div>
          <button onClick={onClose} aria-label="Close" className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-surface-raised"><X className="h-5 w-5" /></button></header>
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <label className="block"><span className="mb-1.5 block text-sm font-medium">Name</span><input className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. CAM 3 - Lathe Area" /></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium">Location</span><input className={field} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="e.g. Mechanical Shop, side door" /></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium">RTSP stream URL <span className="font-normal text-foreground-muted">(optional)</span></span><input className={`${field} font-mono`} value={f.stream_url} onChange={(e) => setF({ ...f, stream_url: e.target.value })} placeholder="rtsp://user:pass@192.168.1.60:554/stream1" />
            <span className="mt-1 block text-xs text-foreground-muted">The password is stored server-side and never shown again.</span></label>
          <p className="flex items-start gap-2 rounded-lg bg-canvas px-4 py-3 text-xs text-foreground-muted"><Video className="mt-0.5 h-4 w-4 shrink-0" />Mount it beside the entrance, facing people as they walk in. Students walk past and never stop for the camera.</p>
          {err && <p role="alert" className="flex items-start gap-2 rounded-lg border border-violation/40 bg-violation/10 px-4 py-3 text-sm"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-violation" />{err}</p>}
        </div>
        <footer className="border-t border-border p-5"><button disabled={!f.name.trim() || !f.location.trim() || busy} onClick={submit} className="h-10 w-full rounded-lg bg-accent text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50">{busy ? 'Saving…' : 'Add camera'}</button></footer>
      </aside>
    </div>
  );
}
