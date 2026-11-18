'use client';
/**
 * Raw footage of the selected class (owner 2026-11-18: "where are the vids of today"): the recorder's own 5-minute
 * files, playable before or without any detection. Admin: any class; teacher: own class only (the API decides,
 * GET /api/recordings). Each Play asks for a fresh 5-minute signed link (R-4). Recordings are kept 7 days (R-5).
 * Layout: NVR recording list (time span, camera, replay count) + one inline player. TWIN COMPONENT: identical in both apps.
 */
import { useCallback, useEffect, useState } from 'react';
import { Clock3, Film, Play, RefreshCw } from 'lucide-react';
import api from '@/lib/api';
import { Skeleton } from '@/components/Skeleton';

interface Segment { id: number; camera_id: number; camera_name: string; start: string; end: string; state: string; events: number | null; available: boolean; video_url: string | null }
interface List { configured: boolean; segments: Segment[] }

const BASE = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/+$/, '');
const clean = (n: string) => n.replace(/^\[FX\]\s*/, '');
// DB wall-clock 'YYYY-MM-DD HH:MM:SS(.fff)' (APP_TZ): show it as written, never through the browser's zone (D-2)
const hms = (s: string) => (s || '').replace('T', ' ').slice(11, 19);
const mins = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b.replace(' ', 'T')) - Date.parse(a.replace(' ', 'T'))) / 60000));

export default function RawFootage({ scheduleId }: { scheduleId: number }) {
  const [list, setList] = useState<List | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<{ id: number; url: string; label: string } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { const r = (await api.get<List>('/api/recordings', { params: { schedule_id: scheduleId } })).data; setList(r); return r; }
    catch { setError('The class recordings could not be loaded. Press Refresh to try again.'); return null; }
  }, [scheduleId]);
  useEffect(() => { setList(null); setPlaying(null); void load(); }, [load]);

  const play = async (s: Segment) => {
    const fresh = await load();                       // a fresh signed link (they last 5 minutes)
    const f = fresh?.segments.find((x) => x.id === s.id);
    if (f?.video_url) setPlaying({ id: f.id, url: `${BASE}${f.video_url}`, label: `${clean(f.camera_name)} · ${hms(f.start)}–${hms(f.end)}` });
  };

  return (
    <div className="rounded-xl border border-border bg-surface" aria-label="Raw footage">
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
        <span className="inline-flex items-center gap-2 text-sm font-semibold"><Film className="h-4 w-4 text-foreground-muted" />Raw footage of this class</span>
        <button onClick={() => { void load(); }} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium hover:bg-surface-raised"><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
      </div>
      {playing && (
        <div className="border-b border-border p-4">
          {/* bg-black: the video frame itself */}
          <video key={playing.id} data-testid="raw-video" src={playing.url} controls autoPlay muted playsInline className="aspect-video w-full rounded-lg bg-black" />
          <p className="mt-2 text-xs text-foreground-muted">{playing.label} · no detection boxes (those are in the replays above)</p>
        </div>
      )}
      {error && <p role="alert" className="px-5 py-4 text-sm text-violation">{error}</p>}
      {!list && !error && <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>}
      {list && !list.configured && <p className="px-5 py-6 text-sm text-foreground-muted">This server keeps no recordings.</p>}
      {list?.configured && list.segments.length === 0 && <p className="px-5 py-6 text-sm text-foreground-muted">No recordings for this class yet. They appear here a few minutes after the camera records.</p>}
      {list?.configured && list.segments.length > 0 && (
        <ul className="max-h-[340px] divide-y divide-border overflow-y-auto">
          {list.segments.map((s) => (
            <li key={s.id} className={`flex items-center gap-3 px-5 py-2.5 text-sm ${playing?.id === s.id ? 'bg-accent/10' : ''}`}>
              <Clock3 className="h-4 w-4 shrink-0 text-foreground-muted" />
              <span className="min-w-0 flex-1">
                <span className="font-medium tabular-nums">{hms(s.start)}–{hms(s.end)}</span>
                <span className="text-foreground-muted"> · {clean(s.camera_name)} · {mins(s.start, s.end) || '<1'} min</span>
                {s.events ? <span className="text-foreground-muted"> · {s.events} replay{s.events === 1 ? '' : 's'}</span> : null}
              </span>
              {s.available
                ? <button onClick={() => { void play(s); }} aria-label={`Play ${hms(s.start)} ${clean(s.camera_name)}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent-hover"><Play className="h-3.5 w-3.5" />Play</button>
                : <span className="text-xs text-foreground-muted">Deleted after 7 days</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
