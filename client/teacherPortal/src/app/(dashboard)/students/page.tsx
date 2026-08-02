'use client';
import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { SkeletonRows } from '@/components/Skeleton';
import EnrollmentPanel from '@/components/EnrollmentPanel';

interface Student {
  id: number;
  name: string;
  student_number: string | null;
  is_enrolled: number;
}

export default function StudentsPage() {
  const [students, setStudents] = useState<Student[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [enrolling, setEnrolling] = useState<Student | null>(null);

  useEffect(() => {
    api.get<Student[]>('/api/students').then(r => setStudents(r.data)).finally(() => setLoading(false));
  }, []);

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">Students</h1>

      {loading ? <SkeletonRows /> : (
        <div className="space-y-3">
          {students.map(s => (
            <div key={s.id} className="bg-white border rounded-xl p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">{s.name}</p>
                <p className="text-sm text-gray-500">{s.student_number ?? 'No student number'}</p>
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
