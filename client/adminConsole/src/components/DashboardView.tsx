'use client';
/**
 * Dashboard home. Layout after shadcn "dashboard-01" (section cards → interactive chart → data
 * table) plus a SOC-style "needs attention" feed and a day timeline (TRACK-RULES §2c: Figma's
 * layout is replaced; Figma's content is kept: alerts, notifications, today's schedule with
 * subject / EDP code / time / status, Morning/Afternoon).
 * TWIN COMPONENT: identical in both apps; `variant` picks admin or teacher content.
 * All data: live APIserver via useDashboardData (teachers only receive their own schedules).
 */
import { useEffect, useMemo, useState } from 'react';
import CropImage from '@/components/CropImage';
import Link from 'next/link';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  AlertTriangle, ArrowRight, CameraOff, CheckCircle2, Clock3, HelpCircle, PlayCircle, RefreshCw, ShieldCheck, ShieldX, Users, Video,
} from 'lucide-react';
import useDashboardData from '@/lib/useDashboardData';
import {
  type SchedStatus, type Schedule, WEEKDAYS, clock, dbWall, localDate, scheduleStatuses, sessionDay, shiftOf, timeAgo, timeRange, toMin, violationLabel,
} from '@/lib/format';
import { Skeleton } from '@/components/Skeleton';
import { Column, INK, TipBox, tok } from '@/components/chartMarks';

type Variant = 'admin' | 'teacher';
const clean = (n: string) => n.replace(/^\[FX\]\s*/, '');

const STATUS: Record<SchedStatus, { label: string; chip: string; bar: string }> = {
  active: { label: 'In session', chip: 'bg-compliant/15 text-compliant', bar: 'bg-compliant/80' },
  next: { label: 'Next', chip: 'bg-pending/15 text-pending', bar: 'bg-pending/80' },
  later: { label: 'Later', chip: 'bg-surface-raised text-foreground-muted', bar: 'bg-foreground-muted/40' },
  done: { label: 'Done', chip: 'bg-surface-raised text-foreground-muted', bar: 'bg-idle' },
};

interface Item { key: string; kind: 'unknown' | 'ppe' | 'camera'; title: string; meta: string; img?: string | null; href: string; action: string; at: number }

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <section className={`min-w-0 rounded-2xl border border-border bg-surface ${className}`}>{children}</section>;
}
function CardHead({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
      <div><h2 className="text-[17px] font-semibold">{title}</h2>{sub && <p className="mt-0.5 text-sm text-foreground-muted">{sub}</p>}</div>
      {right}
    </div>
  );
}

export default function DashboardView({ variant, userName }: { variant: Variant; userName: string }) {
  const { data, state, error, reload } = useDashboardData();
  const [shift, setShift] = useState<'All' | 'Morning' | 'Afternoon'>('All');
  // D-30: the clock exists only after mount. `next build` prerenders this page, so a render-time
  // `new Date()` put the BUILD time in the HTML → React #418 → the root re-rendered on the client and
  // dropped `data-theme` (light-theme users got the dashboard dark). Ticks so statuses don't freeze.
  const [clientNow, setClientNow] = useState<Date | null>(null);
  useEffect(() => { setClientNow(new Date()); const t = setInterval(() => setClientNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  const now = clientNow ?? new Date(0);
  const today = localDate(now);
  const minute = clientNow ? Math.floor(clientNow.getTime() / 60_000) : 0;
  const loading = state === 'loading' || !clientNow;
  const failed = state === 'error'; // never show zeros or "all clear" when the data did not load
  const reviewHref = variant === 'teacher' ? '/unknowns' : '/attendance';

  const d = useMemo(() => {
    const todays = data.schedules.filter((s) => sessionDay(s) === today).sort((a, b) => toMin(a.start_time) - toMin(b.start_time));
    const statuses = scheduleStatuses(todays, now);
    const byId = new Map(data.schedules.map((s) => [s.id, s]));
    const todayIds = new Set(todays.map((s) => s.id));
    const att = data.attendance.filter((a) => todayIds.has(a.schedule_id));
    const unkToday = data.unknowns.filter((u) => localDate(dbWall(u.detected_at)) === today);
    const present = new Set(att.map((a) => a.student_id)).size;
    const checked = att.filter((a) => a.ppe_status !== 'UNKNOWN');
    const compliant = checked.filter((a) => a.ppe_status === 'COMPLIANT').length;
    const violations = att.filter((a) => a.ppe_status === 'NON_COMPLIANT');
    const online = data.cameras.filter((c) => c.status === 'online').length;
    const running = todays.filter((s) => statuses.get(s.id) === 'active').length;

    // walk-bys per hour (camera rows only: a manual mark is not a walk-by)
    type HourRow = { compliant: number; violation: number; unknown: number; unidentified: number };
    const hours = new Map<number, HourRow>();
    const kind = (p?: string | null): 'compliant' | 'violation' | 'unknown' => (p === 'COMPLIANT' ? 'compliant' : p === 'NON_COMPLIANT' ? 'violation' : 'unknown');
    const bump = (h: number, k: 'compliant' | 'violation' | 'unknown', unidentified = false) => {
      const r = hours.get(h) ?? { compliant: 0, violation: 0, unknown: 0, unidentified: 0 }; r[k]++; if (unidentified) r.unidentified++; hours.set(h, r);
    };
    if (data.hourly) {
      // D-29 c: walk-bys from the events (one per walk-by; Unknown and faceless walkers included, D-7)
      for (const r of data.hourly) hours.set(r.hour, { compliant: r.compliant, violation: r.violation, unknown: r.unknown, unidentified: r.unidentified });
    } else {
      // fallback (older API): camera attendance rows + pending Unknowns
      att.filter((a) => a.source === 'camera').forEach((a) => bump(dbWall(a.detected_at).getHours(), kind(a.ppe_status)));
      // an Unknown's PPE is checked like anyone's (D-27): file the sighting under its walk-by verdict, not "not checked"
      unkToday.forEach((u) => bump(dbWall(u.detected_at).getHours(), kind(u.ppe_status), true));
    }
    const span = [...hours.keys(), ...todays.flatMap((s) => [Math.floor(toMin(s.start_time) / 60), Math.floor(toMin(s.end_time) / 60)]), now.getHours()];
    const h0 = Math.min(...span, 7), h1 = Math.max(...span, 17);
    const chart = Array.from({ length: h1 - h0 + 1 }, (_, i) => {
      const h = h0 + i; const r = hours.get(h) ?? { compliant: 0, violation: 0, unknown: 0, unidentified: 0 };
      const hh = (x: number) => `${x % 12 || 12}:00 ${x % 24 < 12 ? 'AM' : 'PM'}`;
      // emphasis form (D-29): only "lacking PPE" gets a status colour; full PPE + not checked share one neutral ink
      return { hour: `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`, range: `${hh(h)} – ${hh(h + 1)}`, ...r, other: r.compliant + r.unknown, total: r.compliant + r.unknown + r.violation };
    });

    const items: Item[] = [
      ...data.unknowns.map((u): Item => {
        const cls = u.schedule_id ? byId.get(u.schedule_id) : undefined;
        return { key: `u${u.id}`, kind: 'unknown', title: 'Unknown student', img: u.face_crop_url, href: reviewHref, action: 'Identify',
          meta: `${cls ? `${cls.subject_code ?? clean(cls.class_name)} · ` : ''}${u.camera_name} · ${timeAgo(dbWall(u.detected_at), now)}${u.possible_match_name ? ` · maybe ${u.possible_match_name}` : ''}`,
          at: dbWall(u.detected_at).getTime() };
      }),
      ...violations.map((a): Item => ({
        key: `v${a.id}`, kind: 'ppe', title: `${a.student_name}: no ${(a.violations ?? []).map(violationLabel).join(', ') || 'full PPE'}`,
        img: a.face_crop_url, href: '/attendance', action: 'Review', meta: `${clean(a.class_name)} · ${timeAgo(dbWall(a.detected_at), now)}`, at: dbWall(a.detected_at).getTime(),
      })),
      ...(variant === 'admin' ? data.cameras.filter((c) => c.status !== 'online').map((c): Item => ({
        key: `c${c.id}`, kind: 'camera', title: `${c.name} is ${c.status}`, meta: `${c.location} · check power and network`, href: '/cameras', action: 'Open', at: 0,
      })) : []),
    ].sort((a, b) => b.at - a.at);

    const perClass = new Map<number, { present: number; viol: number }>();
    att.forEach((a) => { const r = perClass.get(a.schedule_id) ?? { present: 0, viol: 0 }; r.present++; if (a.ppe_status === 'NON_COMPLIANT') r.viol++; perClass.set(a.schedule_id, r); });
    // D-29 a: lacking PPE is counted per WALK-BY from the events, so Unknown and faceless walkers count too (D-7), the
    // same population as the chart. Without the events summary (older API / call failed) fall back to identified rows.
    let walkViolations: number | null = null;
    if (data.summary) {
      walkViolations = 0;
      for (const s of data.summary) {
        if (!todayIds.has(s.schedule_id)) continue;
        walkViolations += s.violations;
        const r = perClass.get(s.schedule_id) ?? { present: 0, viol: 0 }; r.viol = s.violations; perClass.set(s.schedule_id, r);
      }
    }

    return { todays, statuses, present, compliant, checked: checked.length, violations: walkViolations ?? violations.length, identifiedViolations: violations.length,
      byWalkby: walkViolations !== null, online, running, chart, items, perClass, unknownsToday: unkToday.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, today, minute]);

  const rate = d.checked ? Math.round((d.compliant / d.checked) * 100) : null;
  const hello = !clientNow ? 'Hello' : now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening';
  const shown = d.todays.filter((s) => shift === 'All' || shiftOf(s.start_time) === shift);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const tl0 = Math.min(7 * 60, ...d.todays.map((s) => toMin(s.start_time))), tl1 = Math.max(18 * 60, ...d.todays.map((s) => toMin(s.end_time)));
  const pct = (m: number) => `${((m - tl0) / (tl1 - tl0)) * 100}%`;

  const stats = [
    { label: 'Present today', value: d.present, foot: d.unknownsToday ? `+ ${d.unknownsToday} not yet identified` : 'distinct students seen', icon: Users, href: '/attendance' },
    { label: 'PPE compliance', value: rate === null ? '—' : `${rate}%`, foot: `${d.compliant} of ${d.checked} checks complete`, icon: ShieldCheck, href: '/attendance', bar: rate },
    { label: 'Violations', value: d.violations, icon: AlertTriangle, href: '/attendance', tone: d.violations ? 'text-violation' : '',
      foot: !d.violations ? 'none today' : !d.byWalkby ? 'lacking PPE today'
        : d.violations > d.identifiedViolations ? `lacking PPE · ${d.violations - d.identifiedViolations} not identified` : 'walk-bys lacking PPE today' },
    { label: 'To identify', value: data.unknowns.length, foot: 'unknown faces pending', icon: HelpCircle, href: reviewHref, tone: data.unknowns.length ? 'text-pending' : '' },
    variant === 'admin'
      ? { label: 'Cameras online', value: `${d.online}/${data.cameras.length}`, foot: d.online < data.cameras.length ? `${data.cameras.length - d.online} offline` : 'all recording-ready', icon: Video, href: '/cameras' }
      : { label: 'Classes today', value: d.todays.length, foot: d.running ? `${d.running} in session now` : 'none in session', icon: Clock3, href: '/schedule' },
  ];

  return (
    <div className="mx-auto max-w-[1320px] space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-accent">{clientNow ? `${WEEKDAYS[now.getDay()]} · ${clock(now)}` : ' '}</p>
          <h1 className="mt-1 text-[30px] sm:text-[34px] font-extrabold leading-tight tracking-tight">{hello}, {userName.split(' ')[0]}</h1>
          <p className="mt-1 text-[15px] text-foreground-muted">
            {loading ? 'Loading today…' : failed ? 'Today’s classes could not be loaded' : `${d.todays.length} ${variant === 'teacher' ? 'of your classes' : 'classes'} today · ${d.running} in session now`}
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/replays" className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-raised"><PlayCircle className="h-4 w-4" /> Replays</Link>
          <Link href={reviewHref} className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover">
            <HelpCircle className="h-4 w-4" /> Identify unknowns{data.unknowns.length ? ` (${data.unknowns.length})` : ''}
          </Link>
        </div>
      </div>

      {state === 'error' && (
        <div role="alert" className="flex items-center gap-3 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 text-violation" aria-hidden /> {error} Today&apos;s data can&apos;t load.
          <button onClick={reload} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Retry</button>
        </div>
      )}
      {state === 'ready' && error && <p className="text-xs text-pending">Showing the last data; the latest refresh failed ({error})</p>}

      {/* Section cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5 [&>*:last-child:nth-child(odd)]:col-span-2 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        {stats.map(({ label, value, foot, icon: Icon, href, tone, bar }) => (
          <Link key={label} href={href} className="group rounded-2xl border border-border bg-surface p-4 transition-colors hover:border-foreground-muted/40">
            <span className="flex items-center justify-between text-sm text-foreground-muted">{label}
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-surface-raised"><Icon className="h-4 w-4" aria-hidden /></span>
            </span>
            <span className={`mt-2 block text-[30px] font-bold leading-none tabular-nums ${tone ?? ''}`}>{loading ? <Skeleton className="h-8 w-16" /> : failed ? <span className="text-foreground-muted">—</span> : value}</span>
            {!failed && bar !== undefined && bar !== null && (
              <span className="mt-3 block h-1.5 overflow-hidden rounded-full bg-violation/25"><span className="block h-full rounded-full bg-compliant" style={{ width: `${bar}%` }} /></span>
            )}
            <span className="mt-2 block truncate text-xs text-foreground-muted">{failed ? 'unavailable' : foot}</span>
          </Link>
        ))}
      </div>

      {/* Chart + needs attention */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card>
          {/* Emphasis form (D-29, same as Analytics): lacking PPE = violation red + icon, the rest one neutral ink */}
          <CardHead title="Walk-bys today" sub="Every camera sighting by hour; lacking PPE stacked on top"
            right={<div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-muted" data-testid="walkbys-legend">
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: tok('--status-violation-rgb') }} /><ShieldX className="h-3.5 w-3.5 text-violation" aria-hidden />Lacking PPE</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: tok(INK) }} />Full PPE or not checked</span>
            </div>} />
          <div className="h-[260px] px-2 pb-3 pt-4">
            {loading ? <Skeleton className="mx-3 h-full" /> : failed ? (
              <p className="flex h-full items-center justify-center text-sm text-foreground-muted">Chart unavailable until the server answers.</p>
            ) : (
              <>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={d.chart} margin={{ left: -18, right: 12, top: 6 }} barCategoryGap="22%">
                    <CartesianGrid vertical={false} stroke={tok('--border-rgb')} />
                    <XAxis dataKey="hour" tickLine={false} axisLine={{ stroke: tok('--border-rgb') }} tick={{ fill: tok('--text-muted-rgb'), fontSize: 12 }} />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: tok('--text-muted-rgb'), fontSize: 12 }} />
                    <Tooltip cursor={{ fill: tok('--bg-surface-raised-rgb', 0.6) }} wrapperStyle={{ outline: 'none' }}
                      content={({ active, payload }) => {
                        const r = active && payload?.[0]?.payload as (typeof d.chart)[number] | undefined;
                        if (!r) return null;
                        return <TipBox title={r.range} rows={[
                          ['walk-bys', r.total], ['lacking PPE', r.violation, tok('--status-violation-rgb')],
                          ['full PPE', r.compliant, tok(INK)], ['not checked', r.unknown, tok(INK)], ['not identified', r.unidentified],
                        ]} />;
                      }} />
                    <Bar stackId="w" dataKey="other" name="Full PPE or not checked" fill={tok(INK)} maxBarSize={28} isAnimationActive={false}
                      shape={(s: unknown) => <Column {...(s as object)} top={(s as { payload: { violation: number } }).payload.violation === 0} />} />
                    <Bar stackId="w" dataKey="violation" name="Lacking PPE" fill={tok('--status-violation-rgb')} maxBarSize={28} isAnimationActive={false}
                      shape={(s: object) => <Column {...s} top />} />
                  </BarChart>
                </ResponsiveContainer>
                {/* sr-only on a wrapper: overflow:hidden does not apply to a table box, so an sr-only TABLE kept its
                    min-content width and gave phones a 97px sideways scroll */}
                <div className="sr-only"><table>
                  <caption>Walk-bys today by hour</caption>
                  <thead><tr><th>Hour</th><th>Walk-bys</th><th>Lacking PPE</th><th>Full PPE</th><th>Not checked</th><th>Not identified</th></tr></thead>
                  <tbody>{d.chart.filter((r) => r.total).map((r) => <tr key={r.hour}><td>{r.range}</td><td>{r.total}</td><td>{r.violation}</td><td>{r.compliant}</td><td>{r.unknown}</td><td>{r.unidentified}</td></tr>)}</tbody>
                </table></div>
              </>
            )}
          </div>
        </Card>

        <Card className="flex flex-col">
          <CardHead title="Needs attention" sub={loading ? ' ' : failed ? 'Unavailable' : d.items.length ? `${d.items.length} open item${d.items.length > 1 ? 's' : ''}` : 'All clear'} />
          <ul className="mt-3 flex-1 divide-y divide-border overflow-y-auto px-2 pb-2 xl:max-h-[262px]">
            {loading && [0, 1, 2].map((i) => <li key={i} className="p-3"><Skeleton className="h-11 w-full" /></li>)}
            {failed && (
              <li className="flex flex-col items-center gap-2 px-6 py-10 text-center text-sm text-foreground-muted">
                <AlertTriangle className="h-8 w-8 text-violation" aria-hidden />Can&apos;t check right now: the server didn&apos;t answer.
              </li>
            )}
            {!loading && !failed && d.items.length === 0 && (
              <li className="flex flex-col items-center gap-2 px-6 py-10 text-center text-sm text-foreground-muted">
                <CheckCircle2 className="h-8 w-8 text-compliant" aria-hidden />No unknown faces, PPE violations or offline cameras.
              </li>
            )}
            {!loading && d.items.map((it) => (
              <li key={it.key}>
                <Link href={it.href} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-surface-raised">
                  <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-surface-raised">
                    {it.img ? <CropImage src={it.img} alt="" fill sizes="44px" className="object-cover" />
                      : <span className="flex h-full w-full items-center justify-center"><CameraOff className="h-5 w-5 text-foreground-muted" /></span>}
                    <span className={`absolute bottom-0 right-0 h-3 w-3 rounded-tl-md ${it.kind === 'unknown' ? 'bg-pending' : it.kind === 'ppe' ? 'bg-violation' : 'bg-idle'}`} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{it.title}</span>
                    <span className="block truncate text-xs text-foreground-muted">{it.meta}</span>
                  </span>
                  <span className={`shrink-0 rounded-md px-2 py-1 text-xs font-semibold ${it.kind === 'unknown' ? 'bg-pending/15 text-pending' : it.kind === 'ppe' ? 'bg-violation/15 text-violation' : 'bg-surface-raised text-foreground-muted'}`}>{it.action}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {/* Timeline + table */}
      <Card>
        <CardHead title={`Today's classes${clientNow ? ` · ${WEEKDAYS[now.getDay()]}` : ''}`} sub="Detection runs inside each class window"
          right={<div className="inline-flex rounded-lg border border-border bg-canvas p-0.5 text-sm" role="tablist" aria-label="Shift">
            {(['All', 'Morning', 'Afternoon'] as const).map((s) => (
              <button key={s} role="tab" aria-selected={shift === s} onClick={() => setShift(s)}
                className={`rounded-md px-3 py-1 transition-colors ${shift === s ? 'bg-surface-raised font-medium text-foreground' : 'text-foreground-muted hover:text-foreground'}`}>{s}</button>
            ))}
          </div>} />

        {/* Day timeline (hidden on phones: bars get too small to read; the table carries the same data) */}
        <div className="hidden px-5 pt-5 sm:block">
          <div className="relative h-5 text-[11px] text-foreground-muted">
            {Array.from({ length: Math.floor((tl1 - tl0) / 120) + 1 }, (_, i) => tl0 + i * 120).map((m) => (
              <span key={m} className="absolute -translate-x-1/2" style={{ left: pct(m) }}>{`${Math.floor(m / 60) % 12 || 12}${m < 720 ? 'a' : 'p'}`}</span>
            ))}
          </div>
          <div className="relative space-y-1.5 rounded-xl bg-canvas p-2">
            {clientNow && nowMin >= tl0 && nowMin <= tl1 && (
              <span className="absolute inset-y-0 z-10 w-0.5 bg-accent" style={{ left: pct(nowMin) }} aria-label="Now">
                <span className="absolute -top-1 -left-[3px] h-2 w-2 rounded-full bg-accent" />
              </span>
            )}
            {loading && <Skeleton className="h-8 w-full" />}
            {!loading && !failed && shown.length === 0 && <p className="py-3 text-center text-sm text-foreground-muted">No {shift === 'All' ? '' : `${shift.toLowerCase()} `}classes today.</p>}
            {!loading && shown.map((s: Schedule) => {
              const st = d.statuses.get(s.id) ?? 'later';
              return (
                <div key={s.id} className="relative h-8">
                  <span className={`absolute inset-y-0 flex items-center overflow-hidden rounded-md px-2 text-xs font-semibold ${STATUS[st].bar} ${st === 'done' || st === 'later' ? 'text-foreground' : 'text-canvas'}`}
                    style={{ left: pct(toMin(s.start_time)), width: `calc(${pct(toMin(s.end_time))} - ${pct(toMin(s.start_time))})` }}
                    title={`${clean(s.class_name)} · ${timeRange(s.start_time, s.end_time)}`}>
                    <span className="truncate">{s.subject_code ?? clean(s.class_name)}{variant === 'admin' ? ` · ${s.teacher_name}` : ''}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Table */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="whitespace-nowrap border-y border-border bg-canvas/50 text-xs uppercase tracking-wider text-foreground-muted">
              <tr>
                <th className="px-5 py-2.5 font-medium">Subject</th>
                <th className="px-5 py-2.5 font-medium">EDP code</th>
                {variant === 'admin' && <th className="px-5 py-2.5 font-medium">Instructor</th>}
                <th className="px-5 py-2.5 font-medium">Time</th>
                <th className="px-5 py-2.5 font-medium text-right">Present</th>
                <th className="px-5 py-2.5 font-medium text-right">Violations</th>
                <th className="px-5 py-2.5 font-medium">Status</th>
                <th className="px-5 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {!loading && shown.map((s) => {
                const st = d.statuses.get(s.id) ?? 'later';
                const pc = d.perClass.get(s.id);
                return (
                  <tr key={s.id} className="hover:bg-surface-raised/50">
                    <td className="px-5 py-3"><span className="font-semibold">{s.subject_code ?? '—'}</span><span className="block text-xs text-foreground-muted">{s.subject_title ?? clean(s.class_name)}{s.department_name ? ` · ${s.department_name}` : ''}</span></td>
                    <td className="px-5 py-3 tabular-nums">{s.edp_code ?? <span className="text-foreground-muted">—</span>}</td>
                    {variant === 'admin' && <td className="whitespace-nowrap px-5 py-3">{s.teacher_name}</td>}
                    <td className="whitespace-nowrap px-5 py-3 tabular-nums">{timeRange(s.start_time, s.end_time)}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{pc?.present ?? 0}</td>
                    <td className={`px-5 py-3 text-right tabular-nums ${pc?.viol ? 'font-semibold text-violation' : ''}`}>{pc?.viol ?? 0}</td>
                    <td className="px-5 py-3"><span className={`inline-flex whitespace-nowrap items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS[st].chip}`}>
                      {st === 'active' && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-compliant" />}{STATUS[st].label}</span></td>
                    <td className="px-5 py-3 text-right">
                      <Link href={`/attendance?schedule=${s.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-foreground-muted hover:text-foreground">Open <ArrowRight className="h-3.5 w-3.5" /></Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
