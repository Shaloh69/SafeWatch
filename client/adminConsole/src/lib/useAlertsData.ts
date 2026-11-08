'use client';
// Alerts inbox data + approval actions, live APIserver only (TRACK-RULES §2c). TWIN FILE: identical in both apps.
// Unsupervised (outside-class) alerts are retired (R-9) and deliberately not loaded.
import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import api from '@/lib/api';
import type { Attendance, Camera, Schedule } from '@/lib/format';
import { errMsg, type UnknownRow } from '@/lib/useDatabaseData';

export interface RequestRow {
  id: number; type: 'delete_attendance' | 'dismiss_unknown' | 'add_subject'; target_id: number | null; payload: unknown;
  reason: string | null; status: 'pending' | 'approved' | 'rejected'; review_note: string | null; created_at: string; reviewed_at: string | null;
  teacher_name: string; target_student_name: string | null; target_class_name: string | null; target_face_crop_url: string | null;
}

export default function useAlertsData() {
  const [unknowns, setUnknowns] = useState<UnknownRow[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [u, a, c, s, r] = await Promise.all([
        api.get<UnknownRow[]>('/api/unknowns?status=pending'), api.get<Attendance[]>('/api/attendance'),
        api.get<Camera[]>('/api/cameras'), api.get<Schedule[]>('/api/schedules'), api.get<RequestRow[]>('/api/requests?status=all'),
      ]);
      setUnknowns(u.data); setAttendance(a.data); setCameras(c.data); setSchedules(s.data); setRequests(r.data);
      setState('ready'); setError('');
    } catch (e) { setError(errMsg(e)); setState((x) => (x === 'ready' ? 'ready' : 'error')); }
  }, []);

  useEffect(() => {
    load();
    const socket = io(process.env.NEXT_PUBLIC_API_URL, { transports: ['websocket'] });
    for (const ev of ['attendance:marked', 'unknown:detected', 'unknown:enrolled', 'request:created', 'request:reviewed']) socket.on(ev, load);
    return () => { socket.disconnect(); };
  }, [load]);

  const actions = {
    approve: (id: number, note?: string) => api.post(`/api/requests/${id}/approve`, { note }),
    reject: (id: number, note?: string) => api.post(`/api/requests/${id}/reject`, { note }),
  };
  return { unknowns, attendance, cameras, schedules, requests, state, error, reload: load, actions };
}
