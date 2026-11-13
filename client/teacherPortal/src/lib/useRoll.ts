'use client';
// R-1 class roll of one session (present / absent / not on the class list) + the class list itself, live APIserver
// only (TRACK-RULES §2c). TWIN FILE: identical in both apps. Writing a list is admin-only on the server.
import { useCallback, useEffect, useState } from 'react';
import api from '@/lib/api';
import { errMsg } from '@/lib/useDatabaseData';
import { type Schedule, sessionDay, toMin } from '@/lib/format';

export interface RollStudent {
  id: number; name: string; student_number: string | null; status: 'present' | 'absent' | 'not_on_roster';
  on_roster: boolean; total_entries: number; first_seen: string | null; seen_by_camera: boolean; last_face_crop_url: string | null;
}
export interface Roll {
  schedule_id: number; has_roster: boolean;
  counts: { roster: number; present: number; absent: number; not_on_roster: number }; students: RollStudent[];
}
export interface RosterStudent { id: number; name: string; student_number: string | null; is_enrolled: number }

/** The roll of one session; refetches whenever `refreshKey` changes (e.g. the attendance list after a reload). */
export default function useRoll(scheduleId: number | null, refreshKey?: unknown) {
  const [roll, setRoll] = useState<Roll | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!scheduleId) { setRoll(null); setState('idle'); return; }
    setState((s) => (s === 'ready' ? 'ready' : 'loading'));
    try {
      const { data } = await api.get<Roll>(`/api/attendance/summary/${scheduleId}`);
      setRoll(data); setState('ready'); setError('');
    } catch (e) { setError(errMsg(e)); setState('error'); }
  }, [scheduleId]);
  useEffect(() => { load(); }, [load, refreshKey]);
  return { roll: roll && roll.schedule_id === scheduleId ? roll : null, state, error, reload: load };
}

export const rosterApi = {
  list: (scheduleId: number) => api.get<RosterStudent[]>(`/api/schedules/${scheduleId}/students`).then((r) => r.data),
  /** Everyone who can go on a list: named students (admin view of /api/students; 'Unknown' placeholders left out). */
  candidates: () => api.get<RosterStudent[]>('/api/students').then((r) => r.data.filter((s) => s.name !== 'Unknown')),
  save: (scheduleId: number, studentIds: number[], applyToLater: boolean) =>
    api.put<{ count: number; sessions: number }>(`/api/schedules/${scheduleId}/students`, { student_ids: studentIds, apply_to_later: applyToLater }).then((r) => r.data),
};

/** Has this session started (so "absent" is meaningful)? Before the start the list is only "expected". */
export function hasStarted(s: Pick<Schedule, 'session_date' | 'start_time'>, now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0');
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const day = sessionDay(s);
  return day < today || (day === today && toMin(s.start_time) <= now.getHours() * 60 + now.getMinutes());
}

/** Later sessions of the same class (same teacher, class name and subject), matching the server's rule. */
export function laterSessions(all: Schedule[], s: Schedule) {
  const key = (x: Schedule) => `${sessionDay(x)} ${x.start_time}`;
  return all.filter((x) => x.id !== s.id && x.teacher_id === s.teacher_id && x.class_name === s.class_name
    && (x.subject_id ?? null) === (s.subject_id ?? null) && key(x) > key(s));
}
