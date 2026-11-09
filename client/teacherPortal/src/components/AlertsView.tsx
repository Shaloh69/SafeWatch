'use client';
/**
 * Alerts. Layout after notification-inbox templates (GitHub / Linear notifications: filter rail with
 * counts, day-grouped feed, inline actions) per TRACK-RULES §2c. Content from Figma "Admin Alerts"
 * (All / Identify / Warning / Alert, by date) and "Admin Dashboard-2" (notifications with approval
 * requests, R-20). TWIN COMPONENT: identical in both apps. Admin approves/rejects; a teacher sees
 * their own requests' status. Unsupervised alerts are retired (R-9). Admins also decide Request-access
 * sign-ups here (S6.4, R-19 amended): approve creates the instructor account.
 */
import { useMemo, useState } from 'react';
import CropImage from '@/components/CropImage';
import Link from 'next/link';
import { toast } from 'sonner';
import { AlertTriangle, CameraOff, Check, CheckCircle2, CircleHelp, Hourglass, Inbox, RefreshCw, ShieldX, UserPlus, X, XCircle } from 'lucide-react';
import useAlertsData, { type AccessRow, type RequestRow } from '@/lib/useAlertsData';
import { errMsg } from '@/lib/useDatabaseData';
import { clock, dbUtc, dbWall, localDate, timeAgo, violationLabel } from '@/lib/format';
import { Skeleton } from '@/components/Skeleton';

type Role = 'admin' | 'teacher';
type Kind = 'approval' | 'identify' | 'ppe' | 'camera';
interface Item { key: string; kind: Kind; at: Date; title: string; meta: string; img?: string | null; href?: string; req?: RequestRow; access?: AccessRow }
const clean = (n: string) => n.replace(/^\[FX\]\s*/, '');
const KIND: Record<Kind, { label: string; icon: typeof Inbox; tone: string }> = {
  approval: { label: 'Approvals', icon: Hourglass, tone: 'text-accent bg-accent/10' },
  identify: { label: 'Identify', icon: CircleHelp, tone: 'text-pending bg-pending/15' },
  ppe: { label: 'PPE alerts', icon: ShieldX, tone: 'text-violation bg-violation/15' },
  camera: { label: 'Cameras', icon: CameraOff, tone: 'text-foreground-muted bg-surface-raised' },
};
const REQ_LABEL: Record<RequestRow['type'], string> = {
  delete_attendance: 'wants a detection deleted', dismiss_unknown: 'wants an unknown face dismissed', add_subject: 'proposes a new subject',
};

function dayLabel(d: Date) {
  const t = localDate(new Date()), y = localDate(new Date(Date.now() - 86400000)), k = localDate(d);
  return k === t ? 'Today' : k === y ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

export default function AlertsView({ role }: { role: Role }) {
  const { unknowns, attendance, cameras, schedules, requests, access, state, error, reload, actions } = useAlertsData(role);
  const [filter, setFilter] = useState<Kind | 'all'>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const loading = state === 'loading';
  const classOf = useMemo(() => new Map(schedules.map((s) => [s.id, s])), [schedules]);

  const items = useMemo<Item[]>(() => {
    const list: Item[] = [];
    if (role === 'admin') requests.filter((r) => r.status === 'pending').forEach((r) => list.push({
      key: `r${r.id}`, kind: 'approval', at: dbUtc(r.created_at), req: r, img: r.target_face_crop_url,
      title: `${r.teacher_name} ${REQ_LABEL[r.type]}`,
      meta: r.type === 'add_subject' ? (() => { const p = (typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload) as { code: string; title: string; edp_code: string }; return `${p.code} · ${p.title} · EDP ${p.edp_code}`; })()
        : `${r.target_student_name ?? 'Unknown student'}${r.target_class_name ? ` · ${clean(r.target_class_name)}` : ''}${r.reason ? ` · “${r.reason}”` : ''}`,
    }));
    if (role === 'admin') access.forEach((r) => list.push({
      key: `ar${r.id}`, kind: 'approval', at: dbUtc(r.created_at), access: r,
      title: `${r.name} asks for an instructor account`, meta: `${r.email} · ${r.department_name ?? 'no department given'}`,
    }));
    unknowns.forEach((u) => list.push({ key: `u${u.id}`, kind: 'identify', at: dbWall(u.detected_at), img: u.face_crop_url, href: role === 'admin' ? '/attendance' : '/unknowns',
      title: `Unknown student${u.class_name ? ` in ${u.subject_code ?? clean(u.class_name)}` : ''}: please identify`,
      meta: `${u.camera_name}${u.possible_match_name ? ` · possibly ${u.possible_match_name}` : ''}` }));
    attendance.filter((a) => a.ppe_status === 'NON_COMPLIANT').forEach((a) => list.push({ key: `v${a.id}`, kind: 'ppe', at: dbWall(a.detected_at), img: a.face_crop_url, href: `/attendance?schedule=${a.schedule_id}`,
      title: `${a.student_name} is lacking PPE`, meta: `No ${(a.violations ?? []).map(violationLabel).join(', ') || 'full PPE'} · ${classOf.get(a.schedule_id)?.subject_code ?? clean(a.class_name)}` }));
    if (role === 'admin') cameras.filter((c) => c.status !== 'online').forEach((c) => list.push({ key: `c${c.id}`, kind: 'camera', at: new Date(), href: '/cameras',
      title: `${c.name} is ${c.status}`, meta: `${c.location} · check its power and network` }));
    return list.sort((a, b) => b.at.getTime() - a.at.getTime());
  }, [role, requests, access, unknowns, attendance, cameras, classOf]);

  const counts = { all: items.length } as Record<Kind | 'all', number>;
  (Object.keys(KIND) as Kind[]).forEach((k) => { counts[k] = items.filter((i) => i.kind === k).length; });
  const shown = items.filter((i) => filter === 'all' || i.kind === filter);
  const groups = shown.reduce<Record<string, Item[]>>((g, i) => { (g[i.kind === 'approval' ? 'Waiting for your decision' : dayLabel(i.at)] ??= []).push(i); return g; }, {});
  // Approvals are to-dos: pinned above the day groups (inbox-template behaviour).
  const PIN = 'Waiting for your decision';
  const entries = Object.entries(groups).sort(([a], [b]) => (a === PIN ? -1 : b === PIN ? 1 : 0));
  const myRequests = role === 'teacher' ? requests : [];
  const kinds = (Object.keys(KIND) as Kind[]).filter((k) => role === 'admin' || (k !== 'approval' && k !== 'camera'));

  async function decide(it: Item, how: 'approve' | 'reject') {
    const id = it.req?.id ?? it.access!.id;
    setBusy(it.key);
    try {
      if (it.access) await actions[how === 'approve' ? 'approveAccess' : 'rejectAccess'](id);
      else await actions[how](id);
      toast.success(how === 'reject' ? 'Request rejected' : it.access ? `Account created for ${it.access.name}` : 'Approved and applied');
      reload();
    }
    catch (e) { toast.error(errMsg(e)); }
    finally { setBusy(null); }
  }

  return (
    <div className="mx-auto max-w-[1180px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-extrabold tracking-tight">Alerts</h1>
          <p className="mt-1 text-[15px] text-foreground-muted">{role === 'admin' ? 'Approvals, faces to identify, PPE violations and camera problems in one place.' : 'Faces to identify and PPE violations from your classes, and the status of your requests.'}</p>
        </div>
        <button onClick={reload} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Refresh</button>
      </div>
      {state === 'error' && (
        <div role="alert" className="mt-5 flex items-center gap-3 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 text-violation" /> {error} Alerts can&apos;t load, so this is NOT an all-clear.
          <button onClick={reload} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Retry</button>
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* Filter rail */}
        <nav aria-label="Alert type" className="flex gap-1.5 overflow-x-auto lg:flex-col">
          {(['all', ...kinds] as const).map((k) => {
            const Icon = k === 'all' ? Inbox : KIND[k].icon;
            return (
              <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k}
                className={`flex h-10 shrink-0 items-center gap-3 rounded-lg px-3 text-sm transition-colors ${filter === k ? 'bg-accent/10 font-semibold text-foreground' : 'text-foreground-muted hover:bg-surface-raised hover:text-foreground'}`}>
                <Icon className="h-4 w-4" />{k === 'all' ? 'All' : KIND[k].label}
                <span className={`ml-auto min-w-[24px] rounded-full px-1.5 text-center text-xs tabular-nums leading-5 ${k === 'approval' && counts.approval ? 'bg-accent text-on-accent' : 'bg-surface-raised'}`}>{loading ? '…' : counts[k]}</span>
              </button>
            );
          })}
        </nav>

        {/* Feed */}
        <div className="min-w-0 space-y-6">
          {loading && <Skeleton className="h-48 w-full rounded-2xl" />}
          {!loading && state !== 'error' && shown.length === 0 && (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-surface px-6 py-16 text-center">
              <CheckCircle2 className="h-10 w-10 text-compliant" /><p className="font-semibold">Nothing needs you right now</p>
              <p className="text-sm text-foreground-muted">{filter === 'all' ? 'No pending approvals, unknown faces, PPE violations or camera problems.' : 'Nothing in this category.'}</p>
            </div>
          )}
          {entries.map(([day, list]) => (
            <section key={day}>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-foreground-muted">{day}</h2>
              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
                {list.map((it) => {
                  const K = KIND[it.kind];
                  const body = (
                    <>
                      <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-surface-raised">
                        {it.img ? <CropImage src={it.img} alt="" fill sizes="44px" className="object-cover" /> : it.access ? <UserPlus className="absolute inset-0 m-auto h-5 w-5 text-accent" /> : <K.icon className="absolute inset-0 m-auto h-5 w-5 text-foreground-muted" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2"><span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${K.tone}`}>{K.label.replace(/s$/, '')}</span><span className="text-xs text-foreground-muted">{it.kind === 'camera' ? 'now' : `${clock(it.at)} · ${timeAgo(it.at)}`}</span></span>
                        <span className="mt-1 block truncate text-[15px] font-medium">{it.title}</span>
                        <span className="block truncate text-sm text-foreground-muted">{it.meta}</span>
                      </span>
                    </>
                  );
                  return (
                    <li key={it.key} className="flex items-center gap-4 px-4 py-3">
                      {it.href ? <Link href={it.href} className="flex min-w-0 flex-1 items-center gap-4 rounded-lg hover:opacity-90">{body}</Link> : <div className="flex min-w-0 flex-1 items-center gap-4">{body}</div>}
                      {(it.req || it.access) && (
                        <span className="flex shrink-0 gap-2">
                          <button disabled={busy === it.key} onClick={() => decide(it, 'reject')} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium hover:bg-surface-raised disabled:opacity-50"><X className="h-4 w-4" />Reject</button>
                          <button disabled={busy === it.key} onClick={() => decide(it, 'approve')} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50"><Check className="h-4 w-4" />{it.access ? 'Approve account' : 'Approve'}</button>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          {role === 'teacher' && !loading && (
            <section>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-foreground-muted">My requests to the admin</h2>
              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
                {myRequests.length === 0 && <li className="px-4 py-6 text-center text-sm text-foreground-muted">You haven&apos;t sent any requests.</li>}
                {myRequests.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                    {r.status === 'pending' ? <Hourglass className="h-4 w-4 text-pending" /> : r.status === 'approved' ? <CheckCircle2 className="h-4 w-4 text-compliant" /> : <XCircle className="h-4 w-4 text-violation" />}
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{r.type === 'delete_attendance' ? `Delete ${r.target_student_name ?? 'a detection'}` : r.type === 'dismiss_unknown' ? 'Dismiss an unknown face' : 'Add a subject'}</span>
                      <span className="block truncate text-xs text-foreground-muted">{timeAgo(dbUtc(r.reviewed_at ?? r.created_at))}{r.review_note ? ` · admin: “${r.review_note}”` : ''}</span></span>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${r.status === 'pending' ? 'bg-pending/15 text-pending' : r.status === 'approved' ? 'bg-compliant/15 text-compliant' : 'bg-violation/15 text-violation'}`}>{r.status === 'pending' ? 'waiting' : r.status}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
