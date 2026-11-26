'use client';
/**
 * Replay clip player with a canvas box overlay (S6.3b, R-15). Pattern after NVR event-review players
 * (Frigate's review pane: clip + detection boxes drawn over it, a box toggle, frame stepping, the
 * detection window marked on the scrubber); Figma supplies colours and type only (TRACK-RULES §2c).
 *
 * Boxes come from the event's per-frame JSON (contract v1, normalised coords) and are drawn in the
 * browser, so the label (a student name, or "Unknown") is whatever the DB says *now*: naming an
 * Unknown relabels every past clip without re-encoding. TWIN COMPONENT: identical in both apps.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import type { Annotations, Box, EventDetail } from '@/lib/useEvents';

const PART: Record<string, string> = { eyeshield: 'Eye shield', upper_ppe: 'Coverall top', lower_ppe: 'Coverall bottom', steel_toe: 'Steel-toe' };
const partLabel = (cls: string) => {
  const proper = cls.endsWith('_proper');
  const base = cls.replace(/_(im)?proper$/, '');
  return `${PART[base] ?? base} ${proper ? '✓' : '✗'}`;
};
// owner 2026-11-26: every box shows the detector's confidence (box JSON `conf`, 0-1) as a percentage
const confPct = (c: number | undefined) => (typeof c === 'number' && Number.isFinite(c) ? `${Math.round(c * 100)}%` : '');
const withPct = (text: string, c: number | undefined) => (confPct(c) ? `${text} · ${confPct(c)}` : text);
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}.${Math.floor((ms % 1000) / 100)}`;

/** Last frame at or before t (frames are sorted by t_ms). The video shows the frame whose timestamp
 *  is <= currentTime, so no look-ahead: 1 ms only absorbs the rounding of t_ms. */
function frameAt(a: Annotations, ms: number) {
  const f = a.frames;
  let lo = 0, hi = f.length - 1, hit = -1;
  const t = ms + 1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (f[mid].t_ms <= t) { hit = mid; lo = mid + 1; } else hi = mid - 1; }
  return hit >= 0 ? f[hit] : null;
}

export default function ReplayPlayer({ detail, onClipError }: { detail: EventDetail; onClipError: () => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const cvs = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [rate, setRate] = useState(1);
  const [ppe, setPpe] = useState(true);
  const [others, setOthers] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0); // remount key: a refreshed URL can be byte-identical within the same second
  const ann = detail.annotations;
  const walkMs = new Date(detail.ended_at).getTime() - new Date(detail.started_at).getTime();
  const fps = ann?.fps ?? 15;

  const draw = useCallback((mediaMs?: number) => {
    const v = vid.current, c = cvs.current, w = wrap.current;
    if (!v || !c || !w) return;
    const r = w.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) {
      c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    }
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, r.width, r.height);
    if (!ann) return;
    const frame = frameAt(ann, mediaMs ?? v.currentTime * 1000);
    const compact = r.width < 640; // phone: part boxes without tags, smaller subject tag
    if (!frame) return;
    // map normalised coords onto the letterboxed video rect (object-contain)
    const vw = v.videoWidth || ann.width, vh = v.videoHeight || ann.height;
    const s = Math.min(r.width / vw, r.height / vh);
    const ox = (r.width - vw * s) / 2, oy = (r.height - vh * s) / 2;
    const css = getComputedStyle(w);
    const col = (name: string, a = 1) => `rgb(${css.getPropertyValue(name).trim().split(/\s+/).join(' ')} / ${a})`;
    const font = getComputedStyle(document.body).fontFamily;
    const subjCol = detail.kind === 'unknown' ? '--status-pending-rgb' : detail.ppe_status === 'NON_COMPLIANT' ? '--status-violation-rgb' : detail.ppe_status === 'COMPLIANT' ? '--status-compliant-rgb' : '--text-primary-rgb';
    const verdict = detail.ppe_status === 'NON_COMPLIANT' ? 'lacking PPE' : detail.ppe_status === 'COMPLIANT' ? 'full PPE' : 'PPE not checked';

    const tag = (x: number, y: number, text: string, bg: string, size: number) => {
      g.font = `600 ${size}px ${font}`;
      const tw = g.measureText(text).width + 10, th = size + 8;
      const ty = y - th < 0 ? y : y - th;
      g.fillStyle = bg; g.fillRect(x, ty, tw, th);
      g.fillStyle = 'rgb(16 16 16)'; g.fillText(text, x + 5, ty + size + 2);
    };
    const rect = (b: Box) => [ox + b.box[0] * vw * s, oy + b.box[1] * vh * s, b.box[2] * vw * s, b.box[3] * vh * s] as const;

    for (const b of frame.boxes) {
      const subj = b.track === frame.boxes.find((x) => x.subject)?.track;
      if (!subj && !others) continue;
      const [x, y, w2, h] = rect(b);
      if (b.cls === 'person') {
        g.setLineDash(subj ? [] : [6, 4]);
        g.lineWidth = subj ? 3 : 1.5;
        g.strokeStyle = subj ? col(subjCol) : col('--text-muted-rgb', 0.8);
        g.strokeRect(x, y, w2, h);
        g.setLineDash([]);
        if (subj || !compact) tag(x, y, withPct(subj ? `${detail.label} · ${verdict}` : 'Other person', b.conf), subj ? col(subjCol) : col('--text-muted-rgb', 0.9), subj && !compact ? 13 : 11);
      } else if (ppe) {
        const good = b.cls.endsWith('_proper');
        g.lineWidth = 2;
        g.strokeStyle = col(good ? '--status-compliant-rgb' : '--status-violation-rgb', subj ? 1 : 0.5);
        g.strokeRect(x, y, w2, h);
        if (subj && !compact) tag(x + w2 + 2 > r.width - 130 ? x - 132 : x + w2 + 2, y + 18, `${partLabel(b.cls)} ${confPct(b.conf)}`.trim(), col(good ? '--status-compliant-rgb' : '--status-violation-rgb'), 11);
        // other people's items: a small confidence tag on top of the box (no name, so it stays readable)
        else if (!subj && !compact && confPct(b.conf)) tag(x, y, confPct(b.conf), col(good ? '--status-compliant-rgb' : '--status-violation-rgb', 0.6), 10);
      }
    }
  }, [ann, detail.kind, detail.label, detail.ppe_status, others, ppe]);

  // redraw: every video frame while playing, and on seek / resize / toggle
  useEffect(() => {
    const v = vid.current;
    if (!v) return;
    let raf = 0, vfc = 0;
    // requestVideoFrameCallback gives the timestamp of the frame actually presented, so the boxes stay
    // locked to the picture; rAF + currentTime is the fallback where it's missing.
    const hasVfc = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    const onFrame = (_: number, meta: { mediaTime: number }) => { draw(meta.mediaTime * 1000); setT(meta.mediaTime * 1000); if (!v.paused) vfc = v.requestVideoFrameCallback(onFrame); };
    const loop = () => { draw(); setT(v.currentTime * 1000); if (!v.paused) raf = requestAnimationFrame(loop); };
    const onPlay = () => { setPlaying(true); if (hasVfc) vfc = v.requestVideoFrameCallback(onFrame); else raf = requestAnimationFrame(loop); };
    const onPause = () => { setPlaying(false); cancelAnimationFrame(raf); if (hasVfc) v.cancelVideoFrameCallback(vfc); draw(); setT(v.currentTime * 1000); };
    const onSeek = () => { draw(); setT(v.currentTime * 1000); };
    v.addEventListener('play', onPlay); v.addEventListener('pause', onPause); v.addEventListener('ended', onPause);
    v.addEventListener('seeked', onSeek); v.addEventListener('loadeddata', onSeek);
    const ro = new ResizeObserver(() => draw());
    if (wrap.current) ro.observe(wrap.current);
    draw();
    return () => {
      cancelAnimationFrame(raf); if (hasVfc) v.cancelVideoFrameCallback(vfc); ro.disconnect();
      v.removeEventListener('play', onPlay); v.removeEventListener('pause', onPause); v.removeEventListener('ended', onPause);
      v.removeEventListener('seeked', onSeek); v.removeEventListener('loadeddata', onSeek);
    };
  }, [draw, attempt]); // attempt: the <video> remounts on a retry

  // new event: open paused in the middle of the walk-by, so the first frame already shows the boxes
  useEffect(() => { setAttempt(0); setFailed(false); setPlaying(false); }, [detail.id]);
  const onMeta = () => {
    const v = vid.current; if (!v) return;
    setDur(v.duration * 1000);
    v.playbackRate = rate;
    v.currentTime = Math.min(v.duration, (detail.clip_offset_ms + walkMs / 2) / 1000);
  };
  const onError = () => {
    if (attempt === 0) { setAttempt(1); onClipError(); return; } // maybe an expired token: fetch a fresh URL, reload once
    setFailed(true);
  };

  const v = () => vid.current;
  const toggle = () => { const x = v(); if (!x) return; if (x.paused) { if (x.ended) x.currentTime = 0; x.play(); } else x.pause(); };
  const step = (dir: number) => { const x = v(); if (!x) return; x.pause(); x.currentTime = Math.max(0, Math.min(x.duration, x.currentTime + dir / fps)); };
  const seek = (ms: number) => { const x = v(); if (x) x.currentTime = ms / 1000; };
  const speed = (r: number) => { setRate(r); const x = v(); if (x) x.playbackRate = r; };
  const pct = (ms: number) => `${dur ? Math.min(100, (ms / dur) * 100) : 0}%`;
  const src = `${process.env.NEXT_PUBLIC_API_URL}${detail.clip_url}`;

  return (
    <div onKeyDown={(e) => {
      if (e.key === ' ') { e.preventDefault(); toggle(); }
      if (e.key === 'ArrowLeft' || e.key === ',') step(-1);
      if (e.key === 'ArrowRight' || e.key === '.') step(1);
    }}>
      <div ref={wrap} className="pin-dark relative aspect-video bg-black">
        <video key={`${detail.id}-${attempt}`} ref={vid} src={src} className="absolute inset-0 h-full w-full object-contain" muted playsInline preload="auto"
          onLoadedMetadata={onMeta} onError={onError} onClick={toggle} aria-label={`Replay: ${detail.label} at ${detail.camera_name}`} />
        <canvas ref={cvs} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />
        {failed && (
          <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 p-6 text-center text-foreground">
            <AlertTriangle className="h-8 w-8 text-violation" />
            <p className="font-semibold">This clip can&apos;t be played</p>
            <p className="max-w-sm text-sm text-foreground-muted">The clip file is missing on the server, or the link expired twice. The detection itself is still recorded.</p>
          </div>
        )}
        {!ann && !failed && <p className="absolute bottom-3 left-3 rounded-md bg-black/70 px-2 py-1 text-xs text-foreground">Boxes unavailable for this walk-by</p>}
        {ann?.synthetic && <span className="absolute right-3 top-3 rounded-md bg-black/70 px-2 py-1 text-[11px] font-semibold text-foreground-muted">Test clip</span>}
      </div>

      {/* controls */}
      <div className="space-y-2 px-4 pb-4 pt-3">
        <div className="relative h-2 rounded-full bg-canvas">
          <div className="absolute inset-y-0 rounded-full bg-accent/25" style={{ left: pct(detail.clip_offset_ms), width: `calc(${pct(detail.clip_offset_ms + walkMs)} - ${pct(detail.clip_offset_ms)})` }} title="Walk-by" />
          <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: pct(t) }} />
          <input type="range" min={0} max={dur || 1} step={1000 / fps} value={t} onChange={(e) => seek(Number(e.target.value))}
            aria-label="Seek" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-on-accent hover:bg-accent-hover">
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
          <button onClick={() => step(-1)} aria-label="Previous frame" className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-surface-raised"><ChevronLeft className="h-4 w-4" /></button>
          <button onClick={() => step(1)} aria-label="Next frame" className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-surface-raised"><ChevronRight className="h-4 w-4" /></button>
          <button onClick={() => seek(detail.clip_offset_ms)} aria-label="Back to the walk-by start" className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-surface-raised"><RotateCcw className="h-4 w-4" /></button>
          <span className="ml-1 font-mono text-xs tabular-nums text-foreground-muted">{fmt(t)} / {fmt(dur)}</span>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <div className="flex rounded-lg border border-border p-0.5" role="group" aria-label="Playback speed">
              {[0.25, 0.5, 1].map((r) => (
                <button key={r} onClick={() => speed(r)} aria-pressed={rate === r} className={`h-7 rounded-md px-2 text-xs font-semibold ${rate === r ? 'bg-surface-raised text-foreground' : 'text-foreground-muted'}`}>{r}×</button>
              ))}
            </div>
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium">
              <input type="checkbox" checked={ppe} onChange={(e) => setPpe(e.target.checked)} className="accent-[rgb(var(--accent-rgb))]" /> PPE boxes
            </label>
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium">
              <input type="checkbox" checked={others} onChange={(e) => setOthers(e.target.checked)} className="accent-[rgb(var(--accent-rgb))]" /> Other people
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
