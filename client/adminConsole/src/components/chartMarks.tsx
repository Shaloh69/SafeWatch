/**
 * Shared chart marks (dataviz rules, 2026-11-09). One copy per app, identical in both
 * (TWIN FILE: adminConsole and teacherPortal).
 * EMPHASIS form for walk-bys: lacking PPE = status violation red, every other walk-by = neutral
 * ink (`INK`). Validator: CVD ΔE 14.5 dark (#ff3030 vs #9aa0a8 on #1a1a1a) / 10.7 light (#e01e1e vs
 * #5f656d on #ffffff). A green/red status stack fails deutan at ΔE 2.3 in light (D-29): never stack
 * two status colours; emphasise the one that matters and keep the rest neutral.
 */
export const tok = (v: string, a = 1) => `rgb(var(${v}) / ${a})`;
/** De-emphasis ink for "everything that is not lacking PPE". */
export const INK = '--text-muted-rgb';

/** Column segment: 4px rounded data-end only when it is the top of its stack; square at the
 *  baseline; 2px surface stroke = the gap between stacked segments. */
export function Column(props: { x?: number; y?: number; width?: number; height?: number; fill?: string; top?: boolean }) {
  const { x = 0, y = 0, width = 0, height = 0, fill, top } = props;
  if (height <= 0) return null;
  const r = top ? Math.min(4, width / 2, height) : 0;
  const d = `M${x},${y + height} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + width - r},${y} Q${x + width},${y} ${x + width},${y + r} L${x + width},${y + height} Z`;
  return <path d={d} fill={fill} stroke={tok('--bg-surface-rgb')} strokeWidth={2} />;
}

/** Tooltip body: values in text ink, a short colour key beside the series that has one. */
export function TipBox({ title, rows }: { title: string; rows: [string, string | number, string?][] }) {
  return (
    <div className="min-w-[180px] rounded-lg border border-border bg-surface-raised px-3 py-2 text-xs shadow-lg">
      <p className="mb-1.5 font-medium text-foreground-muted">{title}</p>
      {rows.map(([label, value, key]) => (
        <p key={label} className="flex items-center gap-2 py-0.5">
          {key ? <span className="h-0.5 w-3 rounded-full" style={{ background: key }} /> : <span className="w-3" />}
          <b className="tabular-nums text-foreground">{value}</b><span className="text-foreground-muted">{label}</span>
        </p>
      ))}
    </div>
  );
}
