'use client';
import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { toast } from 'sonner';
import { SkeletonRows } from '@/components/Skeleton';

interface Camera {
  id: number;
  name: string;
  location: string;
  stream_url: string | null;
  status: 'online' | 'offline' | 'error';
}

const STATUS_STYLE: Record<string, string> = {
  online:  'bg-green-100 text-green-700',
  offline: 'bg-gray-100 text-gray-600',
  error:   'bg-red-100 text-red-700',
};

export default function CamerasPage() {
  const [cameras,    setCameras]    = useState<Camera[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [name,       setName]       = useState('');
  const [location,   setLocation]   = useState('');
  const [streamUrl,  setStreamUrl]  = useState('');
  const [saving,     setSaving]     = useState(false);

  async function load() {
    const { data } = await api.get<Camera[]>('/api/cameras');
    setCameras(data);
    setLoading(false);
  }
  useEffect(() => { void load(); }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/api/cameras', { name, location, stream_url: streamUrl || undefined });
      toast.success('Camera added');
      setName(''); setLocation(''); setStreamUrl('');
      void load();
    } catch {
      toast.error('Failed to add camera');
    } finally {
      setSaving(false);
    }
  }

  async function setStatus(id: number, status: string) {
    try {
      await api.put(`/api/cameras/${id}/status`, { status });
      void load();
    } catch {
      toast.error('Failed to update status');
    }
  }

  async function remove(id: number, cameraName: string) {
    if (!confirm(`Delete ${cameraName}?`)) return;
    try {
      await api.delete(`/api/cameras/${id}`);
      void load();
    } catch (e: any) {
      // Cameras with attendance/detection history are RESTRICTed, not
      // cascade-deleted (SAFEWATCH_FUNCTIONALITY_REVAMP.md §2.7) — surface
      // the server's explanation rather than a generic failure message.
      toast.error(e?.response?.data?.error ?? 'Failed to delete camera');
    }
  }

  const input = 'w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500';

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">Cameras</h1>

      <form onSubmit={create} className="bg-white border rounded-2xl p-6 mb-8 space-y-4">
        <h2 className="font-semibold text-gray-700">Add Camera</h2>
        <input className={input} placeholder="Name" required value={name}
          onChange={e => setName(e.target.value)} />
        <input className={input} placeholder="Location" required value={location}
          onChange={e => setLocation(e.target.value)} />
        <input className={input} placeholder="RTSP stream URL (optional)" value={streamUrl}
          onChange={e => setStreamUrl(e.target.value)} />
        <button type="submit" disabled={saving}
          className="bg-green-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-green-700 disabled:opacity-50">
          {saving ? 'Adding…' : 'Add Camera'}
        </button>
      </form>

      {loading ? <SkeletonRows /> : (
        <div className="space-y-3">
          {cameras.map(c => (
            <div key={c.id} className="bg-white border rounded-xl p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">{c.name}</p>
                <p className="text-sm text-gray-500">{c.location}</p>
              </div>
              <div className="flex items-center gap-3">
                <select
                  value={c.status}
                  onChange={e => setStatus(c.id, e.target.value)}
                  className={`text-xs font-medium px-2 py-0.5 rounded-full border-0 ${STATUS_STYLE[c.status]}`}
                >
                  <option value="online">online</option>
                  <option value="offline">offline</option>
                  <option value="error">error</option>
                </select>
                <button onClick={() => remove(c.id, c.name)}
                  className="text-red-500 text-sm hover:text-red-700">
                  Delete
                </button>
              </div>
            </div>
          ))}
          {cameras.length === 0 && <p className="text-gray-400 text-sm">No cameras yet.</p>}
        </div>
      )}
    </div>
  );
}
