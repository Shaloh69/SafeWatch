'use client';
import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { toast } from 'sonner';
import { SkeletonRows } from '@/components/Skeleton';

interface Teacher { id: number; name: string; email: string; created_at: string }

export default function TeachersPage() {
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [name,     setName]     = useState('');
  const [email,    setEmail]    = useState('');
  const [password, setPassword] = useState('');
  const [saving,   setSaving]   = useState(false);

  async function load() {
    const { data } = await api.get<Teacher[]>('/api/teachers');
    setTeachers(data);
    setLoading(false);
  }
  useEffect(() => { void load(); }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/api/teachers', { name, email, password });
      toast.success('Teacher created');
      setName(''); setEmail(''); setPassword('');
      void load();
    } catch {
      toast.error('Failed — email may already exist');
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: number, teacherName: string) {
    if (!confirm(`Delete ${teacherName}?`)) return;
    await api.delete(`/api/teachers/${id}`);
    void load();
  }

  const input = 'w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500';

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">Teachers</h1>

      <form onSubmit={create} className="bg-white border rounded-2xl p-6 mb-8 space-y-4">
        <h2 className="font-semibold text-gray-700">Add Teacher</h2>
        <input className={input} placeholder="Full name" required value={name}
          onChange={e => setName(e.target.value)} />
        <input type="email" className={input} placeholder="Email" required value={email}
          onChange={e => setEmail(e.target.value)} />
        <input type="password" className={input} placeholder="Temporary password" required value={password}
          onChange={e => setPassword(e.target.value)} />
        <button type="submit" disabled={saving}
          className="bg-purple-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-purple-700 disabled:opacity-50">
          {saving ? 'Creating…' : 'Create Teacher'}
        </button>
      </form>

      {loading ? <SkeletonRows /> : (
        <div className="space-y-3">
          {teachers.map(t => (
            <div key={t.id} className="bg-white border rounded-xl p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">{t.name}</p>
                <p className="text-sm text-gray-500">{t.email}</p>
              </div>
              <button onClick={() => remove(t.id, t.name)}
                className="text-red-500 text-sm hover:text-red-700">
                Remove
              </button>
            </div>
          ))}
          {teachers.length === 0 && <p className="text-gray-400 text-sm">No teachers yet.</p>}
        </div>
      )}
    </div>
  );
}
