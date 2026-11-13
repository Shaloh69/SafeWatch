'use client';
// Schedules page data + actions, live APIserver only (TRACK-RULES §2c). TWIN FILE: identical in both apps.
import { useCallback, useEffect, useState } from 'react';
import api from '@/lib/api';
import type { Attendance, Camera, Schedule } from '@/lib/format';
import { errMsg } from '@/lib/useDatabaseData';

export interface Subject { id: number; code: string; title: string; edp_code: string; department_id: number; department_name: string }
export interface Department { id: number; name: string }
export interface Teacher { id: number; name: string; email: string }
export interface NewSchedule { teacher_id: number; subject_id: number | null; class_name: string; session_date: string; start_time: string; end_time: string; camera_ids: number[] }

export default function useSchedulesData(role: 'admin' | 'teacher') {
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [s, su, d, c, a, t] = await Promise.all([
        api.get<Schedule[]>('/api/schedules'),
        api.get<Subject[]>('/api/subjects'),
        api.get<Department[]>('/api/subjects/departments'),
        api.get<Camera[]>('/api/cameras'),
        api.get<Attendance[]>('/api/attendance'),
        role === 'admin' ? api.get<Teacher[]>('/api/teachers') : Promise.resolve({ data: [] as Teacher[] }),
      ]);
      setSchedules(s.data); setSubjects(su.data); setDepartments(d.data); setCameras(c.data); setAttendance(a.data); setTeachers(t.data);
      setState('ready'); setError('');
    } catch (e) {
      setError(errMsg(e));
      setState((x) => (x === 'ready' ? 'ready' : 'error'));
    }
  }, [role]);

  useEffect(() => { load(); }, [load]);

  const actions = {
    create: (body: NewSchedule) => api.post<{ id: number; roster_copied_from?: number | null }>('/api/schedules', body),
    remove: (id: number) => api.delete(`/api/schedules/${id}`),
  };
  return { schedules, subjects, departments, teachers, cameras, attendance, state, error, reload: load, actions };
}
