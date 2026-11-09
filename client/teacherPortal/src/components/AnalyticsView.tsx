'use client';
/**
 * Analytics (S6.4). Layout after Tremor's open-source analytics dashboards and Plausible's
 * overview (TRACK-RULES §2c): ONE filter row (range presets + class) → KPI stat tiles with a delta
 * vs the previous period and a sparkline → chart cards, each with a Chart/Table toggle → the
 * per-class table. Figma supplies the scheme only (tokens, Outfit, red brand).
 * Dataviz rules (skill, 2026-11-09): one axis per chart; walk-bys use the EMPHASIS form (lacking
 * PPE = violation red, every other walk-by = neutral ink; validator CVD ΔE 14.5 dark / 10.7 light,
 * where a green/red stack fails deutan at 2.3 in light); violations by item are small multiples in
 * one ink on a shared scale (no categorical palette); status colour only with an icon + a word;
 * every chart has a table twin; a refetch holds the previous frame at reduced opacity.
 * TWIN COMPONENT: identical in both apps; `role` only changes copy and the instructor column.
 */
import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  AlertTriangle, ArrowDownRight, ArrowUpRight, BarChart3, CalendarRange, Download, Footprints, Minus, RefreshCw, ShieldCheck, ShieldX, Table2, Users, X,
} from 'lucide-react';
import useAnalytics, { type Analytics, type ClassStat, type DayItems, type DayStat } from '@/lib/useAnalytics';
import { clock } from '@/lib/format';
import { Skeleton } from '@/components/Skeleton';
import { Column, INK, TipBox, tok } from '@/components/chartMarks';

type Role = 'admin' | 'teacher';
const RANGES = [7, 14, 30] as const;
const ITEMS: { k: keyof Omit<DayItems, 'date'>; label: string }[] = [
  { k: 'eye', label: 'Eye shield' }, { k: 'upper', label: 'Coverall (upper)' }, { k: 'lower', label: 'Coverall (lower)' }, { k: 'boots', label: 'Steel-toe shoes' },
];
const clean = (n: string) => n.replace(/^\[FX\]\s*/, '');
const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const parse = (s: string) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const dayLong = (s: string) => { const d = parse(s); return `${WD[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`; };
const dayShort = (s: string) => { const d = parse(s); return `${d.getDate()} ${MON[d.getMonth()]}`; };
const className = (c: ClassStat) => `${c.subject_code ? `${c.subject_code} · ` : ''}${c.subject_title ?? clean(c.class_name)}`;

// ---------- small pieces ----------
function Card({ children, className: cn = '' }: { children: React.ReactNode; className?: string }) {
  return <section className={`min-w-0 rounded-2xl border border-border bg-surface ${cn}`}>{children}</section>;
}
function ViewToggle({ value, onChange, label }: { value: 'chart' | 'table'; onChange: (v: 'chart' | 'table') => void; label: string }) {
  return (
    <div className="inline-flex shrink-0 rounded-lg border border-border bg-canvas p-0.5 text-xs" role="tablist" aria-label={`${label}: chart or table`}>
      {([['chart', BarChart3, 'Chart'], ['table', Table2, 'Table']] as const).map(([v, Icon, l]) => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors ${value === v ? 'bg-surface-raised font-medium text-foreground' : 'text-foreground-muted hover:text-foreground'}`}>
          <Icon className="h-3.5 w-3.5" aria-hidden />{l}
        </button>
      ))}
    </div>
  );
}
function CardHead({ title, sub, right }: { title: string; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
      <div className="min-w-0"><h2 className="text-[17px] font-semibold">{title}</h2>{sub && <p className="mt-0.5 text-sm text-foreground-muted">{sub}</p>}</div>
      {right}
    </div>
  );
}
function Unavailable({ children }: { children: React.ReactNode }) {
  return <p className="flex h-full min-h-[120px] items-center justify-center px-6 text-center text-sm text-foreground-muted">{children}</p>;
}

/** Delta vs the previous period. `good`: which direction is good (null = neutral, e.g. walk-bys). */
function Delta({ cur, prev, kind, good, days }: { cur: number | null; prev: number | null; kind: 'count' | 'rate'; good: 'up' | 'down' | null; days: number }) {
  const diff = cur === null || prev === null ? null : kind === 'rate' ? Math.round((cur - prev) * 100) : prev ? Math.round(((cur - prev) / prev) * 100) : null;
  if (diff === null) return <span className="text-xs text-foreground-muted" title={`Nothing to compare in the ${days} days before`}>no prior data</span>;
  const dir = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
  const tone = dir === 'flat' || good === null ? 'text-foreground-muted' : dir === good ? 'text-compliant' : 'text-violation';
  const Icon = dir === 'up' ? ArrowUpRight : dir === 'down' ? ArrowDownRight : Minus;
  const word = dir === 'flat' ? 'no change' : `${diff > 0 ? '+' : '−'}${Math.abs(diff)}${kind === 'rate' ? ' pts' : '%'}`;
  return (
    <span className="inline-flex items-center gap-1 text-xs">
      <span className={`inline-flex items-center gap-0.5 font-semibold ${tone}`}><Icon className="h-3.5 w-3.5" aria-hidden />{word}</span>
      <span className="text-foreground-muted">vs prior {days} days</span>
    </span>
  );
}

/** 2px de-emphasis line, last point marked. Values are also in the chart tables (never gated). */
function Sparkline({ values }: { values: (number | null)[] }) {
  const pts = values.map((v, i) => ({ i, v })).filter((p): p is { i: number; v: number } => p.v !== null);
  if (pts.length < 2 || pts.every((p) => p.v === 0)) return null; // a flat line over no data says nothing
  const max = Math.max(...pts.map((p) => p.v), 1), w = 96, h = 28, x = (i: number) => (i / (values.length - 1)) * (w - 6) + 3, y = (v: number) => h - 3 - (v / max) * (h - 6);
  const last = pts[pts.length - 1];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className="shrink-0">
      <polyline points={pts.map((p) => `${x(p.i)},${y(p.v)}`).join(' ')} fill="none" stroke={tok(INK, 0.9)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last.i)} cy={y(last.v)} r={4} fill={tok('--text-primary-rgb')} stroke={tok('--bg-surface-rgb')} strokeWidth={2} />
    </svg>
  );
}

// ---------- CSV export (spec §3.10): exactly what the page shows for the current filters ----------
/** One CSV cell: quoted when needed; a leading = + - @ is neutralised so a spreadsheet never runs it as a formula. */
function cell(v: string | number | null | undefined) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function analyticsCsv(d: Analytics, role: Role, selected: ClassStat | null) {
  const rows: (string | number | null)[][] = [];
  const t = d.totals;
  rows.push(['SafeWatch analytics', `${d.range.from} to ${d.range.to}`, selected ? className(selected) : `All ${role === 'teacher' ? 'my ' : ''}classes`]);
  rows.push([]);
  rows.push(['Summary', 'walk-bys', 'checked', 'full PPE', 'lacking PPE', 'not identified', 'sessions held', 'attendances', 'attendance rate']);
  rows.push(['this period', t.walkbys, t.checked, t.compliant, t.violations, t.unidentified, t.sessions_held, t.attendances, t.attendance_rate === null ? null : Number(t.attendance_rate.toFixed(4))]);
  const p = d.previous;
  rows.push([`previous (${d.range.prev_from} to ${d.range.prev_to})`, p.walkbys, p.checked, p.compliant, p.violations, p.unidentified, p.sessions_held, p.attendances, p.attendance_rate === null ? null : Number(p.attendance_rate.toFixed(4))]);
  rows.push([]);
  rows.push(['Day', 'walk-bys', 'full PPE', 'lacking PPE', 'not checked', 'not identified']);
  d.daily.forEach((r) => rows.push([r.date, r.walkbys, r.compliant, r.violation, r.unchecked, r.unidentified]));
  rows.push([]);
  rows.push(['Day', ...ITEMS.map((i) => `${i.label} missing`)]);
  d.violations_by_item.forEach((r) => rows.push([r.date, ...ITEMS.map((i) => r[i.k])]));
  rows.push([]);
  rows.push(['Class', 'subject', ...(role === 'admin' ? ['instructor'] : []), 'sessions held', 'students seen', 'attendances', 'attendance rate', 'walk-bys', 'lacking PPE']);
  (selected ? [selected] : d.classes).forEach((c) => rows.push([className(c), c.subject_title, ...(role === 'admin' ? [c.teacher_name] : []), c.sessions_held, c.students_seen, c.attendances, c.rate === null ? null : Number(c.rate.toFixed(4)), c.walkbys, c.violations]));
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
function downloadCsv(d: Analytics, role: Role, selected: ClassStat | null) {
  const blob = new Blob(['\ufeff' + analyticsCsv(d, role, selected)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `safewatch-analytics-${d.range.from}_${d.range.to}${selected ? `-${className(selected).replace(/[^\w-]+/g, '_')}` : ''}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- page ----------
export default function AnalyticsView({ role }: { role: Role }) {
  const [days, setDays] = useState<number>(14);
  const [classKey, setClassKey] = useState<string | null>(null);
  const [walkView, setWalkView] = useState<'chart' | 'table'>('chart');
  const [itemView, setItemView] = useState<'chart' | 'table'>('chart');
  // Filters live in the URL (?days=&class=), so a filtered view survives a refresh and can be shared (spec §3.10).
  // Read after mount (no hydration mismatch, no Suspense needed), written back with replaceState (no history spam).
  const [urlRead, setUrlRead] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const dq = Number(q.get('days'));
    if ((RANGES as readonly number[]).includes(dq)) setDays(dq);
    if (q.get('class')) setClassKey(q.get('class'));
    setUrlRead(true);
  }, []);
  useEffect(() => {
    if (!urlRead) return;
    const q = new URLSearchParams(window.location.search);
    if (days === 14) q.delete('days'); else q.set('days', String(days));
    if (classKey) q.set('class', classKey); else q.delete('class');
    const qs = q.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  }, [days, classKey, urlRead]);
  const { data, state, refreshing, error, updated, reload } = useAnalytics(days, classKey);
  const loading = state === 'loading' && !data;
  const failed = state === 'error';
  const d: Analytics | null = failed ? null : data;
  const none = !!d && d.classes.length === 0;
  const selected = d?.classes.find((c) => c.key === classKey) ?? null;

  const v = useMemo(() => {
    if (!d) return null;
    const walk = d.daily.map((r: DayStat) => ({ ...r, other: r.walkbys - r.violation, label: d.range.days <= 14 ? `${WD[parse(r.date).getDay()].slice(0, 2)} ${parse(r.date).getDate()}` : dayShort(r.date) }));
    const itemMax = Math.max(1, ...d.violations_by_item.flatMap((r) => ITEMS.map((i) => r[i.k])));
    const itemTotals = ITEMS.map((i) => {
      const total = d.violations_by_item.reduce((n, r) => n + r[i.k], 0);
      const peak = d.violations_by_item.reduce((best, r) => (r[i.k] > best[i.k] ? r : best), d.violations_by_item[0]);
      return { ...i, total, peak };
    });
    const compliance = d.daily.map((r) => (r.compliant + r.violation ? r.compliant / (r.compliant + r.violation) : null));
    const ranked = [...d.classes].sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
    return { walk, itemMax, itemTotals, compliance, ranked };
  }, [d]);

  const t = d?.totals, p = d?.previous;
  const comp = (x?: { checked: number; compliant: number }) => (x && x.checked ? x.compliant / x.checked : null);
  const stats = [
    { label: 'Walk-bys', Icon: Footprints, value: t ? t.walkbys.toLocaleString() : '—', foot: t ? `${t.unidentified} not identified` : '',
      delta: <Delta cur={t?.walkbys ?? null} prev={p?.walkbys ?? null} kind="count" good={null} days={d?.range.days ?? days} />, spark: d?.daily.map((r) => r.walkbys) },
    { label: 'PPE compliance', Icon: ShieldCheck, value: pct(comp(t)), foot: t ? `${t.compliant} of ${t.checked} checked walk-bys` : '',
      delta: <Delta cur={comp(t)} prev={comp(p)} kind="rate" good="up" days={d?.range.days ?? days} />, spark: v?.compliance },
    { label: 'Lacking PPE', Icon: ShieldX, value: t ? t.violations.toLocaleString() : '—', foot: t ? 'walk-bys with an item missing' : '',
      delta: <Delta cur={t?.violations ?? null} prev={p?.violations ?? null} kind="count" good="down" days={d?.range.days ?? days} />, spark: d?.daily.map((r) => r.violation) },
    { label: 'Attendance', Icon: Users, value: pct(t?.attendance_rate ?? null), foot: t ? `${t.attendances} attendances · ${t.sessions_held} sessions` : '',
      delta: <Delta cur={t?.attendance_rate ?? null} prev={p?.attendance_rate ?? null} kind="rate" good="up" days={d?.range.days ?? days} /> },
  ];
  const rangeText = d ? `${dayShort(d.range.from)} – ${dayShort(d.range.to)}` : '';
  const dim = refreshing && !!d ? 'opacity-60 transition-opacity' : 'transition-opacity';

  return (
    <div className="mx-auto max-w-[1320px] space-y-6">
      {/* Header */}
      <div>
        <p className="text-sm font-medium text-accent">{rangeText ? `Last ${d?.range.days} days · ${rangeText}` : 'Analytics'}</p>
        <h1 className="mt-1 text-[30px] font-extrabold leading-tight tracking-tight sm:text-[34px]">Analytics</h1>
        <p className="mt-1 text-[15px] text-foreground-muted">
          Attendance and PPE trends across {role === 'teacher' ? 'your classes' : 'every class'}, compared with the period before.
        </p>
      </div>

      {/* One filter row: scopes everything below */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-border bg-surface p-0.5 text-sm" role="tablist" aria-label="Date range">
          {RANGES.map((r) => (
            <button key={r} role="tab" aria-selected={days === r} onClick={() => setDays(r)}
              className={`rounded-md px-3 py-1.5 transition-colors ${days === r ? 'bg-surface-raised font-semibold text-foreground' : 'text-foreground-muted hover:text-foreground'}`}>
              {r} days
            </button>
          ))}
        </div>
        <label className="relative inline-flex min-w-0 max-w-full items-center">
          <span className="sr-only">Class</span>
          <select value={classKey ?? ''} onChange={(e) => setClassKey(e.target.value || null)} disabled={!d || none}
            className="h-[38px] min-w-0 max-w-[calc(100vw-2rem)] truncate rounded-lg border border-border bg-surface pl-3 pr-8 text-sm disabled:opacity-60 sm:max-w-[360px]">
            <option value="">All {role === 'teacher' ? 'my ' : ''}classes</option>
            {d?.classes.map((c) => <option key={c.key} value={c.key}>{className(c)}{role === 'admin' ? ` — ${c.teacher_name}` : ''}</option>)}
          </select>
        </label>
        {classKey && (
          <button onClick={() => setClassKey(null)} className="inline-flex h-[38px] items-center gap-1 rounded-lg px-2.5 text-sm text-foreground-muted hover:bg-surface-raised hover:text-foreground">
            <X className="h-4 w-4" aria-hidden /> Clear
          </button>
        )}
        <button onClick={() => d && downloadCsv(d, role, selected)} disabled={!d || none}
          className="inline-flex h-[38px] items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-sm font-medium hover:bg-surface-raised disabled:opacity-50">
          <Download className="h-4 w-4" aria-hidden /> Export CSV
        </button>
        <span className="ml-auto inline-flex items-center gap-2 text-xs text-foreground-muted">
          {updated && !failed && <>Updated {clock(updated)}</>}
          <button onClick={reload} aria-label="Refresh" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface hover:bg-surface-raised">
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden />
          </button>
        </span>
      </div>

      {failed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-violation/40 bg-violation/10 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 text-violation" aria-hidden /> {error} Analytics can&apos;t load, so no numbers are shown.
          <button onClick={reload} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 hover:bg-surface-raised"><RefreshCw className="h-4 w-4" /> Retry</button>
        </div>
      )}

      {/* KPI tiles */}
      <div className={`grid grid-cols-2 gap-3 xl:grid-cols-4 ${dim}`}>
        {stats.map(({ label, Icon, value, foot, delta, spark }) => (
          <div key={label} className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface p-4">
            <span className="flex items-center gap-2 text-sm text-foreground-muted"><Icon className="h-4 w-4" aria-hidden />{label}</span>
            <span className="mt-2 flex items-end justify-between gap-2">
              <span className="text-[30px] font-bold leading-none">{loading ? <Skeleton className="h-8 w-16" /> : failed ? <span className="text-foreground-muted">—</span> : value}</span>
              {!loading && !failed && spark && <span className="hidden sm:block"><Sparkline values={spark} /></span>}
            </span>
            <span className="mt-2 block min-h-[18px]">{loading || failed ? null : delta}</span>
            <span className="mt-0.5 block truncate text-xs text-foreground-muted">{failed ? 'unavailable' : loading ? '' : foot}</span>
          </div>
        ))}
      </div>

      {none ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <CalendarRange className="h-10 w-10 text-foreground-muted" aria-hidden />
          <h2 className="text-lg font-semibold">No classes in the last {d?.range.days} days</h2>
          <p className="max-w-md text-sm text-foreground-muted">
            Analytics fills in once {role === 'teacher' ? 'your classes are' : 'classes are'} scheduled and their recordings are processed into walk-bys. Try a longer range.
          </p>
        </Card>
      ) : (
        <>
          <div className={`grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] ${dim}`}>
            {/* Walk-bys per day: emphasis form */}
            <Card className="flex flex-col">
              <CardHead title="Walk-bys per day" sub={selected ? className(selected) : 'Every camera walk-by inside a class window'}
                right={<ViewToggle value={walkView} onChange={setWalkView} label="Walk-bys per day" />} />
              <div className={`flex flex-wrap gap-x-4 gap-y-1 px-5 pt-3 text-xs text-foreground-muted ${walkView === 'table' ? 'hidden' : ''}`}>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: tok('--status-violation-rgb') }} /><ShieldX className="h-3.5 w-3.5 text-violation" aria-hidden />Lacking PPE</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: tok(INK) }} />Full PPE or not checked</span>
              </div>
              {walkView === 'chart' ? (
                <div className="h-[280px] px-2 pb-3 pt-3 xl:h-auto xl:min-h-[280px] xl:flex-1">
                  {loading ? <Skeleton className="mx-3 h-full" /> : failed || !v ? <Unavailable>Chart unavailable until the server answers.</Unavailable>
                    : d!.totals.walkbys === 0 ? <Unavailable>No walk-bys processed in this range yet.</Unavailable> : (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={v.walk} margin={{ left: -18, right: 12, top: 8 }} barCategoryGap="28%">
                          <CartesianGrid vertical={false} stroke={tok('--border-rgb')} />
                          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: tok('--border-rgb') }} interval="preserveStartEnd" minTickGap={8} tick={{ fill: tok('--text-muted-rgb'), fontSize: 12 }} />
                          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: tok('--text-muted-rgb'), fontSize: 12 }} />
                          <Tooltip cursor={{ fill: tok('--bg-surface-raised-rgb', 0.6) }} wrapperStyle={{ outline: 'none' }}
                            content={({ active, payload }) => {
                              const r = active && payload?.[0]?.payload as (DayStat & { other: number }) | undefined;
                              if (!r) return null;
                              return <TipBox title={dayLong(r.date)} rows={[
                                ['walk-bys', r.walkbys], ['lacking PPE', r.violation, tok('--status-violation-rgb')],
                                ['full PPE', r.compliant, tok(INK)], ['not checked', r.unchecked, tok(INK)], ['not identified', r.unidentified],
                              ]} />;
                            }} />
                          <Bar stackId="w" dataKey="other" name="Full PPE or not checked" fill={tok(INK)} maxBarSize={24} isAnimationActive={false}
                            shape={(s: unknown) => <Column {...(s as object)} top={(s as { payload: { violation: number } }).payload.violation === 0} />} />
                          <Bar stackId="w" dataKey="violation" name="Lacking PPE" fill={tok('--status-violation-rgb')} maxBarSize={24} isAnimationActive={false}
                            shape={(s: object) => <Column {...s} top />} />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                </div>
              ) : (
                <div className="mt-3 max-h-[292px] overflow-auto pb-2">
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 border-y border-border bg-surface text-xs uppercase tracking-wider text-foreground-muted">
                      <tr><th className="px-5 py-2 font-medium">Day</th><th className="px-3 py-2 text-right font-medium">Walk-bys</th><th className="px-3 py-2 text-right font-medium">Lacking PPE</th><th className="px-3 py-2 text-right font-medium">Full PPE</th><th className="px-3 py-2 text-right font-medium">Not checked</th><th className="px-5 py-2 text-right font-medium">Not identified</th></tr>
                    </thead>
                    <tbody className="divide-y divide-border tabular-nums">
                      {(d?.daily ?? []).map((r) => (
                        <tr key={r.date}><td className="whitespace-nowrap px-5 py-2">{dayLong(r.date)}</td><td className="px-3 py-2 text-right">{r.walkbys}</td><td className="px-3 py-2 text-right">{r.violation}</td><td className="px-3 py-2 text-right">{r.compliant}</td><td className="px-3 py-2 text-right">{r.unchecked}</td><td className="px-5 py-2 text-right">{r.unidentified}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            {/* Attendance rate by class: ranked bars, one ink, value at the tip */}
            <Card className="flex flex-col">
              <CardHead title="Attendance by class" sub="Present per session ÷ students seen in that class" />
              <ul className="mt-3 flex-1 space-y-1 px-3 pb-2">
                {loading && [0, 1, 2].map((i) => <li key={i} className="px-2 py-2"><Skeleton className="h-10 w-full" /></li>)}
                {failed && <li><Unavailable>Unavailable until the server answers.</Unavailable></li>}
                {v?.ranked.map((c) => {
                  const on = classKey === c.key, faded = !!classKey && !on;
                  return (
                    <li key={c.key}>
                      <button onClick={() => setClassKey(on ? null : c.key)} aria-pressed={on}
                        aria-label={`${className(c)}: ${pct(c.rate)} attendance, ${c.sessions_held} sessions, ${c.students_seen} students seen. ${on ? 'Show all classes' : 'Show only this class'}`}
                        className={`w-full rounded-xl px-2 py-2 text-left transition-[opacity,background-color] hover:bg-surface-raised ${faded ? 'opacity-45' : ''} ${on ? 'bg-surface-raised' : ''}`}>
                        <span className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="min-w-0 truncate"><b className="font-semibold">{c.subject_code ?? clean(c.class_name)}</b>
                            <span className="text-foreground-muted"> {c.subject_code ? c.subject_title ?? '' : ''}{role === 'admin' ? ` · ${c.teacher_name}` : ''}</span></span>
                          <b className="shrink-0 tabular-nums">{pct(c.rate)}</b>
                        </span>
                        <span className="mt-1.5 block h-2.5 rounded-full bg-surface-raised">
                          <span className="block h-2.5 rounded-full bg-foreground/80 transition-[width] duration-500" style={{ width: `${Math.round((c.rate ?? 0) * 100)}%` }} />
                        </span>
                        <span className="mt-1 block text-xs text-foreground-muted">
                          {c.sessions_held ? `${(c.attendances / c.sessions_held).toFixed(1)} of ${c.students_seen} per session · ${c.sessions_held} session${c.sessions_held === 1 ? '' : 's'}` : 'no session held yet'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {!failed && !loading && <p className="border-t border-border px-5 py-3 text-xs text-foreground-muted">No class rosters yet: a class&apos;s base is every student seen in any of its sessions in this range. Click a class to filter the page.</p>}
            </Card>
          </div>

          {/* PPE violations by item: small multiples, one ink, shared scale */}
          <Card className={dim}>
            <CardHead title="Lacking PPE by item" sub={<span className="inline-flex items-center gap-1.5"><ShieldX className="h-4 w-4 text-violation" aria-hidden />Walk-bys with each item missing, per day · same scale in every panel</span>}
              right={<ViewToggle value={itemView} onChange={setItemView} label="Lacking PPE by item" />} />
            {itemView === 'chart' ? (
              <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">
                {loading && ITEMS.map((i) => <Skeleton key={i.k} className="h-[150px] w-full rounded-xl" />)}
                {failed && <div className="sm:col-span-2 xl:col-span-4"><Unavailable>Unavailable until the server answers.</Unavailable></div>}
                {v?.itemTotals.map((it) => (
                  <div key={it.k} className="rounded-xl border border-border bg-canvas/40 p-3">
                    <p className="flex items-baseline justify-between gap-2 text-sm"><span className="font-medium">{it.label}</span><b className="tabular-nums">{it.total}</b></p>
                    <p className="text-xs text-foreground-muted">{it.total ? `peak ${it.peak[it.k]} on ${dayLong(it.peak.date)}` : 'none in this range'}</p>
                    <div className="mt-2 h-[84px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={d!.violations_by_item} margin={{ left: 0, right: 0, top: 4, bottom: 0 }} barCategoryGap="22%">
                          <YAxis hide domain={[0, v.itemMax]} />
                          <XAxis dataKey="date" hide />
                          <Tooltip cursor={{ fill: tok('--bg-surface-raised-rgb', 0.6) }} wrapperStyle={{ outline: 'none', zIndex: 20 }}
                            content={({ active, payload }) => {
                              const r = active && payload?.[0]?.payload as DayItems | undefined;
                              return r ? <TipBox title={dayLong(r.date)} rows={[[`missing ${it.label.toLowerCase()}`, r[it.k], tok('--text-primary-rgb', 0.8)]]} /> : null;
                            }} />
                          <Bar dataKey={it.k} fill={tok('--text-primary-rgb', 0.8)} maxBarSize={14} isAnimationActive={false} shape={(s: object) => <Column {...s} top />} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="mt-1 flex justify-between border-t border-border pt-1 text-[11px] text-foreground-muted"><span>{dayShort(d!.range.from)}</span><span>{dayShort(d!.range.to)}</span></p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-3 max-h-[320px] overflow-auto pb-2">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 border-y border-border bg-surface text-xs uppercase tracking-wider text-foreground-muted">
                    <tr><th className="px-5 py-2 font-medium">Day</th>{ITEMS.map((i) => <th key={i.k} className="px-3 py-2 text-right font-medium">{i.label}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {(d?.violations_by_item ?? []).map((r) => (
                      <tr key={r.date}><td className="whitespace-nowrap px-5 py-2">{dayLong(r.date)}</td>{ITEMS.map((i) => <td key={i.k} className="px-3 py-2 text-right">{r[i.k]}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Per-class table (also the attendance chart's table view) */}
          <Card className={`overflow-hidden ${dim}`}>
            <CardHead title="Classes" sub={rangeText ? `${rangeText} · sessions that had started by now` : undefined} />
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="whitespace-nowrap border-y border-border bg-canvas/50 text-xs uppercase tracking-wider text-foreground-muted">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Class</th>
                    {role === 'admin' && <th className="px-4 py-2.5 font-medium">Instructor</th>}
                    <th className="px-4 py-2.5 text-right font-medium">Sessions</th>
                    <th className="px-4 py-2.5 text-right font-medium">Students seen</th>
                    <th className="px-4 py-2.5 text-right font-medium">Avg present</th>
                    <th className="px-4 py-2.5 text-right font-medium">Attendance</th>
                    <th className="px-4 py-2.5 text-right font-medium">Walk-bys</th>
                    <th className="px-5 py-2.5 text-right font-medium">Lacking PPE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border tabular-nums">
                  {loading && [0, 1, 2].map((i) => <tr key={i}><td colSpan={8} className="px-5 py-3"><Skeleton className="h-6 w-full" /></td></tr>)}
                  {failed && <tr><td colSpan={8} className="px-5 py-6 text-center text-foreground-muted">Unavailable until the server answers.</td></tr>}
                  {d?.classes.map((c) => (
                    <tr key={c.key} onClick={() => setClassKey(classKey === c.key ? null : c.key)}
                      className={`cursor-pointer hover:bg-surface-raised/50 ${classKey === c.key ? 'bg-surface-raised/70' : ''}`}>
                      <td className="px-5 py-3"><span className="font-semibold">{c.subject_code ?? '—'}</span><span className="block text-xs text-foreground-muted">{c.subject_title ?? clean(c.class_name)}</span></td>
                      {role === 'admin' && <td className="whitespace-nowrap px-4 py-3">{c.teacher_name}</td>}
                      <td className="px-4 py-3 text-right">{c.sessions_held}</td>
                      <td className="px-4 py-3 text-right">{c.students_seen}</td>
                      <td className="px-4 py-3 text-right">{c.sessions_held ? (c.attendances / c.sessions_held).toFixed(1) : '—'}</td>
                      <td className="px-4 py-3 text-right font-semibold">{pct(c.rate)}</td>
                      <td className="px-4 py-3 text-right">{c.walkbys}</td>
                      <td className="px-5 py-3 text-right">
                        {c.violations ? <span className="inline-flex items-center gap-1"><ShieldX className="h-3.5 w-3.5 text-violation" aria-hidden />{c.violations}<span className="text-foreground-muted"> · {Math.round((c.violations / Math.max(1, c.walkbys)) * 100)}%</span></span> : <span className="text-foreground-muted">0</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
