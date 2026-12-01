'use client';
/**
 * Live tab of Replays (owner 2026-11-17, R-14 amended): plain live video per camera, no detection boxes (detection
 * stays offline, on the recordings). Admin sees every camera; a teacher only the cameras of their own class during
 * its window: the API decides (GET /api/live/cameras), and checks again on every HLS file it streams.
 * Video comes through the API with the login (hls.js adds the Authorization header); MediaMTX itself is not public.
 * Layout: NVR / camera-wall grid (one 16:9 tile per camera, status pill, name strip). TWIN COMPONENT: identical in both apps.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Cookies from 'js-cookie';
import { CameraOff, RefreshCw, VideoOff } from 'lucide-react';
import api from '@/lib/api';
import { Skeleton } from '@/components/Skeleton';

type Role = 'admin' | 'teacher';
interface LiveCamera { id: number; name: string; location: string; status: string; publishing: boolean | null }
interface LiveList { configured: boolean; reason?: string; cameras: LiveCamera[] }
type TileState = 'connecting' | 'playing' | 'offline';

const BASE = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/+$/, '');
const clean = (n: string) => n.replace(/^\[FX\]\s*/, '');

function LiveTile({ cam }: { cam: LiveCamera }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  // the API already knows a camera is not publishing: show that, open no player (the list re-checks every 15 s)
  const idle = cam.publishing === false;
  const [state, setState] = useState<TileState>(idle ? 'offline' : 'connecting');
  const [attempt, setAttempt] = useState(0);
  const [delay, setDelay] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    let hls: import('hls.js').default | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const video = videoRef.current;
    if (!video) return;
    if (idle) { setState('offline'); return; }
    setState('connecting');
    const src = `${BASE}/api/live/${cam.id}/index.m3u8`;
    const again = () => { if (!cancelled) { setState('offline'); retry = setTimeout(() => setAttempt((a) => a + 1), 10_000); } };

    (async () => {
      // hls.js touches window/MediaSource at import time: dynamic import keeps it out of the server render.
      const { default: Hls } = await import('hls.js');
      if (cancelled) return;
      if (!Hls.isSupported()) { setState('offline'); return; }
      hls = new Hls({
        // the login travels as a header on every playlist and segment request (the API checks each one)
        xhrSetup: (xhr) => { const t = Cookies.get('token'); if (t) xhr.setRequestHeader('Authorization', `Bearer ${t}`); },
        // realtime (owner 2026-11-17): MediaMTX serves low-latency HLS (200 ms parts); play close to the live edge
        lowLatencyMode: true,
        backBufferLength: 10,
        maxLiveSyncPlaybackRate: 1.5,
        manifestLoadingMaxRetry: 2,
      });
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => { video.play().catch(() => {}); });
      hls.on(Hls.Events.FRAG_BUFFERED, () => {
        if (cancelled) return;
        setState('playing');
        // how far behind live this tile is, in seconds (shown in the strip, read by the e2e test)
        const lat = hls?.latency;
        if (typeof lat === 'number' && Number.isFinite(lat)) { video.dataset.latency = lat.toFixed(2); setDelay(lat); }
      });
      // a camera that is not publishing (relay down, PC asleep) is a normal state: show it and retry every 10 s
      hls.on(Hls.Events.ERROR, (_e, data) => { if (data.fatal) { hls?.destroy(); hls = undefined; again(); } });
    })();

    return () => { cancelled = true; if (retry) clearTimeout(retry); hls?.destroy(); };
  }, [cam.id, attempt, idle]);

  return (
    <figure className="overflow-hidden rounded-xl border border-border bg-surface">
      {/* bg-black: the video frame itself (letterboxing is black in both themes, like any player) */}
      <div className="relative aspect-video bg-black">
        <video ref={videoRef} data-testid={`live-video-${cam.id}`} autoPlay muted playsInline className="h-full w-full object-contain" />
        {state === 'connecting' && (
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="rounded-md bg-black/60 px-3 py-1.5 text-sm text-white">Connecting…</span>
          </div>
        )}
        {state === 'offline' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface-raised text-center">
            <VideoOff className="h-7 w-7 text-foreground-muted" />
            <p className="text-sm font-semibold">Camera not sending video</p>
            <p className="max-w-xs text-xs text-foreground-muted">Check the camera and its relay PC. It starts here by itself once video arrives.</p>
          </div>
        )}
        {state === 'playing' && (
          <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-md bg-violation px-2 py-0.5 text-xs font-bold tracking-wide text-white shadow-md ring-2 ring-white/90">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />LIVE
          </span>
        )}
      </div>
      <figcaption className="flex items-center justify-between gap-3 px-4 py-3">
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{clean(cam.name)}</span>
          <span className="block truncate text-xs text-foreground-muted">{cam.location}</span>
        </span>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${state === 'playing' ? 'bg-compliant/15 text-compliant' : state === 'offline' ? 'bg-surface-raised text-foreground-muted' : 'bg-pending/15 text-pending'}`}>
          {state === 'playing' ? (delay != null ? `Streaming · ${delay.toFixed(1)} s` : 'Streaming') : state === 'offline' ? 'Offline' : 'Connecting'}
        </span>
      </figcaption>
    </figure>
  );
}

export default function LiveView({ role }: { role: Role }) {
  const [list, setList] = useState<LiveList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try { setList((await api.get<LiveList>('/api/live/cameras')).data); }
    catch { setError('The camera list could not be loaded. Check the connection and press Refresh.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // re-ask: every 15 s while a camera is not sending (so it starts by itself), else every minute (a teacher's class
  // can start or end while the page is open)
  const anyIdle = Boolean(list?.cameras.some((c) => c.publishing === false));
  useEffect(() => { const t = setInterval(() => { void load(); }, anyIdle ? 15_000 : 60_000); return () => clearInterval(t); }, [load, anyIdle]);

  return (
    <section className="mt-6" aria-label="Live cameras">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-foreground-muted">
          {role === 'admin' ? 'All cameras' : 'Your class cameras, while the class is on'}
        </h2>
        <button onClick={() => { void load(); }} className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm font-medium hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Refresh</button>
      </div>
      {error && <p role="alert" className="rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm">{error}</p>}
      {!list && !error && <div className="grid gap-4 md:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="aspect-video w-full" />)}</div>}
      {list && !list.configured && (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-surface px-6 py-14 text-center">
          <CameraOff className="h-8 w-8 text-foreground-muted" />
          <p className="text-lg font-semibold">Live view is not available</p>
          <p className="max-w-md text-sm text-foreground-muted">{list.reason || 'This server has no live stream configured.'}</p>
        </div>
      )}
      {list?.configured && list.cameras.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-surface px-6 py-14 text-center">
          <CameraOff className="h-8 w-8 text-foreground-muted" />
          <p className="text-lg font-semibold">{role === 'admin' ? 'No cameras yet' : 'None of your classes is on right now'}</p>
          <p className="max-w-md text-sm text-foreground-muted">
            {role === 'admin' ? 'Add a camera in Cameras; it appears here once its relay sends video.'
              : 'A class camera appears here from 30 minutes before your class starts until it ends.'}
          </p>
        </div>
      )}
      {list?.configured && list.cameras.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">{list.cameras.map((c) => <LiveTile key={c.id} cam={c} />)}</div>
      )}
    </section>
  );
}
