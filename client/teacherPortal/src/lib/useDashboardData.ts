'use client';
// Dashboard data, from the live APIserver only (TRACK-RULES §2c). TWIN FILE: identical in both apps.
// APIserver scopes schedules to the caller (a teacher only gets their own).
import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import api from '@/lib/api';
import type { Attendance, Camera, Schedule, Unknown } from '@/lib/format';

export interface DashboardData { schedules: Schedule[]; unknowns: Unknown[]; attendance: Attendance[]; cameras: Camera[] }
export type LoadState = 'loading' | 'ready' | 'error';

export default function useDashboardData() {
  const [data, setData] = useState<DashboardData>({ schedules: [], unknowns: [], attendance: [], cameras: [] });
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [schedules, unknowns, attendance, cameras] = await Promise.all([
        api.get<Schedule[]>('/api/schedules'),
        api.get<Unknown[]>('/api/unknowns?status=pending'),
        api.get<Attendance[]>('/api/attendance'),
        api.get<Camera[]>('/api/cameras'),
      ]);
      setData({ schedules: schedules.data, unknowns: unknowns.data, attendance: attendance.data, cameras: cameras.data });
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
    for (const ev of ['attendance:marked', 'unknown:detected', 'unknown:enrolled', 'safety:unsupervised_alert']) socket.on(ev, load);
    return () => { clearInterval(t); socket.disconnect(); };
  }, [load]);

  return { data, state, error, reload: load };
}
