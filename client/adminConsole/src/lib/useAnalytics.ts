'use client';
// Analytics data (S6.4), live APIserver only (TRACK-RULES §2c). TWIN FILE: identical in both apps.
// The server scopes everything (S-3); the client only sends its LOCAL calendar days + time (D-2).
import { useCallback, useEffect, useRef, useState } from 'react';
import api from '@/lib/api';
import { errMsg } from '@/lib/useDatabaseData';
import { localDate } from '@/lib/format';

export interface ClassStat {
  key: string; class_name: string; subject_code: string | null; subject_title: string | null;
  teacher_id: number; teacher_name: string; sessions_held: number; students_seen: number;
  attendances: number; rate: number | null; walkbys: number; violations: number;
}
export interface DayStat { date: string; walkbys: number; compliant: number; violation: number; unchecked: number; unidentified: number }
export interface DayItems { date: string; eye: number; upper: number; lower: number; boots: number }
export interface Totals {
  walkbys: number; checked: number; compliant: number; violations: number; unidentified: number;
  sessions_held: number; attendances: number; attendance_rate: number | null;
}
export interface Analytics {
  range: { from: string; to: string; days: number; prev_from: string; prev_to: string };
  classes: ClassStat[]; daily: DayStat[]; violations_by_item: DayItems[]; totals: Totals; previous: Totals;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `days` = how many calendar days, ending today (local). `classKey` = one class or null for all. */
export default function useAnalytics(days: number, classKey: string | null) {
  const [data, setData] = useState<Analytics | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [updated, setUpdated] = useState<Date | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const my = ++seq.current;
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
    const qs = new URLSearchParams({ from: localDate(from), to: localDate(now), at: `${pad(now.getHours())}:${pad(now.getMinutes())}` });
    if (classKey) qs.set('class', classKey);
    setRefreshing(true);
    try {
      const { data: d } = await api.get<Analytics>(`/api/analytics?${qs}`);
      if (my !== seq.current) return;
      setData(d); setState('ready'); setError(''); setUpdated(new Date());
    } catch (e) {
      if (my !== seq.current) return;
      setError(errMsg(e)); setState('error');
    } finally {
      if (my === seq.current) setRefreshing(false);
    }
  }, [days, classKey]);

  useEffect(() => { load(); }, [load]);
  return { data, state, refreshing, error, updated, reload: load };
}
