'use client';
/**
 * Multi-angle face enrollment for one student (SAFEWATCH_MODEL_TRAINING.md C1/C1a: several reference
 * photos per student is the biggest recognition win for a walking, off-axis camera view).
 * Embedded in the Students profile sheet. TWIN COMPONENT: identical in both apps.
 * Goes through APIserver → AIserver; when AIserver is unreachable it says so instead of showing
 * an empty checklist (an empty list would read as "no photos yet").
 * Admins also get "Saved faces" (S2.3 undo path): every face the student is recognised by, from the DB (works with
 * AIserver offline), with Remove (e.g. a wrong Unknown naming). The API is the gate (admin only); hiding it for
 * teachers is UX, not access control.
 */
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Camera, CheckCircle2, CloudOff, Loader2, ScanFace, Trash2, Upload } from 'lucide-react';
import api from '@/lib/api';
import CropImage from '@/components/CropImage';
import { dbUtc } from '@/lib/format';

const ANGLES = [
  { key: 'front', label: 'Front', hint: 'Looking at the camera' },
  { key: 'down', label: 'Down', hint: "Match the real camera's tilt" },
  { key: 'left', label: 'Left', hint: 'Turned about 30°' },
  { key: 'right', label: 'Right', hint: 'Turned about 30°' },
  { key: 'no_glasses', label: 'No glasses', hint: 'Without eye shield or glasses' },
] as const;

export default function EnrollmentPanel({ studentId, studentName, role = 'teacher' }: { studentId: number; studentName?: string; role?: 'admin' | 'teacher' }) {
  const [facesKey, setFacesKey] = useState(0);
  const panel = <AnglesPanel studentId={studentId} onSaved={() => setFacesKey((k) => k + 1)} />;
  if (role !== 'admin') return panel;
  return (<div className="space-y-5">{panel}<SavedFaces key={facesKey} studentId={studentId} studentName={studentName} /></div>);
}

function AnglesPanel({ studentId, onSaved }: { studentId: number; onSaved: () => void }) {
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
      toast.success(`${angle.replace('_', ' ')} photo saved`); void load(); onSaved();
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

type Face = { id: number; source_url: string | null; angle: string | null; created_at: string };

function SavedFaces({ studentId, studentName }: { studentId: number; studentName?: string }) {
  const [faces, setFaces] = useState<Face[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { const { data } = await api.get<Face[]>(`/api/students/${studentId}/embeddings`); setFaces(data); setFailed(false); }
    catch { setFailed(true); }
  }, [studentId]);
  useEffect(() => { void load(); }, [load]);

  async function remove(id: number) {
    setBusy(true);
    try { await api.delete(`/api/students/${studentId}/embeddings/${id}`); toast.success('Face removed. It is no longer used to recognise this student.'); setAsking(null); await load(); }
    catch (err) {
      const r = (err as { response?: { status?: number; data?: { error?: string } } }).response;
      toast.error(r?.data?.error ?? (r ? `Could not remove the face (${r.status})` : 'Server unreachable. Nothing was removed.'));
    } finally { setBusy(false); }
  }

  return (
    <section aria-label="Saved faces">
      <h4 className="flex items-center gap-2 text-sm font-semibold"><ScanFace className="h-4 w-4 text-foreground-muted" />Saved faces{faces ? <span className="font-normal text-foreground-muted">· {faces.length}</span> : null}</h4>
      <p className="mt-1 text-xs text-foreground-muted">Every face the system recognises this student by: uploaded photos and Unknown sightings a teacher named. Remove one that belongs to someone else.</p>
      {failed ? (
        <p className="mt-2 text-sm text-foreground-muted">Couldn&apos;t load the saved faces. <button onClick={() => void load()} className="text-link underline">Try again</button></p>
      ) : faces === null ? (
        <p className="mt-2 text-xs text-foreground-muted">Loading…</p>
      ) : faces.length === 0 ? (
        <p className="mt-2 rounded-xl border border-dashed border-border px-4 py-4 text-center text-sm text-foreground-muted">No saved faces: this student can&apos;t be recognised yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border">
          {faces.map((f, i) => {
            const label = f.angle ? `${f.angle[0].toUpperCase()}${f.angle.slice(1).replace('_', ' ')} photo` : 'From a named sighting';
            const when = dbUtc(f.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
            return (
              <li key={f.id} className={`flex items-center gap-3 px-3 py-2.5 ${asking === f.id ? 'bg-violation/5' : ''}`}>
                <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-border bg-canvas">
                  {f.source_url
                    ? <CropImage src={f.source_url} alt={`Face ${i + 1}`} fill sizes="40px" className="object-cover" />
                    : <ScanFace className="absolute inset-0 m-auto h-5 w-5 text-foreground-muted" aria-hidden />}
                </span>
                {asking === f.id ? (
                  <>
                    <span className="min-w-0 flex-1 text-sm"><span className="block font-medium">Remove this face?</span><span className="block text-xs text-foreground-muted">{studentName ?? 'This student'} stops being recognised by it.</span></span>
                    <button onClick={() => setAsking(null)} className="h-8 rounded-lg border border-border px-3 text-xs font-medium hover:bg-surface-raised">Cancel</button>
                    <button onClick={() => void remove(f.id)} disabled={busy} className="h-8 rounded-lg bg-violation px-3 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-60">{busy ? 'Removing…' : 'Remove'}</button>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 text-sm"><span className="block truncate font-medium">{label}</span><span className="block text-xs text-foreground-muted">Face {i + 1} · saved {when}</span></span>
                    <button onClick={() => setAsking(f.id)} disabled={busy} aria-label={`Remove face ${i + 1}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-foreground-muted hover:border-violation/50 hover:text-violation"><Trash2 className="h-3.5 w-3.5" />Remove</button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
