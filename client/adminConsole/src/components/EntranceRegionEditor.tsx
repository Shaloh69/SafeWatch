'use client';
/**
 * Entrance region editor (D-18, S3.7), admin only. The offline worker counts a person as a walk-by only when the
 * bottom-centre of their box (their feet) enters this polygon, so people seen through the open door, outside the
 * room, are ignored. No live view (R-14): the admin draws on a frame of the camera's newest replay clip, or on a
 * blank 16:9 outline when the camera has no replay yet. Coordinates are normalised 0..1 (same shape the API
 * validates and the worker reads). Save → PUT /api/cameras/:id/region; "Use the whole frame" clears it (null).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Eraser, Footprints, Maximize, Undo2, X } from 'lucide-react';
import api from '@/lib/api';
import { errMsg } from '@/lib/useDatabaseData';

export type Region = [number, number][];
const MAX_POINTS = 64;
const r4 = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1e4) / 1e4;

export default function EntranceRegionEditor({ cam, onClose, onSaved }: {
  cam: { id: number; name: string; entrance_region?: Region | null }; onClose: () => void; onSaved: () => void;
}) {
  const [pts, setPts] = useState<Region>(cam.entrance_region ?? []);
  const [clip, setClip] = useState<{ src: string } | null | 'none' | 'error'>(null);
  const [aspect, setAspect] = useState(16 / 9);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);

  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const { data } = await api.get<{ id: number }[]>(`/api/events?camera_id=${cam.id}`);
        if (!data.length) { if (!off) setClip('none'); return; }
        const { data: d } = await api.get<{ clip_url: string }>(`/api/events/${data[0].id}`);
        if (!off) setClip({ src: `${process.env.NEXT_PUBLIC_API_URL}${d.clip_url}` });
      } catch { if (!off) setClip('error'); }
    })();
    return () => { off = true; };
  }, [cam.id]);

  const at = useCallback((e: { clientX: number; clientY: number }): [number, number] => {
    const r = stage.current!.getBoundingClientRect();
    return [r4((e.clientX - r.left) / r.width), r4((e.clientY - r.top) / r.height)];
  }, []);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if ((e.key === 'Backspace' || (e.key === 'z' && (e.ctrlKey || e.metaKey))) && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); setPts((p) => p.slice(0, -1)); }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);

  async function save(region: Region | null) {
    setBusy(true); setErr('');
    try {
      await api.put(`/api/cameras/${cam.id}/region`, { region });
      toast.success(region ? `Entrance region saved for ${cam.name}` : `${cam.name} now uses the whole frame`);
      onSaved();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }

  const original = JSON.stringify(cam.entrance_region ?? []);
  const changed = JSON.stringify(pts) !== original;
  const poly = pts.map(([x, y]) => `${x * 100},${y * 100}`).join(' ');

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={`Entrance region of ${cam.name}`}>
      <button className="absolute inset-0 bg-[rgb(var(--shadow-rgb)/0.55)]" aria-label="Close" onClick={onClose} />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-[760px] flex-col border-l border-border bg-surface shadow-2xl animate-[sw-sheet-r_220ms_ease-out_both]">
        <header className="flex items-start gap-3 border-b border-border p-5">
          <div className="flex-1"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-foreground-muted">{cam.name}</p><h2 className="mt-1 text-2xl font-bold">Entrance region</h2></div>
          <button onClick={onClose} aria-label="Close" className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-surface-raised"><X className="h-5 w-5" /></button>
        </header>
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <p className="flex items-start gap-2 text-sm text-foreground-muted"><Footprints className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <span>Click the corners of the <strong className="text-foreground">floor just inside the door</strong>. A person becomes a walk-by only when their feet step into this area, so people passing outside the open door are ignored. Drag a corner to move it.</span></p>
          <div ref={stage} data-testid="region-stage" className="pin-dark relative w-full cursor-crosshair select-none rounded-xl border border-border bg-canvas touch-none" style={{ aspectRatio: String(aspect) }}
            onPointerDown={(e) => { if (drag.current === null && pts.length < MAX_POINTS && (e.target as Element).tagName !== 'circle') setPts((p) => [...p, at(e)]); }}
            onPointerMove={(e) => { const i = drag.current; if (i !== null) setPts((p) => p.map((q, j) => (j === i ? at(e) : q))); }}
            onPointerUp={() => { drag.current = null; }}>
            {clip && typeof clip === 'object'
              ? <video src={clip.src} muted playsInline preload="auto" className="pointer-events-none absolute inset-0 h-full w-full rounded-xl object-fill"
                  onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.videoWidth && v.videoHeight) setAspect(v.videoWidth / v.videoHeight); v.currentTime = Math.min(1, v.duration / 2 || 0); }}
                  onError={() => setClip('error')} />
              : <div className="pointer-events-none absolute inset-0 rounded-xl opacity-[0.12]" style={{ backgroundImage: 'linear-gradient(rgb(var(--text-primary-rgb)) 1px, transparent 1px), linear-gradient(90deg, rgb(var(--text-primary-rgb)) 1px, transparent 1px)', backgroundSize: '10% 10%' }} />}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-hidden rounded-xl">
              {pts.length >= 3 && <polygon points={poly} fill="rgb(var(--accent-rgb) / 0.25)" stroke="rgb(var(--accent-rgb))" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />}
              {pts.length === 2 && <polyline points={poly} fill="none" stroke="rgb(var(--accent-rgb))" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
            </svg>
            {pts.map(([x, y], i) => (
              <span key={i} className="absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center rounded-full border-2 border-white bg-accent text-[11px] font-bold text-on-accent shadow"
                style={{ left: `${x * 100}%`, top: `${y * 100}%` }} aria-label={`Corner ${i + 1}`}
                onPointerDown={(e) => { e.stopPropagation(); drag.current = i; stage.current?.setPointerCapture(e.pointerId); }}>{i + 1}</span>
            ))}
            {clip === null && <p className="absolute inset-x-0 bottom-3 text-center text-xs text-foreground-muted">Loading a frame from the newest replay…</p>}
          </div>
          <p className="text-xs text-foreground-muted" data-testid="region-source">
            {clip === 'none' ? 'This camera has no replay yet, so you are drawing on a blank outline. Check the region on its first replay.'
              : clip === 'error' ? 'The newest replay couldn’t be loaded, so you are drawing on a blank outline.'
              : clip ? 'Background: a frame of this camera’s newest replay.' : ''}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto text-sm font-medium" data-testid="region-count">{pts.length === 0 ? 'No corners yet' : `${pts.length} corner${pts.length === 1 ? '' : 's'}${pts.length < 3 ? ' (at least 3)' : ''}`}</span>
            <button onClick={() => setPts((p) => p.slice(0, -1))} disabled={!pts.length} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm hover:bg-surface-raised disabled:opacity-40"><Undo2 className="h-4 w-4" />Undo</button>
            <button onClick={() => setPts([])} disabled={!pts.length} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm hover:bg-surface-raised disabled:opacity-40"><Eraser className="h-4 w-4" />Clear</button>
          </div>
          {err && <p role="alert" className="flex items-start gap-2 rounded-lg border border-violation/40 bg-violation/10 px-4 py-3 text-sm"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-violation" />{err}</p>}
        </div>
        <footer className="flex flex-wrap gap-2 border-t border-border p-5">
          <button onClick={() => save(null)} disabled={busy || !cam.entrance_region} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-medium hover:bg-surface-raised disabled:opacity-40"><Maximize className="h-4 w-4" />Use the whole frame</button>
          <button onClick={() => save(pts)} disabled={busy || pts.length < 3 || !changed} className="ml-auto h-10 rounded-lg bg-accent px-5 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50">{busy ? 'Saving…' : 'Save region'}</button>
        </footer>
      </aside>
    </div>
  );
}
