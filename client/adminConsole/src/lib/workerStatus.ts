// The offline worker's heartbeat (APIserver services/workerStatus.js; spec §3.10, R-28: the worker runs on another
// machine, so this is the only sign the dashboards get that recorded footage is being processed).
// TWIN FILE: identical in both apps (SettingsView imports it).
import { duration } from '@/lib/format';

export type WorkerState = 'running' | 'not_responding' | 'stopped' | 'never' | 'untracked';
export interface DetectionValue {
  group: string; key: string; label: string; value: string | number | null; unit: string;
  calibrated: boolean | null; note: string;
}
export interface WorkerStatus {
  state: WorkerState; stale_after_s: number; others_running: number;
  worker_id?: string; activity?: 'idle' | 'starting' | 'processing' | null; current_job_id?: number | null;
  engines?: string; heartbeat_age_s?: number | null; uptime_s?: number | null;
  config?: { schema: number; engines: string; values: DetectionValue[] } | null;
}
export interface DetectionReport {
  worker: WorkerStatus;
  retention: {
    recordings: { policy_days: number; enforced_delete_after: string | null; recorder_reachable: boolean };
    clips: { policy: string; note: string };
  };
}

/** One sentence + tone for a worker state. Unknown is said as unknown, never as fine. */
export function workerSummary(w: WorkerStatus): { tone: 'ok' | 'bad' | 'warn' | 'muted'; title: string; sub: string } {
  const heard = w.heartbeat_age_s != null ? `last heard ${duration(w.heartbeat_age_s)} ago` : '';
  const host = w.worker_id ? ` on ${w.worker_id}` : '';
  const two = w.others_running ? ` · ${w.others_running + 1} workers running: only one may run at a time` : '';
  switch (w.state) {
    case 'running':
      return {
        tone: w.others_running ? 'warn' : 'ok',
        title: w.activity === 'processing' ? 'AI worker processing footage' : w.activity === 'starting' ? 'AI worker starting' : 'AI worker running',
        sub: `${w.engines === 'fixture' ? 'test run' : 'ready'}${host} · ${heard}${two}`,
      };
    case 'not_responding':
      return { tone: 'bad', title: 'AI worker not responding', sub: `${heard}${host}. Recordings queue up and nothing is processed until it runs again${two}` };
    case 'stopped':
      return { tone: 'warn', title: 'AI worker stopped', sub: `exited cleanly${host}, ${heard}. Recordings queue up until it is started` };
    case 'never':
      return { tone: 'warn', title: 'AI worker has never run', sub: 'Recorded class footage will not be processed into replays until it is started' };
    default:
      return { tone: 'muted', title: 'AI worker status not tracked', sub: 'This server has no worker_status table yet (migration s39)' };
  }
}
