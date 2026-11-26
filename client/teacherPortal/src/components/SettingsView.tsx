'use client';
/**
 * Settings. Layout after shadcn's "settings" form example (section nav + stacked form cards) per
 * TRACK-RULES §2c. Content from Figma "Admin Settings": add-subject submission (subject, EDP code)
 * that goes to admin approval (R-20, R-22). TWIN COMPONENT: identical in both apps.
 * Admin: subject catalogue + direct add, and Detection (spec §3.10): the values the offline AI worker actually runs
 * with + retention, READ-ONLY (thresholds move only on measured calibration). Teacher: proposes a subject.
 * Data and actions: live APIserver (/api/subjects, /api/requests, /api/system/detection).
 */
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Archive, BookOpen, Building2, CalendarRange, CheckCircle2, Cpu, Hourglass, Lock, Monitor, Moon, Pencil, Plus, RefreshCw, Sun, Trash2, XCircle } from 'lucide-react';
import api from '@/lib/api';
import { errMsg } from '@/lib/useDatabaseData';
import type { RequestRow } from '@/lib/useAlertsData';
import { dbUtc, timeAgo } from '@/lib/format';
import { THEME_KEY } from '@/components/ThemeToggle';
import { Skeleton } from '@/components/Skeleton';
import { duration } from '@/lib/format';
import { workerSummary, type DetectionReport, type DetectionValue } from '@/lib/workerStatus';

type Role = 'admin' | 'teacher';
interface Subject { id: number; code: string; title: string; edp_code: string; department_id: number; department_name: string }
interface Department { id: number; name: string }

export default function SettingsView({ role }: { role: Role }) {
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [proposals, setProposals] = useState<RequestRow[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [section, setSection] = useState<'subjects' | 'departments' | 'semesters' | 'detection' | 'appearance'>('subjects');

  const load = useCallback(async () => {
    try {
      const [s, d, r] = await Promise.all([api.get<Subject[]>('/api/subjects'), api.get<Department[]>('/api/subjects/departments'),
        role === 'teacher' ? api.get<RequestRow[]>('/api/requests?status=all') : Promise.resolve({ data: [] as RequestRow[] })]);
      setSubjects(s.data); setDepartments(d.data); setProposals(r.data.filter((x) => x.type === 'add_subject')); setState('ready'); setError('');
    } catch (e) { setError(errMsg(e)); setState((x) => (x === 'ready' ? 'ready' : 'error')); }
  }, [role]);
  useEffect(() => { load(); }, [load]);

  const sections = [
    { id: 'subjects', label: 'Subjects', icon: BookOpen, hint: role === 'admin' ? 'Catalogue and EDP codes' : 'Propose a subject' },
    { id: 'departments', label: 'Departments', icon: Building2, hint: 'Where subjects belong' },
    ...(role === 'admin' ? [{ id: 'semesters', label: 'Semesters', icon: CalendarRange, hint: 'Term dates for repeating classes' } as const] : []),
    ...(role === 'admin' ? [{ id: 'detection', label: 'Detection', icon: Cpu, hint: 'What the AI runs with' } as const] : []),
    { id: 'appearance', label: 'Appearance', icon: Monitor, hint: 'Theme on this device' },
  ] as const;

  return (
    <div className="mx-auto max-w-[1100px]">
      <h1 className="text-[30px] font-extrabold tracking-tight">Settings</h1>
      <p className="mt-1 text-[15px] text-foreground-muted">{role === 'admin' ? 'Manage the subject catalogue, and see what the AI runs with.' : 'Propose new subjects for the admin to approve, and set your theme.'}</p>
      {state === 'error' && <p role="alert" className="mt-5 flex items-center gap-2 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm"><AlertTriangle className="h-4 w-4 text-violation" />{error}</p>}

      <div className="mt-6 grid gap-6 md:grid-cols-[230px_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="flex gap-1.5 overflow-x-auto md:flex-col">
          {sections.map(({ id, label, icon: Icon, hint }) => (
            <button key={id} onClick={() => setSection(id)} aria-current={section === id ? 'page' : undefined}
              className={`flex shrink-0 items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${section === id ? 'bg-accent/10' : 'hover:bg-surface-raised'}`}>
              <Icon className={`mt-0.5 h-4 w-4 ${section === id ? 'text-accent' : 'text-foreground-muted'}`} />
              <span><span className="block text-sm font-semibold">{label}</span><span className="hidden text-xs text-foreground-muted md:block">{hint}</span></span>
            </button>
          ))}
        </nav>

        <div className="min-w-0 space-y-6">
          {section === 'subjects' && (
            <>
              <SubjectForm role={role} departments={departments} onDone={load} />
              {role === 'teacher' && (
                <Card title="My proposals" sub="The admin approves or rejects each one.">
                  <ul className="divide-y divide-border">
                    {proposals.length === 0 && <li className="px-5 py-6 text-center text-sm text-foreground-muted">No proposals yet.</li>}
                    {proposals.map((r) => {
                      const p = (typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload) as { code: string; title: string; edp_code: string };
                      return (
                        <li key={r.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                          {r.status === 'pending' ? <Hourglass className="h-4 w-4 text-pending" /> : r.status === 'approved' ? <CheckCircle2 className="h-4 w-4 text-compliant" /> : <XCircle className="h-4 w-4 text-violation" />}
                          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.code} · {p.title}</span><span className="block text-xs text-foreground-muted">EDP {p.edp_code} · {timeAgo(dbUtc(r.created_at))}{r.review_note ? ` · admin: “${r.review_note}”` : ''}</span></span>
                          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${r.status === 'pending' ? 'bg-pending/15 text-pending' : r.status === 'approved' ? 'bg-compliant/15 text-compliant' : 'bg-violation/15 text-violation'}`}>{r.status === 'pending' ? 'waiting' : r.status}</span>
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              )}
              <Card title="Subject catalogue" sub={`${subjects.length} subjects across ${departments.length} departments`}>
                {state === 'loading' ? <div className="p-5"><Skeleton className="h-24 w-full" /></div> : (
                  <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm">
                    <thead className="whitespace-nowrap border-y border-border bg-canvas/50 text-xs uppercase tracking-wider text-foreground-muted"><tr><th className="px-5 py-2.5 font-medium">Code</th><th className="px-5 py-2.5 font-medium">Title</th><th className="px-5 py-2.5 font-medium">EDP code</th><th className="px-5 py-2.5 font-medium">Department</th></tr></thead>
                    <tbody className="divide-y divide-border">
                      {subjects.map((s) => <tr key={s.id}><td className="whitespace-nowrap px-5 py-3 font-semibold">{s.code}</td><td className="px-5 py-3">{s.title}</td><td className="px-5 py-3 tabular-nums">{s.edp_code}</td><td className="whitespace-nowrap px-5 py-3 text-foreground-muted">{s.department_name}</td></tr>)}
                      {subjects.length === 0 && <tr><td colSpan={4} className="px-5 py-8 text-center text-foreground-muted">No subjects yet.</td></tr>}
                    </tbody>
                  </table></div>
                )}
              </Card>
            </>
          )}
          {section === 'departments' && (
            <Card title="Departments" sub="Fixed list (R-22). Subjects and their schedules are grouped by these.">
              <ul className="divide-y divide-border">{departments.map((d) => (
                <li key={d.id} className="flex items-center justify-between px-5 py-3 text-sm"><span className="font-medium">{d.name}</span><span className="text-foreground-muted">{subjects.filter((s) => s.department_id === d.id).length} subjects</span></li>))}</ul>
            </Card>
          )}
          {section === 'semesters' && role === 'admin' && <Semesters />}
          {section === 'detection' && role === 'admin' && <Detection />}
          {section === 'appearance' && <Appearance />}
        </div>
      </div>
    </div>
  );
}

function Card({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="px-5 pb-3 pt-5"><h2 className="text-[17px] font-semibold">{title}</h2>{sub && <p className="mt-0.5 text-sm text-foreground-muted">{sub}</p>}</div>
      {children}
    </section>
  );
}

function SubjectForm({ role, departments, onDone }: { role: Role; departments: Department[]; onDone: () => void }) {
  const [f, setF] = useState({ department_id: '', code: '', title: '', edp_code: '', reason: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const field = 'h-10 w-full rounded-lg border border-border bg-canvas px-3 text-sm focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/20';
  const valid = f.department_id && f.code.trim() && f.title.trim() && /^[0-9A-Za-z-]{1,20}$/.test(f.edp_code.trim());
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    const payload = { department_id: Number(f.department_id), code: f.code.trim(), title: f.title.trim(), edp_code: f.edp_code.trim() };
    try {
      if (role === 'admin') { await api.post('/api/subjects', payload); toast.success(`${payload.code.toUpperCase()} added`); }
      else { await api.post('/api/requests', { type: 'add_subject', payload, reason: f.reason || undefined }); toast.success('Sent to the admin for approval'); }
      setF({ department_id: '', code: '', title: '', edp_code: '', reason: '' }); onDone();
    } catch (e2) { setErr(errMsg(e2)); } finally { setBusy(false); }
  }
  return (
    <Card title={role === 'admin' ? 'Add a subject' : 'Propose a subject'} sub={role === 'admin' ? 'Available immediately for new schedules.' : 'The admin reviews it before it can be scheduled (R-20).'}>
      <form onSubmit={submit} className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
        <label className="block"><span className="mb-1.5 block text-sm font-medium">Department</span>
          <select className={field} value={f.department_id} onChange={(e) => setF({ ...f, department_id: e.target.value })}><option value="">Choose…</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label className="block"><span className="mb-1.5 block text-sm font-medium">EDP code</span><input className={field} value={f.edp_code} onChange={(e) => setF({ ...f, edp_code: e.target.value })} placeholder="e.g. 69696969" inputMode="numeric" /></label>
        <label className="block"><span className="mb-1.5 block text-sm font-medium">Course code</span><input className={field} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="e.g. METVET" /></label>
        <label className="block"><span className="mb-1.5 block text-sm font-medium">Title</span><input className={field} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Machine Shop Practice 2" /></label>
        {role === 'teacher' && <label className="block sm:col-span-2"><span className="mb-1.5 block text-sm font-medium">Note to the admin <span className="font-normal text-foreground-muted">(optional)</span></span><input className={field} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. New section this term" /></label>}
        {err && <p role="alert" className="flex items-start gap-2 rounded-lg border border-violation/40 bg-violation/10 px-4 py-3 text-sm sm:col-span-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-violation" />{err}</p>}
        <div className="sm:col-span-2"><button type="submit" disabled={!valid || busy} className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-5 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50"><Plus className="h-4 w-4" />{busy ? 'Saving…' : role === 'admin' ? 'Add subject' : 'Send for approval'}</button></div>
      </form>
    </Card>
  );
}

const TONE = { ok: ['text-compliant', CheckCircle2], bad: ['text-violation', XCircle], warn: ['text-pending', AlertTriangle], muted: ['text-foreground-muted', AlertTriangle] } as const;
// A short unit sits next to the number ("50 px"); a descriptive one ("cosine distance") goes under the label.
const shortUnit = (u: string) => !!u && !u.startsWith('score') && !u.includes(' ');
const unitFor = (v: DetectionValue) => (v.value === 1 && v.unit.length > 2 && v.unit.endsWith('s') ? v.unit.slice(0, -1) : v.unit); // 1 frame, 3 frames
const fmtValue = (v: DetectionValue) => (v.value == null || v.value === '' ? '—' : `${v.value}${shortUnit(v.unit) ? ` ${unitFor(v)}` : ''}`);
const subLine = (v: DetectionValue) => [shortUnit(v.unit) ? '' : v.unit, v.note].filter(Boolean).join(' · ');

/** Spec §3.10: read-only on purpose. Who may change a safety threshold is a calibration decision, not a form field. */
function Detection() {
  const [r, setR] = useState<DetectionReport | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(true);
  const load = useCallback(async () => {
    setBusy(true);
    try { setR((await api.get<DetectionReport>('/api/system/detection')).data); setErr(''); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const w = r?.worker;
  const s = w ? workerSummary(w) : null;
  const values = w?.config?.values ?? [];
  const groups = [...new Set(values.map((v) => v.group))];
  const uncal = values.filter((v) => v.calibrated === false).length;
  const rec = r?.retention.recordings;
  const [toneClass, ToneIcon] = s ? TONE[s.tone] : TONE.muted;

  return (
    <>
      <Card title="AI worker" sub="The offline worker turns recorded class footage into replays. It runs on its own machine and reports in every 30 seconds.">
        <div className="px-5 pb-5">
          {err && <p role="alert" className="mb-3 flex items-center gap-2 rounded-lg border border-violation/40 bg-violation/10 px-4 py-3 text-sm"><AlertTriangle className="h-4 w-4 shrink-0 text-violation" />{err}</p>}
          {busy && !r ? <Skeleton className="h-16 w-full" /> : s && (
            <div className="flex flex-wrap items-start gap-3 rounded-xl bg-canvas p-4" data-worker-state={w!.state}>
              <ToneIcon className={`mt-0.5 h-5 w-5 shrink-0 ${toneClass}`} aria-hidden />
              <div className="min-w-0 flex-1"><p className={`font-semibold ${toneClass}`}>{s.title}</p><p className="mt-0.5 text-sm text-foreground-muted">{s.sub}</p></div>
              <button onClick={load} className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-surface-raised"><RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} aria-hidden />Check again</button>
            </div>
          )}
          {w?.state === 'running' && w.uptime_s != null && <p className="mt-2 text-xs text-foreground-muted">Up {duration(w.uptime_s)}{w.activity === 'processing' && w.current_job_id ? ` · processing segment #${w.current_job_id}` : ''}</p>}
        </div>
      </Card>

      <Card title="Detection values" sub={values.length ? `What the worker last started with. ${uncal} of ${values.length} are thresholds not yet calibrated on footage from the classroom camera.` : 'Shown once the worker has started at least once.'}>
        <p className="mx-5 mb-4 flex items-start gap-2 rounded-lg border border-border px-3 py-2 text-xs text-foreground-muted"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />Read-only. Thresholds change only after a calibration run on footage from the deployment camera, never from this page.</p>
        {busy && !r ? <div className="px-5 pb-5"><Skeleton className="h-40 w-full" /></div> : values.length === 0 ? (
          <p className="px-5 pb-6 text-sm text-foreground-muted">No values yet: the worker has not reported in{w?.state === 'untracked' ? ' (status not tracked on this server)' : ''}.</p>
        ) : (
          <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm">
            <thead className="whitespace-nowrap border-y border-border bg-canvas/50 text-xs uppercase tracking-wider text-foreground-muted"><tr><th className="px-5 py-2.5 font-medium">Setting</th><th className="px-5 py-2.5 font-medium">Value</th><th className="px-5 py-2.5 font-medium">Status</th></tr></thead>
            {groups.map((g) => (
              <tbody key={g} className="divide-y divide-border border-b border-border">
                <tr><th colSpan={3} scope="colgroup" className="bg-canvas/30 px-5 pb-1.5 pt-3 text-xs font-semibold uppercase tracking-wider text-foreground-muted">{g}</th></tr>
                {values.filter((v) => v.group === g).map((v) => (
                  <tr key={v.key} data-key={v.key}>
                    <td className="px-5 py-2.5"><span className="block font-medium">{v.label}</span>{subLine(v) && <span className="block text-xs text-foreground-muted">{subLine(v)}</span>}</td>
                    <td className="whitespace-nowrap px-5 py-2.5 font-semibold tabular-nums">{fmtValue(v)}</td>
                    <td className="whitespace-nowrap px-5 py-2.5">{v.calibrated === false ? <span className="inline-flex items-center gap-1 rounded-full bg-pending/15 px-2 py-0.5 text-xs font-semibold text-pending"><Hourglass className="h-3 w-3" aria-hidden />Not calibrated</span>
                      : v.calibrated ? <span className="inline-flex items-center gap-1 rounded-full bg-compliant/15 px-2 py-0.5 text-xs font-semibold text-compliant"><CheckCircle2 className="h-3 w-3" aria-hidden />Calibrated</span>
                      : <span className="text-xs text-foreground-muted">Setting</span>}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table></div>
        )}
      </Card>

      <Card title="Retention" sub="How long footage is kept (R-5).">
        <ul className="divide-y divide-border border-t border-border text-sm">
          <li className="flex flex-wrap items-start gap-3 px-5 py-3"><Archive className="mt-0.5 h-4 w-4 text-foreground-muted" aria-hidden /><span className="min-w-0 flex-1"><span className="block font-medium">Full class recordings</span><span className="block text-xs text-foreground-muted">{!rec ? '' : rec.recorder_reachable ? `The recorder deletes them after ${rec.enforced_delete_after ?? 'never (not set)'}` : 'Recorder unreachable from the API server, so the setting it enforces is unknown'}</span></span><span className="font-semibold">{rec ? `${rec.policy_days} days` : '—'}</span></li>
          <li className="flex flex-wrap items-start gap-3 px-5 py-3"><Archive className="mt-0.5 h-4 w-4 text-foreground-muted" aria-hidden /><span className="min-w-0 flex-1"><span className="block font-medium">Replay clips and box data</span><span className="block text-xs text-foreground-muted">{r?.retention.clips.note ?? ''}</span></span><span className="font-semibold">School term</span></li>
        </ul>
      </Card>
    </>
  );
}

function Appearance() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  useEffect(() => { setTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'); }, []);
  function pick(t: 'dark' | 'light') {
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem(THEME_KEY, t); } catch { /* session only */ }
    setTheme(t);
  }
  return (
    <Card title="Theme" sub="Saved on this device.">
      <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
        {([['dark', 'Dark', Moon, 'Default. Easier on the eyes in the workshop.'], ['light', 'Light', Sun, 'For bright rooms and printing.']] as const).map(([t, label, Icon, hint]) => (
          <button key={t} onClick={() => pick(t)} aria-pressed={theme === t}
            className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-colors ${theme === t ? 'border-accent bg-accent/10' : 'border-border hover:bg-surface-raised'}`}>
            <Icon className="mt-0.5 h-5 w-5" /><span><span className="block font-semibold">{label}</span><span className="block text-sm text-foreground-muted">{hint}</span></span>
          </button>
        ))}
      </div>
    </Card>
  );
}

/** R-2 (owner 2026-11-26): the semesters a repeating class can run until. Two per school year: 1st August-December,
 *  2nd January-May; the exact dates are the admin's. Classes already created are never changed by an edit here. */
interface Semester { id: number; name: string; start_date: string; end_date: string }
function Semesters() {
  const [rows, setRows] = useState<Semester[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [form, setForm] = useState<{ id: number | null; name: string; start_date: string; end_date: string }>({ id: null, name: '', start_date: '', end_date: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    try { setRows((await api.get<Semester[]>('/api/semesters')).data); setState('ready'); } catch (e) { setErr(errMsg(e)); setState('error'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const field = 'h-10 w-full rounded-lg border border-border bg-canvas px-3 text-sm focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/20';
  const valid = form.name.trim() && form.start_date && form.end_date && form.end_date > form.start_date;
  const blank = { id: null, name: '', start_date: '', end_date: '' };
  async function save() {
    setBusy(true); setErr('');
    try {
      const body = { name: form.name.trim(), start_date: form.start_date, end_date: form.end_date };
      if (form.id) await api.patch(`/api/semesters/${form.id}`, body); else await api.post('/api/semesters', body);
      toast.success(form.id ? 'Semester updated' : 'Semester added');
      setForm(blank); load();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  async function remove(s: Semester) {
    try { await api.delete(`/api/semesters/${s.id}`); toast.success(`${s.name} removed`); load(); } catch (e) { toast.error(errMsg(e)); }
  }
  // one press: this school year's two semesters with the usual months (a school year starts in August)
  async function addSchoolYear() {
    const now = new Date();
    const y = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
    setBusy(true); setErr('');
    try {
      await api.post('/api/semesters', { name: `1st Semester ${y}-${y + 1}`, start_date: `${y}-08-01`, end_date: `${y}-12-31` });
      await api.post('/api/semesters', { name: `2nd Semester ${y}-${y + 1}`, start_date: `${y + 1}-01-01`, end_date: `${y + 1}-05-31` });
      toast.success(`School year ${y}-${y + 1} added. Adjust the dates if your calendar differs.`);
      load();
    } catch (e) { setErr(errMsg(e)); load(); } finally { setBusy(false); }
  }
  const fmt = (d: string) => new Date(`${d}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  return (
    <>
      <Card title={form.id ? 'Edit semester' : 'Add a semester'} sub="A repeating class can run until the end of the semester its first date falls in.">
        <div className="grid gap-3 p-5 sm:grid-cols-3">
          <label className="block sm:col-span-3"><span className="mb-1.5 block text-sm font-medium">Name</span><input className={field} value={form.name} placeholder="e.g. 1st Semester 2026-2027" onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium">Starts</span><input type="date" className={field} value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} /></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium">Ends</span><input type="date" className={field} value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} /></label>
          <div className="flex items-end gap-2">
            {form.id && <button onClick={() => setForm(blank)} className="h-10 rounded-lg border border-border px-3 text-sm">Cancel</button>}
            <button disabled={!valid || busy} onClick={save} className="h-10 flex-1 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50">{busy ? 'Saving…' : form.id ? 'Save' : 'Add semester'}</button>
          </div>
          {form.start_date && form.end_date && form.end_date <= form.start_date && <p className="text-xs text-violation sm:col-span-3">The end must be after the start.</p>}
          {err && <p role="alert" className="flex items-start gap-2 rounded-lg border border-violation/40 bg-violation/10 px-4 py-3 text-sm sm:col-span-3"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-violation" />{err}</p>}
        </div>
      </Card>
      <Card title="Semesters" sub="1st semester August to December, 2nd semester January to May.">
        {state === 'loading' ? <div className="p-5"><Skeleton className="h-16 w-full" /></div> : (
          <ul className="divide-y divide-border">
            {rows.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                <CalendarRange className="h-4 w-4 text-foreground-muted" />
                <span className="min-w-0 flex-1"><span className="block font-medium">{s.name}</span><span className="block text-xs text-foreground-muted">{fmt(s.start_date)} to {fmt(s.end_date)}</span></span>
                <button onClick={() => setForm({ id: s.id, name: s.name, start_date: s.start_date, end_date: s.end_date })} aria-label={`Edit ${s.name}`} className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-surface-raised"><Pencil className="h-4 w-4" /></button>
                <button onClick={() => remove(s)} aria-label={`Remove ${s.name}`} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-violation hover:bg-violation/10"><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
            {rows.length === 0 && (
              <li className="px-5 py-8 text-center text-sm text-foreground-muted">
                No semesters yet.
                <div className="mt-3"><button disabled={busy} onClick={addSchoolYear} className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-foreground hover:bg-surface-raised"><Plus className="h-4 w-4" /> Add this school year (Aug-Dec, Jan-May)</button></div>
              </li>
            )}
          </ul>
        )}
      </Card>
    </>
  );
}
