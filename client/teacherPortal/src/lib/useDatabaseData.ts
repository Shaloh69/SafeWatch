'use client';
// Database page data + actions, live APIserver only (TRACK-RULES §2c). TWIN FILE: identical in both apps.
import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import api from '@/lib/api';
import type { Attendance, Schedule, Unknown } from '@/lib/format';

export interface Student { id: number; name: string; student_number: string | null; is_enrolled: number }
export interface AdminRequest {
  id: number; type: 'delete_attendance' | 'dismiss_unknown' | 'add_subject'; target_id: number | null;
  status: 'pending' | 'approved' | 'rejected'; reason: string | null; review_note: string | null; created_at: string;
}
export type UnknownRow = Unknown & { class_name?: string | null; subject_code?: string | null };

export function errMsg(e: unknown) {
  const r = (e as { response?: { status?: number; data?: { error?: string } } }).response;
  return r?.data?.error ?? (r?.status ? `The server answered ${r.status}.` : 'Cannot reach the server.');
}

export default function useDatabaseData() {
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [unknowns, setUnknowns] = useState<UnknownRow[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [requests, setRequests] = useState<AdminRequest[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [a, u, s, st, rq] = await Promise.all([
        api.get<Attendance[]>('/api/attendance'),
        api.get<UnknownRow[]>('/api/unknowns?status=pending'),
        api.get<Schedule[]>('/api/schedules'),
        api.get<Student[]>('/api/students'),
        api.get<AdminRequest[]>('/api/requests?status=pending'),
      ]);
      setAttendance(a.data); setUnknowns(u.data); setSchedules(s.data); setStudents(st.data); setRequests(rq.data);
      setState('ready'); setError('');
    } catch (e) {
      setError(errMsg(e));
      setState((x) => (x === 'ready' ? 'ready' : 'error'));
    }
  }, []);

  useEffect(() => {
    load();
    const socket = io(process.env.NEXT_PUBLIC_API_URL, { transports: ['websocket'] });
    for (const ev of ['attendance:marked', 'unknown:detected', 'unknown:enrolled', 'request:created', 'request:reviewed']) socket.on(ev, load);
    return () => { socket.disconnect(); };
  }, [load]);

  const actions = {
    enroll: (id: number, body: { name?: string; student_number?: string; existing_student_id?: number }) => api.post(`/api/unknowns/${id}/enroll`, body),
    instructor: (id: number) => api.post(`/api/unknowns/${id}/instructor`),
    dismiss: (id: number) => api.post(`/api/unknowns/${id}/dismiss`),
    deleteAttendance: (id: number) => api.delete(`/api/attendance/${id}`),
    request: (type: AdminRequest['type'], target_id: number, reason?: string) => api.post('/api/requests', { type, target_id, reason }),
    markPresent: (student_id: number, schedule_id: number) => api.post('/api/attendance/manual', { student_id, schedule_id }),
    // D-1 fix: the old export was a plain link, so the auth header never went with it. Fetch as a blob with auth.
    exportCsv: async (schedule_id: number, filename: string) => {
      const r = await api.get(`/api/attendance/export?schedule_id=${schedule_id}`, { responseType: 'blob' });
      const url = URL.createObjectURL(r.data as Blob);
      const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };

  return { attendance, unknowns, schedules, students, requests, state, error, reload: load, actions };
}
