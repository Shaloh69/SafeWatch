'use client';
/**
 * Multi-angle face enrollment for one student (SAFEWATCH_MODEL_TRAINING.md C1/C1a: several reference
 * photos per student is the biggest recognition win for a walking, off-axis camera view).
 * Embedded in the Students profile sheet. TWIN COMPONENT: identical in both apps.
 * Goes through APIserver → AIserver; when AIserver is unreachable it says so instead of showing
 * an empty checklist (an empty list would read as "no photos yet").
 */
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Camera, CheckCircle2, CloudOff, Loader2, Upload } from 'lucide-react';
import api from '@/lib/api';

const ANGLES = [
  { key: 'front', label: 'Front', hint: 'Looking at the camera' },
  { key: 'down', label: 'Down', hint: "Match the real camera's tilt" },
  { key: 'left', label: 'Left', hint: 'Turned about 30°' },
  { key: 'right', label: 'Right', hint: 'Turned about 30°' },
  { key: 'no_glasses', label: 'No glasses', hint: 'Without eye shield or glasses' },
] as const;

export default function EnrollmentPanel({ studentId }: { studentId: number; studentName?: string }) {
  const [covered, setCovered] = useState<Set<string>>(new Set());
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [uploading, setUploading] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<{ angles_covered: string[] }>(`/api/students/${studentId}/enrollment-status`);
      setCovered(new Set(data.angles_covered)); setState('ready');
    } catch { setState('unavailable'); }
  }, [studentId]);
  useEffect(() => { void load(); }, [load]);

  async function upload(angle: string, file: File) {
    setUploading(angle);
    const form = new FormData(); form.append('image', file); form.append('angle', angle);
    try {
      await api.post(`/api/students/${studentId}/enroll-face`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
      toast.success(`${angle.replace('_', ' ')} photo saved`); void load();
    } catch (err) {
      // AIserver rejects blurry / no-face / low-confidence photos with a specific message (app/quality.py).
      const r = (err as { response?: { status?: number; data?: { error?: string; detail?: string } } }).response;
      toast.error(r?.data?.error ?? r?.data?.detail ?? (r ? `Photo rejected (${r.status})` : 'Face recognition service unreachable'));
    } finally { setUploading(null); }
  }

  if (state === 'unavailable') {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-border bg-canvas px-4 py-3 text-sm">
        <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-foreground-muted" />
        <span><span className="font-medium">Face recognition service is offline.</span><span className="block text-foreground-muted">Photo status and uploads need AIserver running. Nothing has been changed.</span>
          <button onClick={() => { setState('loading'); void load(); }} className="mt-1 text-link underline">Try again</button></span>
      </div>
    );
  }
  return (
    <div>
      <p className="mb-3 text-xs text-foreground-muted">{state === 'loading' ? 'Checking photos…' : `${covered.size} of ${ANGLES.length} angles saved. More angles help recognise a student walking past at an angle.`}</p>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {ANGLES.map((a) => {
          const done = covered.has(a.key);
          return (
            <li key={a.key}>
              <label className={`flex h-full cursor-pointer flex-col gap-1 rounded-xl border p-3 transition-colors ${done ? 'border-compliant/40 bg-compliant/5' : 'border-border hover:bg-surface-raised'}`}>
                <span className="flex items-center justify-between">
                  <span className="text-sm font-semibold">{a.label}</span>
                  {uploading === a.key ? <Loader2 className="h-4 w-4 animate-spin" /> : done ? <CheckCircle2 className="h-4 w-4 text-compliant" /> : <Camera className="h-4 w-4 text-foreground-muted" />}
                </span>
                <span className="text-xs text-foreground-muted">{a.hint}</span>
                <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-accent"><Upload className="h-3 w-3" />{done ? 'Replace' : 'Upload'}</span>
                <input type="file" accept="image/*" className="sr-only" disabled={state !== 'ready' || uploading !== null}
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(a.key, f); e.target.value = ''; }} aria-label={`Upload ${a.label} photo`} />
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
