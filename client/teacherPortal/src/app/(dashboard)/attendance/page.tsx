'use client';
import { Suspense, useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import api from '@/lib/api';
import { SkeletonTableRow } from '@/components/Skeleton';
import DetectionThumbnail from '@/components/DetectionThumbnail';

interface Schedule {
  id: number;
  class_name: string;
  session_date: string;
  start_time: string;
  end_time: string;
}

interface AttendanceLog {
  id: number;
  student_name: string;
  student_number: string | null;
  camera_name: string | null;
  source: 'camera' | 'manual';
  entry_type: string;
  ppe_status: 'COMPLIANT' | 'NON_COMPLIANT' | 'UNKNOWN';
  detected_at: string;
  face_crop_url: string | null;
}

interface RosterEntry {
  id: number;
  name: string;
  student_number: string | null;
  total_entries: number;
  last_ppe_status: 'COMPLIANT' | 'NON_COMPLIANT' | 'UNKNOWN' | null;
  first_seen: string | null;
  last_face_crop_url: string | null;
}

const STATUS_STYLE: Record<string, string> = {
  COMPLIANT:     'bg-green-100 text-green-800',
  NON_COMPLIANT: 'bg-red-100 text-red-800',
  UNKNOWN:       'bg-gray-100 text-gray-600',
};

function AttendanceContent() {
  const params     = useSearchParams();
  const scheduleId = params.get('schedule_id');

  const [schedules,   setSchedules]   = useState<Schedule[]>([]);
  const [selected,    setSelected]    = useState(scheduleId ?? '');
  const [logs,        setLogs]        = useState<AttendanceLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [roster,        setRoster]        = useState<RosterEntry[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [markingId,     setMarkingId]     = useState<number | null>(null);

  useEffect(() => {
    api.get<Schedule[]>('/api/schedules').then(r => setSchedules(r.data));
  }, []);

  const loadLogs = useCallback(() => {
    if (!selected) return;
    setLogsLoading(true);
    return api.get<AttendanceLog[]>(`/api/attendance?schedule_id=${selected}`)
      .then(r => setLogs(r.data))
      .finally(() => setLogsLoading(false));
  }, [selected]);

  const loadRoster = useCallback(() => {
    if (!selected) return;
    setRosterLoading(true);
    return api.get<RosterEntry[]>(`/api/attendance/summary/${selected}`)
      .then(r => setRoster(r.data))
      .finally(() => setRosterLoading(false));
  }, [selected]);

  useEffect(() => { loadLogs(); }, [loadLogs]);
  useEffect(() => { loadRoster(); }, [loadRoster]);

  // SAFEWATCH_MODEL_TRAINING.md C1a: "Give teachers a fast manual-mark path
  // for stragglers... don't let 'not detected' silently become 'marked
  // absent.'" Only ever offered for a student with total_entries === 0 --
  // someone already camera-detected doesn't need this.
  async function markPresent(studentId: number, name: string) {
    setMarkingId(studentId);
    try {
      await api.post('/api/attendance/manual', { student_id: studentId, schedule_id: Number(selected) });
      toast.success(`${name} marked present`);
      await Promise.all([loadRoster(), loadLogs()]);
    } catch (err: any) {
      toast.error(err?.response?.data?.error ?? 'Failed to mark present');
    } finally {
      setMarkingId(null);
    }
  }

  function exportCSV() {
    window.open(`${process.env.NEXT_PUBLIC_API_URL}/api/attendance/export?schedule_id=${selected}`);
  }

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Attendance</h1>
        {selected && (
          <button onClick={exportCSV}
            className="bg-green-600 text-white text-sm px-4 py-2 rounded-lg hover:bg-green-700">
            Export CSV
          </button>
        )}
      </div>

      <select value={selected} onChange={e => setSelected(e.target.value)}
        className="w-full border rounded-lg px-3 py-2 text-sm mb-6 focus:outline-none focus:ring-2 focus:ring-blue-500">
        <option value="">— Select a schedule —</option>
        {schedules.map(s => (
          <option key={s.id} value={s.id}>
            {s.class_name} · {s.session_date?.slice(0, 10)} · {s.start_time}–{s.end_time}
          </option>
        ))}
      </select>

      {selected && (
        <div className="mb-8">
          <h2 className="text-sm font-semibold text-gray-700 mb-2">Roster</h2>
          <p className="text-xs text-gray-400 mb-3">
            Every enrolled student, with how many times they've been detected this session.
            Camera missed someone entirely? Mark them present manually.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-gray-50 text-left text-xs text-gray-500 uppercase">
                  {['', 'Student', 'ID No.', 'Detections', 'Last PPE Status', ''].map(h => (
                    <th key={h} className="px-4 py-3 border-b">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rosterLoading && Array.from({ length: 4 }).map((_, i) => <SkeletonTableRow key={i} cols={6} />)}
                {!rosterLoading && roster.map(r => (
                  <tr key={r.id} className="hover:bg-gray-50 border-b">
                    <td className="px-4 py-3">
                      <DetectionThumbnail faceCropUrl={r.last_face_crop_url} alt={r.name} variant="inline" />
                    </td>
                    <td className="px-4 py-3 font-medium">{r.name}</td>
                    <td className="px-4 py-3 text-gray-500">{r.student_number ?? '—'}</td>
                    <td className="px-4 py-3">
                      {r.total_entries > 0
                        ? <span className="text-green-700">{r.total_entries}</span>
                        : <span className="text-red-600 font-medium">absent so far</span>}
                    </td>
                    <td className="px-4 py-3">
                      {r.last_ppe_status && (
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_STYLE[r.last_ppe_status] ?? STATUS_STYLE.UNKNOWN}`}>
                          {r.last_ppe_status}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {r.total_entries === 0 && (
                        <button
                          onClick={() => markPresent(r.id, r.name)}
                          disabled={markingId === r.id}
                          className="text-xs font-medium px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                          {markingId === r.id ? 'Marking…' : 'Mark present'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rosterLoading && roster.length === 0 && (
            <p className="text-gray-400 text-sm">No enrolled students yet.</p>
          )}
        </div>
      )}

      {(logsLoading || logs.length > 0) && (
        <div className="overflow-x-auto">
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
        </div>
      )}

      {selected && !logsLoading && logs.length === 0 && (
        <p className="text-gray-400 text-sm">No attendance records for this schedule yet.</p>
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
