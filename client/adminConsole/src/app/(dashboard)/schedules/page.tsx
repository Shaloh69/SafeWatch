'use client';
import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { toast } from 'sonner';
import { SkeletonRows } from '@/components/Skeleton';

export default function SchedulesPage() {
  const [schedules, setSchedules] = useState<any[]>([]);
  const [teachers,  setTeachers]  = useState<any[]>([]);
  const [cameras,   setCameras]   = useState<any[]>([]);
  const [loading,   setLoading]   = useState(true);
  const [form, setForm] = useState({
    teacher_id: '', class_name: '', session_date: '',
    start_time: '', end_time: '', camera_ids: [] as number[],
  });
  const [saving, setSaving] = useState(false);

  async function load() {
    const [s, t, c] = await Promise.all([
      api.get('/api/schedules'), api.get('/api/teachers'), api.get('/api/cameras'),
    ]);
    setSchedules(s.data); setTeachers(t.data); setCameras(c.data);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  function toggleCamera(id: number) {
    setForm(f => ({
      ...f,
      camera_ids: f.camera_ids.includes(id) ? f.camera_ids.filter(c => c !== id) : [...f.camera_ids, id],
    }));
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/api/schedules', form);
      toast.success('Schedule created');
      setForm({ teacher_id: '', class_name: '', session_date: '', start_time: '', end_time: '', camera_ids: [] });
      load();
    } catch { toast.error('Failed to create schedule'); }
    finally { setSaving(false); }
  }

  async function remove(id: number) {
    if (!confirm('Delete this schedule?')) return;
    await api.delete(`/api/schedules/${id}`);
    load();
  }

  const input = 'w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500';

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">Schedules</h1>

      <form onSubmit={create} className="bg-white border rounded-2xl p-6 mb-8 space-y-4">
        <h2 className="font-semibold text-gray-700">New Schedule</h2>
        <div className="grid grid-cols-2 gap-4">
          <input className={input} placeholder="Class name" required value={form.class_name}
            onChange={e => setForm(f => ({ ...f, class_name: e.target.value }))} />
          <select className={input} required value={form.teacher_id}
            onChange={e => setForm(f => ({ ...f, teacher_id: e.target.value }))}>
            <option value="">— Assign teacher —</option>
            {teachers.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <input type="date" className={input} required value={form.session_date}
            onChange={e => setForm(f => ({ ...f, session_date: e.target.value }))} />
          <div className="flex gap-2">
            <input type="time" className={input} required value={form.start_time}
              onChange={e => setForm(f => ({ ...f, start_time: e.target.value }))} />
            <input type="time" className={input} required value={form.end_time}
              onChange={e => setForm(f => ({ ...f, end_time: e.target.value }))} />
          </div>
        </div>
        <div>
          <p className="text-sm font-medium text-gray-600 mb-2">Cameras</p>
          {/* A labeled field with nothing rendered under it (zero cameras)
              looked identical to a missing control -- this is the actual
              control, working correctly, just invisible with no data. An
              explicit empty state means it never looks broken again
              regardless of data state. */}
          {cameras.length === 0 ? (
            <p className="text-xs text-gray-400">
              No cameras yet — <a href="/cameras" className="underline hover:text-indigo-500">add one first</a>.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {cameras.map(c => (
                <button type="button" key={c.id} onClick={() => toggleCamera(c.id)}
                  className={`text-xs px-3 py-1.5 rounded-full border transition ${
                    form.camera_ids.includes(c.id)
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'text-gray-600 hover:border-indigo-400'
                  }`}>
                  {c.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <button type="submit" disabled={saving}
          className="bg-indigo-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">
          {saving ? 'Creating…' : 'Create Schedule'}
        </button>
      </form>

      {loading ? <SkeletonRows /> : (
        <div className="space-y-3">
          {schedules.map(s => (
            <div key={s.id} className="bg-white border rounded-xl p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">{s.class_name}</p>
                <p className="text-sm text-gray-500">{s.teacher_name} · {s.session_date?.slice(0,10)} · {s.start_time}–{s.end_time}</p>
              </div>
              <button onClick={() => remove(s.id)}
                className="text-red-500 text-sm hover:text-red-700">Delete</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
