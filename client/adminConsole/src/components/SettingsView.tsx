'use client';
/**
 * Settings. Layout after shadcn's "settings" form example (section nav + stacked form cards) per
 * TRACK-RULES §2c. Content from Figma "Admin Settings": add-subject submission (subject, EDP code)
 * that goes to admin approval (R-20, R-22). TWIN COMPONENT: identical in both apps.
 * Admin: subject catalogue + direct add. Teacher: proposes a subject (an admin request).
 * Data and actions: live APIserver (/api/subjects, /api/requests).
 */
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, BookOpen, Building2, CheckCircle2, Hourglass, Monitor, Moon, Plus, Sun, XCircle } from 'lucide-react';
import api from '@/lib/api';
import { errMsg } from '@/lib/useDatabaseData';
import type { RequestRow } from '@/lib/useAlertsData';
import { dbUtc, timeAgo } from '@/lib/format';
import { THEME_KEY } from '@/components/ThemeToggle';
import { Skeleton } from '@/components/Skeleton';

type Role = 'admin' | 'teacher';
interface Subject { id: number; code: string; title: string; edp_code: string; department_id: number; department_name: string }
interface Department { id: number; name: string }

export default function SettingsView({ role }: { role: Role }) {
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [proposals, setProposals] = useState<RequestRow[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [section, setSection] = useState<'subjects' | 'departments' | 'appearance'>('subjects');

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
    { id: 'appearance', label: 'Appearance', icon: Monitor, hint: 'Theme on this device' },
  ] as const;

  return (
    <div className="mx-auto max-w-[1100px]">
      <h1 className="text-[30px] font-extrabold tracking-tight">Settings</h1>
      <p className="mt-1 text-[15px] text-foreground-muted">{role === 'admin' ? 'Manage the subject catalogue that schedules are built from.' : 'Propose new subjects for the admin to approve, and set your theme.'}</p>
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
