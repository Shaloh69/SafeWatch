'use client';
/**
 * Students. Layout after contacts/users directory templates (stats strip, search + filter chips,
 * data table, profile side sheet) per TRACK-RULES §2c. Figma has no students frame; built in its
 * scheme. TWIN COMPONENT: identical in both apps (admin can add students).
 * Data/actions: live APIserver (/api/students, /api/attendance, PATCH name, face enrollment via
 * EnrollmentPanel, which goes through AIserver).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import CropImage from '@/components/CropImage';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { AlertTriangle, ArrowUpRight, Pencil, Plus, RefreshCw, Search, ShieldX, Trash2, UserPlus, UserRound, X } from 'lucide-react';
import api from '@/lib/api';
import { errMsg } from '@/lib/useDatabaseData';
import { type Attendance, clock, dbWall, timeAgo, violationLabel } from '@/lib/format';
import EnrollmentPanel from '@/components/EnrollmentPanel';
import { Skeleton } from '@/components/Skeleton';

type Role = 'admin' | 'teacher';
interface Student { id: number; name: string; student_number: string | null; is_enrolled: number; thumbnail_url: string | null; enrolled_by_name: string | null; created_at: string; mine?: boolean }
const clean = (n: string) => n.replace(/^\[FX\]\s*/, '');

export default function StudentsView({ role }: { role: Role }) {
  const [students, setStudents] = useState<Student[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'named' | 'unnamed'>('all');
  const params = useSearchParams();
  // ?open=<student id>: opens that profile sheet (link back from the full profile page)
  const [openId, setOpenId] = useState<number | null>(() => (/^\d+$/.test(params.get('open') ?? '') ? Number(params.get('open')) : null));
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, a] = await Promise.all([api.get<Student[]>('/api/students'), api.get<Attendance[]>('/api/attendance')]);
      // S-12: a teacher's list also carries a name-only directory of other classes' students (mine: false, for Mark
      // present); this page is "My classes", so it shows only their own. Admin rows are always mine.
      setStudents(s.data.filter((x) => x.mine !== false)); setAttendance(a.data); setState('ready'); setError('');
    } catch (e) { setError(errMsg(e)); setState((x) => (x === 'ready' ? 'ready' : 'error')); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const stats = useMemo(() => {
    const m = new Map<number, { seen: number; viol: number; last?: Attendance }>();
    attendance.forEach((a) => {
      const r = m.get(a.student_id) ?? { seen: 0, viol: 0 };
      r.seen++; if (a.ppe_status === 'NON_COMPLIANT') r.viol++;
      if (!r.last || dbWall(a.detected_at) > dbWall(r.last.detected_at)) r.last = a;
      m.set(a.student_id, r);
    });
    return m;
  }, [attendance]);
  const named = (s: Student) => s.is_enrolled === 1 && s.name !== 'Unknown';
  const shown = students.filter((s) => (filter === 'all' || (filter === 'named' ? named(s) : !named(s)))
    && (!q || `${s.name} ${s.student_number ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  const loading = state === 'loading';
  const open = students.find((s) => s.id === openId) ?? null;
  const withViol = students.filter((s) => (stats.get(s.id)?.viol ?? 0) > 0).length;

  return (
    <div className="mx-auto max-w-[1320px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-extrabold tracking-tight">Students</h1>
          <p className="mt-1 text-[15px] text-foreground-muted">{role === 'admin'
            ? 'Everyone the camera has learned to recognise. New faces start Unknown until a teacher names them.'
            : 'Students you named or the camera saw in your classes. New faces start Unknown until a teacher names them.'}</p>
        </div>
        {role === 'admin' && <button onClick={() => setAdding(true)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover"><UserPlus className="h-4 w-4" /> Add student</button>}
      </div>
      {state === 'error' && (
        <div role="alert" className="mt-5 flex items-center gap-3 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 text-violation" /> {error} Students can&apos;t load.
          <button onClick={load} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Retry</button>
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[['Students', students.length], ['Named', students.filter(named).length], ['Waiting for a name', students.filter((s) => !named(s)).length], ['With PPE violations', withViol]].map(([k, v]) => (
          <div key={k as string} className="rounded-2xl border border-border bg-surface p-4"><p className="text-sm text-foreground-muted">{k}</p>
            <div className={`mt-1 text-[28px] font-bold tabular-nums ${k === 'With PPE violations' && v ? 'text-violation' : ''}`}>{loading ? <Skeleton className="h-8 w-12" /> : state === 'error' ? '—' : v}</div></div>
        ))}
      </div>

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative flex-1 sm:max-w-xs"><span className="sr-only">Search students</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or student no." className="h-10 w-full rounded-lg border border-border bg-surface pl-9 pr-3 text-sm focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/20" /></label>
        <div className="flex gap-1.5" role="group" aria-label="Filter">
          {([['all', 'All'], ['named', 'Named'], ['unnamed', 'Waiting for a name']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k} className={`h-9 whitespace-nowrap rounded-lg border px-3 text-sm ${filter === k ? 'border-accent/60 bg-accent/10' : 'border-border text-foreground-muted hover:text-foreground'}`}>{l}</button>
          ))}
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl border border-border bg-surface">
        <table className="hidden w-full text-left text-sm md:table">
          <thead className="whitespace-nowrap border-b border-border bg-canvas/50 text-xs uppercase tracking-wider text-foreground-muted">
            <tr><th className="px-4 py-3 font-medium">Student</th><th className="px-4 py-3 font-medium">Last seen</th><th className="px-4 py-3 font-medium text-right">Walk-bys</th><th className="px-4 py-3 font-medium text-right">Violations</th><th className="px-4 py-3 font-medium">Named by</th></tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading && [0, 1, 2, 3].map((i) => <tr key={i}><td colSpan={5} className="px-4 py-2"><Skeleton className="h-10 w-full" /></td></tr>)}
            {!loading && shown.map((s) => {
              const st = stats.get(s.id);
              return (
                <tr key={s.id} onClick={() => setOpenId(s.id)} className="cursor-pointer hover:bg-surface-raised/60">
                  <td className="px-4 py-2.5"><span className="flex items-center gap-3">
                    <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-surface-raised">{s.thumbnail_url ? <CropImage src={s.thumbnail_url} alt="" fill sizes="40px" className="object-cover" /> : <UserRound className="absolute inset-0 m-auto h-5 w-5 text-foreground-muted" />}</span>
                    <span className="min-w-0"><span className={`block truncate font-medium ${named(s) ? '' : 'text-pending'}`}>{s.name}</span><span className="block text-xs tabular-nums text-foreground-muted">{s.student_number ?? 'no student no.'}</span></span></span></td>
                  <td className="whitespace-nowrap px-4 py-2.5">{st?.last ? <>{timeAgo(dbWall(st.last.detected_at))}<span className="block text-xs text-foreground-muted">{clean(st.last.class_name)}</span></> : <span className="text-foreground-muted">never</span>}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{st?.seen ?? 0}</td>
                  <td className={`px-4 py-2.5 text-right tabular-nums ${st?.viol ? 'font-semibold text-violation' : ''}`}>{st?.viol ?? 0}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-foreground-muted">{s.enrolled_by_name ?? '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <ul className="divide-y divide-border md:hidden">
          {loading && [0, 1, 2].map((i) => <li key={i} className="p-3"><Skeleton className="h-12 w-full" /></li>)}
          {!loading && shown.map((s) => (
            <li key={s.id}><button onClick={() => setOpenId(s.id)} className="flex w-full items-center gap-3 p-3 text-left">
              <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-full bg-surface-raised">{s.thumbnail_url ? <CropImage src={s.thumbnail_url} alt="" fill sizes="44px" className="object-cover" /> : <UserRound className="absolute inset-0 m-auto h-5 w-5 text-foreground-muted" />}</span>
              <span className="min-w-0 flex-1"><span className={`block truncate font-medium ${named(s) ? '' : 'text-pending'}`}>{s.name}</span><span className="block text-xs text-foreground-muted">{s.student_number ?? 'no student no.'} · {stats.get(s.id)?.seen ?? 0} walk-bys</span></span>
              {(stats.get(s.id)?.viol ?? 0) > 0 && <span className="rounded-full bg-violation/15 px-2 py-0.5 text-xs font-semibold text-violation">{stats.get(s.id)?.viol}</span>}
            </button></li>
          ))}
        </ul>
        {!loading && state !== 'error' && shown.length === 0 && <p className="px-5 py-12 text-center text-sm text-foreground-muted">{q || filter !== 'all' ? 'No student matches.' : 'No students yet. Faces appear here after a teacher names them.'}</p>}
      </div>

      {open && <Profile s={open} role={role} rows={attendance.filter((a) => a.student_id === open.id)} onClose={() => setOpenId(null)} onSaved={load} onDeleted={() => { setOpenId(null); load(); }} />}
      {adding && <AddStudent onClose={() => setAdding(false)} onAdded={() => { setAdding(false); load(); }} />}
    </div>
  );
}

function Sheet({ kicker, title, onClose, children }: { kicker: string; title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={title}>
      <button className="absolute inset-0 bg-[rgb(var(--shadow-rgb)/0.55)]" aria-label="Close" onClick={onClose} />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-[520px] flex-col border-l border-border bg-surface shadow-2xl animate-[sw-sheet-r_220ms_ease-out_both]">
        <header className="flex items-start gap-3 border-b border-border p-5">
          <div className="min-w-0 flex-1"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-foreground-muted">{kicker}</p><h2 className="mt-1 truncate text-2xl font-bold">{title}</h2></div>
          <button onClick={onClose} aria-label="Close" className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-surface-raised"><X className="h-5 w-5" /></button>
        </header>
        <div className="flex-1 space-y-6 overflow-y-auto p-5">{children}</div>
      </aside>
    </div>
  );
}

function Profile({ s, role, rows, onClose, onSaved, onDeleted }: { s: Student; role: Role; rows: Attendance[]; onClose: () => void; onSaved: () => void; onDeleted: () => void }) {
  const [edit, setEdit] = useState(false);
  // delete (owner 2026-11-26): erases EVERYTHING about the student; two steps, the second names what goes
  const [confirmDel, setConfirmDel] = useState(false);
  async function erase() {
    setBusy(true);
    try {
      const { data } = await api.delete<{ deleted: { events: number; attendance: number; faces: number } }>(`/api/students/${s.id}`);
      toast.success(`${s.name} deleted: ${data.deleted.events} walk-by${data.deleted.events === 1 ? '' : 's'}, ${data.deleted.attendance} attendance record${data.deleted.attendance === 1 ? '' : 's'} and ${data.deleted.faces} face photo${data.deleted.faces === 1 ? '' : 's'} erased`);
      onDeleted();
    } catch (e) { toast.error(errMsg(e)); setBusy(false); }
  }
  const [name, setName] = useState(s.name === 'Unknown' ? '' : s.name);
  const [num, setNum] = useState(s.student_number ?? '');
  const [busy, setBusy] = useState(false);
  const recent = [...rows].sort((a, b) => dbWall(b.detected_at).getTime() - dbWall(a.detected_at).getTime()).slice(0, 6);
  async function save() {
    setBusy(true);
    try { await api.patch(`/api/students/${s.id}/name`, { name: name.trim(), student_number: num.trim() || undefined }); toast.success('Saved'); setEdit(false); onSaved(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet kicker="Student" title={s.name} onClose={onClose}>
      <div className="flex items-center gap-4">
        <span className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-surface-raised">{s.thumbnail_url ? <CropImage src={s.thumbnail_url} alt="" fill sizes="80px" className="object-cover" /> : <UserRound className="absolute inset-0 m-auto h-8 w-8 text-foreground-muted" />}</span>
        {!edit ? (
          <div className="min-w-0 flex-1"><p className="text-sm tabular-nums text-foreground-muted">{s.student_number ?? 'No student number'}</p><p className="text-xs text-foreground-muted">Named by {s.enrolled_by_name ?? '—'}</p>
            <button onClick={() => setEdit(true)} className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium hover:bg-surface-raised"><Pencil className="h-3.5 w-3.5" /> Edit name</button></div>
        ) : (
          <div className="grid flex-1 gap-2">
            <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" className="h-9 rounded-lg border border-border bg-canvas px-3 text-sm" />
            <input aria-label="Student number" value={num} onChange={(e) => setNum(e.target.value)} placeholder="Student no." className="h-9 rounded-lg border border-border bg-canvas px-3 text-sm" />
            <div className="flex gap-2"><button onClick={() => setEdit(false)} className="h-8 rounded-lg border border-border px-3 text-xs">Cancel</button><button disabled={!name.trim() || busy} onClick={save} className="h-8 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button></div>
          </div>
        )}
      </div>
      <Link href={`/students/${s.id}`} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-border text-sm font-medium hover:bg-surface-raised">Open full profile <ArrowUpRight className="h-4 w-4" /></Link>
      <dl className="grid grid-cols-3 gap-2 text-center">
        {[['Walk-bys', rows.length], ['Full PPE', rows.filter((r) => r.ppe_status === 'COMPLIANT').length], ['Violations', rows.filter((r) => r.ppe_status === 'NON_COMPLIANT').length]].map(([k, v]) => (
          <div key={k as string} className="rounded-xl bg-canvas py-3"><dd className={`text-xl font-bold tabular-nums ${k === 'Violations' && v ? 'text-violation' : ''}`}>{v}</dd><dt className="text-[11px] text-foreground-muted">{k}</dt></div>
        ))}
      </dl>
      <section>
        <h3 className="text-sm font-semibold">Recent walk-bys</h3>
        <ul className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border">
          {recent.map((r) => (
            <li key={r.id}><Link href={`/attendance?schedule=${r.schedule_id}`} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-surface-raised">
              {r.ppe_status === 'NON_COMPLIANT' ? <ShieldX className="h-4 w-4 text-violation" /> : <span className={`h-2 w-2 rounded-full ${r.ppe_status === 'COMPLIANT' ? 'bg-compliant' : 'bg-foreground-muted'}`} />}
              <span className="min-w-0 flex-1"><span className="block truncate">{clean(r.class_name)}</span><span className="block truncate text-xs text-foreground-muted">{clock(dbWall(r.detected_at))} · {r.ppe_status === 'NON_COMPLIANT' ? `no ${(r.violations ?? []).map(violationLabel).join(', ')}` : r.ppe_status === 'COMPLIANT' ? 'full PPE' : r.source === 'manual' ? 'manual mark' : 'not checked'}</span></span>
            </Link></li>
          ))}
          {recent.length === 0 && <li className="px-4 py-5 text-center text-sm text-foreground-muted">Not seen yet.</li>}
        </ul>
      </section>
      <section>
        <h3 className="mb-2 text-sm font-semibold">Face photos for recognition</h3>
        <EnrollmentPanel studentId={s.id} studentName={s.name} role={role} />
      </section>
      <section className="rounded-xl border border-violation/40 p-4">
        <h3 className="text-sm font-semibold">Delete this student</h3>
        {!confirmDel ? (
          <>
            <p className="mt-1 text-xs text-foreground-muted">Erases the student and everything recorded about them. This cannot be undone.</p>
            <button onClick={() => setConfirmDel(true)} className="mt-3 inline-flex h-9 items-center gap-2 rounded-lg border border-violation/60 px-3 text-sm font-semibold text-violation hover:bg-violation/10"><Trash2 className="h-4 w-4" /> Delete student</button>
          </>
        ) : (
          <div role="alert" className="mt-2">
            <p className="text-sm">Delete <b>{s.name}</b> for good? Their face photos, every attendance record, every walk-by replay and all their pictures are erased. They will be <b>Unknown</b> again if the camera sees them.</p>
            <div className="mt-3 flex gap-2">
              <button onClick={() => setConfirmDel(false)} disabled={busy} className="h-9 rounded-lg border border-border px-3 text-sm">Cancel</button>
              <button onClick={erase} disabled={busy} className="inline-flex h-9 items-center gap-2 rounded-lg bg-violation px-3 text-sm font-semibold text-white disabled:opacity-50"><Trash2 className="h-4 w-4" /> {busy ? 'Deleting…' : 'Yes, delete everything'}</button>
            </div>
          </div>
        )}
      </section>
    </Sheet>
  );
}

function AddStudent({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [name, setName] = useState(''); const [num, setNum] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true); setErr('');
    try { await api.post('/api/students', { name: name.trim() || undefined, student_number: num.trim() || undefined }); toast.success('Student added'); onAdded(); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet kicker="New record" title="Add a student" onClose={onClose}>
      <p className="text-sm text-foreground-muted">Most students are added when a teacher names an unknown face. Use this to pre-register someone, then add face photos from their profile.</p>
      <label className="block"><span className="mb-1.5 block text-sm font-medium">Full name <span className="font-normal text-foreground-muted">(optional: defaults to Unknown)</span></span><input value={name} onChange={(e) => setName(e.target.value)} className="h-10 w-full rounded-lg border border-border bg-canvas px-3 text-sm" /></label>
      <label className="block"><span className="mb-1.5 block text-sm font-medium">Student number <span className="font-normal text-foreground-muted">(optional)</span></span><input value={num} onChange={(e) => setNum(e.target.value)} className="h-10 w-full rounded-lg border border-border bg-canvas px-3 text-sm" /></label>
      {err && <p role="alert" className="rounded-lg border border-violation/40 bg-violation/10 px-4 py-3 text-sm">{err}</p>}
      <button disabled={busy} onClick={submit} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50"><Plus className="h-4 w-4" />{busy ? 'Saving…' : 'Add student'}</button>
    </Sheet>
  );
}
