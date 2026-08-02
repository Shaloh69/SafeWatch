'use client';
import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { toast } from 'sonner';

// SAFEWATCH_MODEL_TRAINING.md C1/C1a -- multiple reference photos per
// student, at specific angles, is "the highest-leverage improvement
// available" for recognition accuracy. The backend (AIserver's
// /api/faces/enroll) already supported multiple embeddings per student --
// the actual gap was that no dashboard UI ever called it more than once per
// student, or at all outside the single-photo unknown-face flow. This is
// that missing UI.
const ANGLES = [
  { key: 'front', label: 'Front' },
  { key: 'down', label: "Down (match the camera's real mounting tilt)" },
  { key: 'left', label: 'Left' },
  { key: 'right', label: 'Right' },
  { key: 'no_glasses', label: 'No glasses' },
] as const;

interface Props {
  studentId: number;
  studentName: string;
  onClose: () => void;
}

interface EnrollmentStatus {
  angles_covered: string[];
}

export default function EnrollmentPanel({ studentId, studentName, onClose }: Props) {
  const [covered, setCovered] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState<string | null>(null);

  async function loadStatus() {
    try {
      const { data } = await api.get<EnrollmentStatus>(`/api/students/${studentId}/enrollment-status`);
      setCovered(new Set(data.angles_covered));
    } catch {
      // Depends on AIserver being reachable -- fail open to an empty
      // checklist rather than blocking the whole panel from opening.
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadStatus(); }, [studentId]);

  async function upload(angle: string, file: File) {
    setUploading(angle);
    const form = new FormData();
    form.append('image', file);
    form.append('angle', angle);
    try {
      await api.post(`/api/students/${studentId}/enroll-face`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      toast.success(`${angle.replace('_', ' ')} photo saved`);
      void loadStatus();
    } catch (err) {
      // AIserver rejects blurry/no-face/low-confidence photos with a
      // specific 422 message (server/AIserver/app/quality.py) -- surface
      // that exact reason, not a generic failure toast.
      const message =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error
        ?? 'Enrollment photo rejected';
      toast.error(message);
    } finally {
      setUploading(null);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
        <h2 className="font-bold text-lg mb-1">Enroll face photos — {studentName}</h2>
        <p className="text-sm text-gray-500 mb-4">
          Multiple angles improve recognition accuracy for a walking, off-axis camera view.
          Capture the &quot;down&quot; angle matching this room&apos;s actual camera tilt, not a generic downward photo.
        </p>

        {loading ? (
          <p className="text-sm text-gray-400 mb-4">Loading progress…</p>
        ) : (
          <div className="space-y-2 mb-4">
            {ANGLES.map(a => (
              <label
                key={a.key}
                className="flex items-center justify-between border rounded-lg px-3 py-2 cursor-pointer hover:bg-gray-50"
              >
                <span className="text-sm flex items-center gap-2">
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] shrink-0 ${
                      covered.has(a.key) ? 'bg-green-500 text-white' : 'bg-gray-200 text-gray-500'
                    }`}
                  >
                    {covered.has(a.key) ? '✓' : ''}
                  </span>
                  {a.label}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploading === a.key}
                  onChange={e => {
                    const file = e.target.files?.[0];
                    if (file) void upload(a.key, file);
                    e.target.value = '';
                  }}
                />
                <span className="text-xs text-blue-600 shrink-0">
                  {uploading === a.key ? 'Uploading…' : covered.has(a.key) ? 'Replace' : 'Upload'}
                </span>
              </label>
            ))}
          </div>
        )}

        <button
          onClick={onClose}
          className="w-full border py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-50"
        >
          Done
        </button>
      </div>
    </div>
  );
}
