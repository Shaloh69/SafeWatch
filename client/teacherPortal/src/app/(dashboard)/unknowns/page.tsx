'use client';
import { useEffect, useState } from 'react';
import Image from 'next/image';
import api from '@/lib/api';
import { toast } from 'sonner';
import { SkeletonCards } from '@/components/Skeleton';

interface UnknownDetection {
  id: number;
  clip_url: string;
  camera_name: string;
  detected_at: string;
}

export default function UnknownsPage() {
  const [unknowns, setUnknowns]   = useState<UnknownDetection[]>([]);
  const [loading,  setLoading]    = useState(true);
  const [selected, setSelected]   = useState<UnknownDetection | null>(null);
  const [name,     setName]       = useState('');
  const [studentNo,setStudentNo]  = useState('');
  const [saving,   setSaving]     = useState(false);

  async function load() {
    const { data } = await api.get<UnknownDetection[]>('/api/unknowns?status=pending');
    setUnknowns(data);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  async function enroll() {
    if (!selected) return;
    if (!name.trim()) { toast.error('Enter a name'); return; }
    setSaving(true);
    try {
      await api.post(`/api/unknowns/${selected.id}/enroll`, { name, student_number: studentNo });
      toast.success(`${name} enrolled successfully`);
      setSelected(null); setName(''); setStudentNo('');
      load();
    } catch {
      toast.error('Enrollment failed');
    } finally {
      setSaving(false);
    }
  }

  async function dismiss(id: number) {
    await api.post(`/api/unknowns/${id}/dismiss`);
    load();
  }

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">Unidentified Students</h1>

      {loading ? <SkeletonCards /> : (
        <>
          {unknowns.length === 0 && (
            <p className="text-gray-400 text-sm">No pending unknowns. All clear!</p>
          )}

          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {unknowns.map(u => (
              <div key={u.id} className="bg-white border rounded-xl overflow-hidden shadow-sm">
                <div className="relative h-48 bg-gray-100">
                  <Image src={u.clip_url} alt="Unknown person" fill className="object-cover" />
                </div>
                <div className="p-3">
                  <p className="text-xs text-gray-500">
                    {u.camera_name} · {new Date(u.detected_at).toLocaleString()}
                  </p>
                  <div className="flex gap-2 mt-3">
                    <button onClick={() => { setSelected(u); setName(''); setStudentNo(''); }}
                      className="flex-1 bg-blue-600 text-white text-xs py-1.5 rounded-lg hover:bg-blue-700">
                      Name
                    </button>
                    <button onClick={() => dismiss(u.id)}
                      className="flex-1 border text-xs py-1.5 rounded-lg hover:bg-gray-50 text-gray-600">
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {selected && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-xl">
            <h2 className="font-bold text-lg mb-4">Identify Student</h2>
            <div className="relative h-40 bg-gray-100 rounded-lg overflow-hidden mb-4">
              <Image src={selected.clip_url} alt="Unknown person" fill className="object-cover" />
            </div>
            <input placeholder="Full name *" value={name} onChange={e => setName(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-blue-500" />
            <input placeholder="Student number (optional)" value={studentNo}
              onChange={e => setStudentNo(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-blue-500" />
            <div className="flex gap-3">
              <button onClick={() => setSelected(null)}
                className="flex-1 border py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-50">
                Cancel
              </button>
              <button onClick={enroll} disabled={saving}
                className="flex-1 bg-blue-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50">
                {saving ? 'Saving…' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
