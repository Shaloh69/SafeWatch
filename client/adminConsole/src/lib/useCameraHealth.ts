'use client';
// Camera health data (S6.4), live APIserver only (TRACK-RULES §2c). Admin only (the API answers 403 to teachers).
import { useCallback, useEffect, useRef, useState } from 'react';
import api from '@/lib/api';
import { errMsg } from '@/lib/useDatabaseData';
import { localDate } from '@/lib/format';
import type { WorkerStatus } from '@/lib/workerStatus';

export interface HealthDay { date: string; classes: number; walkbys: number; silent: number }
export interface CameraHealth {
  id: number; name: string; location: string; status: 'online' | 'offline' | 'error'; status_since: string;
  recorder: { reachable: boolean; publishing: boolean | null; last_segment_at: string | null };
  last_walkby_at: string | null; last_processed_at: string | null;
  days: HealthDay[];
  silent_sessions: { schedule_id: number; date: string; class_name: string; start_time: string; end_time: string }[];
  window: { class_name: string; start_time: string; end_time: string; state: 'in_session' | 'next' } | null;
  verdict: 'ok' | 'attention' | 'down'; reasons: string[];
}
export interface HealthReport {
  range: { from: string; to: string; days: number };
  cameras: CameraHealth[]; recorder_reachable: boolean; backlog: Backlog;
  /** R-28: the offline worker's heartbeat (no config here; Settings → Detection shows that). Older APIs omit it. */
  worker?: WorkerStatus;
}
/** Processing backlog (S3.0, services/backlog.js). estimate_s null = no finished job to measure the speed from yet;
 *  keeps_up null = unknown (no estimate, or no class window coming). Untracked = processing_jobs missing. */
export type Backlog = { tracked: false; reason: string } | {
  tracked: true; queued: number; processing: number; failed: number; gave_up: number; done: number; skipped: number;
  pending_video_s: number; speed_ratio: number | null; estimate_s: number | null; last_done_at: string | null;
  next_window_at: string | null; keeps_up: boolean | null;
}

const pad = (n: number) => String(n).padStart(2, '0');

export default function useCameraHealth(days = 14) {
  const [data, setData] = useState<HealthReport | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const seq = useRef(0);

  const load = useCallback(async () => {
    const my = ++seq.current;
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
    const qs = new URLSearchParams({ from: localDate(from), to: localDate(now), at: `${pad(now.getHours())}:${pad(now.getMinutes())}` });
    setRefreshing(true);
    try {
      const { data: d } = await api.get<HealthReport>(`/api/cameras/health?${qs}`);
      if (my === seq.current) { setData(d); setState('ready'); setError(''); }
    } catch (e) {
      if (my === seq.current) { setError(errMsg(e)); setState('error'); }
    } finally {
      if (my === seq.current) setRefreshing(false);
    }
  }, [days]);

  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  return { data, state, refreshing, error, reload: load };
}
