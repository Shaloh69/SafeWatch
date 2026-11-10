'use client';
// Dashboard data, from the live APIserver only (TRACK-RULES §2c). TWIN FILE: identical in both apps.
// APIserver scopes schedules to the caller (a teacher only gets their own).
import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import api from '@/lib/api';
import type { Attendance, Camera, Schedule, Unknown } from '@/lib/format';

/** Walk-by counts per class from the events (S3.0). `summary` is null when that call failed or predates the worker:
 *  the dashboard then falls back to counting identified attendance rows (D-29 a). */
export interface WalkbySummary { schedule_id: number; events: number; violations: number; unknowns: number }
/** Walk-bys per hour of today's classes from the events (D-29 c). null = call failed / older API: the chart falls back. */
export interface HourCount { hour: number; total: number; compliant: number; violation: number; unknown: number; unidentified: number }
export interface DashboardData { schedules: Schedule[]; unknowns: Unknown[]; attendance: Attendance[]; cameras: Camera[]; summary: WalkbySummary[] | null; hourly: HourCount[] | null }
const pad2 = (n: number) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
export type LoadState = 'loading' | 'ready' | 'error';

export default function useDashboardData() {
  const [data, setData] = useState<DashboardData>({ schedules: [], unknowns: [], attendance: [], cameras: [], summary: null, hourly: null });
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [schedules, unknowns, attendance, cameras, summary] = await Promise.all([
        api.get<Schedule[]>('/api/schedules'),
        api.get<Unknown[]>('/api/unknowns?status=pending'),
        api.get<Attendance[]>('/api/attendance'),
        api.get<Camera[]>('/api/cameras'),
        api.get<WalkbySummary[]>('/api/events/summary').then((r) => r.data).catch(() => null),
      ]);
      const hourly = await api.get<{ hours: HourCount[] }>(`/api/events/hourly?date=${todayStr()}`).then((r) => r.data.hours).catch(() => null);
      setData({ schedules: schedules.data, unknowns: unknowns.data, attendance: attendance.data, cameras: cameras.data, summary, hourly });
      setState('ready');
      setError('');
    } catch (e: unknown) {
      const status = (e as { response?: { status?: number } }).response?.status;
      setError(status ? `The server answered ${status}.` : 'Cannot reach the server.');
      setState((s) => (s === 'ready' ? 'ready' : 'error')); // keep showing stale data if we had some
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    const socket = io(process.env.NEXT_PUBLIC_API_URL, { transports: ['websocket'] });
    for (const ev of ['attendance:marked', 'unknown:detected', 'unknown:enrolled']) socket.on(ev, load);   // R-9: unsupervised alerts retired
    return () => { clearInterval(t); socket.disconnect(); };
  }, [load]);

  return { data, state, error, reload: load };
}
