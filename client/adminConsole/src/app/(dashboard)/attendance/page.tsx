'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import { SkeletonTableRow } from '@/components/Skeleton';
import DetectionThumbnail from '@/components/DetectionThumbnail';

interface Schedule {
  id: number; class_name: string;
  session_date: string; start_time: string; end_time: string;
}
interface AttendanceLog {
  id: number; student_name: string; student_number: string | null;
  camera_name: string | null; source: 'camera' | 'manual'; entry_type: string;
  ppe_status: 'COMPLIANT' | 'NON_COMPLIANT' | 'UNKNOWN'; detected_at: string;
  face_crop_url: string | null;
}

const STATUS_STYLE: Record<string, string> = {
  COMPLIANT:     'bg-green-100 text-green-800',
  NON_COMPLIANT: 'bg-red-100 text-red-800',
  UNKNOWN:       'bg-gray-100 text-gray-600',
};

function AttendanceContent() {
  const params     = useSearchParams();
  const scheduleId = params.get('schedule_id');

  const [schedules,  setSchedules]  = useState<Schedule[]>([]);
  const [selected,   setSelected]   = useState(scheduleId ?? '');
  const [logs,       setLogs]       = useState<AttendanceLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  useEffect(() => {
    void api.get<Schedule[]>('/api/schedules').then(r => setSchedules(r.data));
  }, []);

  useEffect(() => {
    if (!selected) return;
    setLogsLoading(true);
    void api.get<AttendanceLog[]>(`/api/attendance?schedule_id=${selected}`)
      .then(r => setLogs(r.data))
      .finally(() => setLogsLoading(false));
  }, [selected]);

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Attendance</h1>
        {selected && (
          <a href={`${process.env.NEXT_PUBLIC_API_URL}/api/attendance/export?schedule_id=${selected}`}
            className="bg-green-600 text-white text-sm px-4 py-2 rounded-lg hover:bg-green-700">
            Export CSV
          </a>
        )}
      </div>

      <select value={selected} onChange={e => setSelected(e.target.value)}
        className="w-full border rounded-lg px-3 py-2 text-sm mb-6 focus:outline-none focus:ring-2 focus:ring-indigo-500">
        <option value="">— Select a schedule —</option>
        {schedules.map(s => (
          <option key={s.id} value={s.id}>
            {s.class_name} · {s.session_date?.slice(0, 10)} · {s.start_time}–{s.end_time}
          </option>
        ))}
      </select>

      {(logsLoading || logs.length > 0) && (
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-gray-50 text-left text-xs text-gray-500 uppercase">
              {['', 'Student', 'ID No.', 'Camera', 'Entry', 'PPE Status', 'Time'].map(h => (
                <th key={h} className="px-4 py-3 border-b">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {logsLoading && Array.from({ length: 4 }).map((_, i) => <SkeletonTableRow key={i} cols={7} />)}
            {!logsLoading && logs.map(l => (
              <tr key={l.id} className="hover:bg-gray-50 border-b">
                <td className="px-4 py-3">
                  <DetectionThumbnail faceCropUrl={l.face_crop_url} alt={l.student_name} variant="inline" />
                </td>
                <td className="px-4 py-3 font-medium">{l.student_name}</td>
                <td className="px-4 py-3 text-gray-500">{l.student_number ?? '—'}</td>
                <td className="px-4 py-3">
                  {l.source === 'manual'
                    ? <span className="text-xs text-purple-700 font-medium">manually marked</span>
                    : l.camera_name}
                </td>
                <td className="px-4 py-3 capitalize">{l.entry_type}</td>
                <td className="px-4 py-3">
                  <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_STYLE[l.ppe_status] ?? STATUS_STYLE.UNKNOWN}`}>
                    {l.ppe_status}
                  </span>
                </td>
                <td className="px-4 py-3 text-gray-500 text-xs">
                  {new Date(l.detected_at).toLocaleTimeString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {selected && !logsLoading && logs.length === 0 && (
        <p className="text-gray-400 text-sm">No records for this schedule yet.</p>
      )}
    </div>
  );
}

export default function AttendancePage() {
  return (
    <Suspense fallback={<div className="p-6 text-gray-400 text-sm">Loading…</div>}>
      <AttendanceContent />
    </Suspense>
  );
}
