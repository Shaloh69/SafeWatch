'use client';
import { useEffect, useRef, useState } from 'react';

interface Props {
  cameraId: number;
  cameraName: string;
  mediaUrl: string;
}

type Status = 'loading' | 'playing' | 'offline';

export default function CameraTile({ cameraId, cameraName, mediaUrl }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>('loading');

  useEffect(() => {
    let cancelled = false;
    let hls: import('hls.js').default | undefined;
    const video = videoRef.current;
    if (!video) return;

    const src = `${mediaUrl}/camera_${cameraId}/index.m3u8`;

    async function setup() {
      // Safari has native HLS support and doesn't need hls.js at all.
      if (video!.canPlayType('application/vnd.apple.mpegurl')) {
        video!.src = src;
        video!.addEventListener('loadedmetadata', () => { if (!cancelled) setStatus('playing'); });
        video!.addEventListener('error', () => { if (!cancelled) setStatus('offline'); });
        return;
      }

      // hls.js touches `window`/MediaSource at import time -- dynamic import
      // keeps this out of Next.js's server render entirely.
      const { default: Hls } = await import('hls.js');
      if (!Hls.isSupported()) {
        if (!cancelled) setStatus('offline');
        return;
      }
      hls = new Hls();
      hls.loadSource(src);
      hls.attachMedia(video!);
      hls.on(Hls.Events.MANIFEST_PARSED, () => { if (!cancelled) setStatus('playing'); });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        // A camera relay that's down (or not set up yet) is a normal,
        // expected state here, not a bug -- show "offline" per tile rather
        // than a broken <video> element (SAFEWATCH_DESIGN_AND_HOSTING.md §3.6).
        if (data.fatal && !cancelled) setStatus('offline');
      });
    }
    void setup();

    return () => {
      cancelled = true;
      hls?.destroy();
    };
  }, [cameraId, mediaUrl]);

  return (
    // bg-black: the video container itself, not a themed surface -- video
    // letterboxing is conventionally black regardless of light/dark mode,
    // same as any video player.
    <div className="bg-black rounded-xl overflow-hidden relative aspect-video">
      <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
      {status === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center animate-shimmer bg-gradient-to-r from-surface-raised via-accent/15 to-surface-raised bg-[length:200%_100%]">
          <span className="text-foreground-muted text-sm">Connecting…</span>
        </div>
      )}
      {status === 'offline' && (
        <div className="absolute inset-0 flex items-center justify-center bg-surface-raised">
          <span className="text-violation text-sm font-medium">Offline</span>
        </div>
      )}
      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent px-3 py-2">
        <span className="text-white text-sm font-medium">{cameraName}</span>
      </div>
    </div>
  );
}
