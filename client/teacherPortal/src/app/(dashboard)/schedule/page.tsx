'use client';
import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { SkeletonRows } from '@/components/Skeleton';

interface Schedule {
  id: number;
  class_name: string;
  session_date: string;
  start_time: string;
  end_time: string;
  camera_ids: number[];
}

interface Camera { id: number; name: string }

export default function SchedulePage() {
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [cameras,   setCameras]   = useState<Camera[]>([]);
  const [loading,   setLoading]   = useState(true);

  useEffect(() => {
    // GET /api/schedules already filters to this teacher's own schedules
    // server-side (requireAuth's role check) — no client-side filtering needed.
    void (async () => {
      const [s, c] = await Promise.all([
        api.get<Schedule[]>('/api/schedules'),
        api.get<Camera[]>('/api/cameras'),
      ]);
      setSchedules(s.data);
      setCameras(c.data);
      setLoading(false);
    })();
  }, []);

  function cameraNames(ids: number[]) {
    return ids.map(id => cameras.find(c => c.id === id)?.name ?? `#${id}`).join(', ');
  }

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">My Schedule</h1>

      {loading ? <SkeletonRows /> : (
        <div className="space-y-3">
          {schedules.map(s => (
            <div key={s.id} className={`bg-white border rounded-xl p-4 ${
              s.session_date?.slice(0, 10) === today ? 'border-green-400' : ''
            }`}>
              <div className="flex items-center justify-between">
                <p className="font-medium">{s.class_name}</p>
                {s.session_date?.slice(0, 10) === today && (
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-green-100 text-green-700">
                    today
                  </span>
                )}
              </div>
              <p className="text-sm text-gray-500 mt-1">
                {s.session_date?.slice(0, 10)} · {s.start_time}–{s.end_time}
              </p>
              <p className="text-sm text-gray-500">
                Cameras: {s.camera_ids?.length ? cameraNames(s.camera_ids) : 'none assigned'}
              </p>
            </div>
          ))}
          {schedules.length === 0 && <p className="text-gray-400 text-sm">No schedules assigned to you yet.</p>}
        </div>
      )}
    </div>
  );
}
