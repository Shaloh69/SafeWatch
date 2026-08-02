'use client';
import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { toast } from 'sonner';
import { SkeletonRows } from '@/components/Skeleton';
import EnrollmentPanel from '@/components/EnrollmentPanel';

interface Student {
  id: number;
  name: string;
  student_number: string | null;
  is_enrolled: number;
  enrolled_by_name: string | null;
}

export default function StudentsPage() {
  const [students, setStudents]           = useState<Student[]>([]);
  const [loading,  setLoading]             = useState(true);
  const [name,     setName]               = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [saving,   setSaving]             = useState(false);
  const [enrolling, setEnrolling]         = useState<Student | null>(null);

  async function load() {
    const { data } = await api.get<Student[]>('/api/students');
    setStudents(data);
    setLoading(false);
  }
  useEffect(() => { void load(); }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/api/students', { name: name || undefined, student_number: studentNumber || undefined });
      toast.success('Student added');
      setName(''); setStudentNumber('');
      void load();
    } catch {
      toast.error('Failed to add student');
    } finally {
      setSaving(false);
    }
  }

  const input = 'w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">Students</h1>

      <form onSubmit={create} className="bg-white border rounded-2xl p-6 mb-8 space-y-4">
        <h2 className="font-semibold text-gray-700">Add Student</h2>
        <p className="text-sm text-gray-500 -mt-2">
          Most students get named automatically when a teacher reviews an unrecognised
          face. Use this to pre-register a placeholder record instead.
        </p>
        <input className={input} placeholder="Name (optional — defaults to Unknown)" value={name}
          onChange={e => setName(e.target.value)} />
        <input className={input} placeholder="Student number (optional)" value={studentNumber}
          onChange={e => setStudentNumber(e.target.value)} />
        <button type="submit" disabled={saving}
          className="bg-blue-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50">
          {saving ? 'Adding…' : 'Add Student'}
        </button>
      </form>

      {loading ? <SkeletonRows /> : (
        <div className="space-y-3">
          {students.map(s => (
            <div key={s.id} className="bg-white border rounded-xl p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">{s.name}</p>
                <p className="text-sm text-gray-500">
                  {s.student_number ?? 'No student number'}
                  {s.enrolled_by_name ? ` · enrolled by ${s.enrolled_by_name}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setEnrolling(s)}
                  className="text-xs text-blue-600 hover:underline"
                >
                  Enroll photos
                </button>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                  s.is_enrolled ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'
                }`}>
                  {s.is_enrolled ? 'enrolled' : 'unenrolled'}
                </span>
              </div>
            </div>
          ))}
          {students.length === 0 && <p className="text-gray-400 text-sm">No students yet.</p>}
        </div>
      )}

      {enrolling && (
        <EnrollmentPanel
          studentId={enrolling.id}
          studentName={enrolling.name}
          onClose={() => setEnrolling(null)}
        />
      )}
    </div>
  );
}
