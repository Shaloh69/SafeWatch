// Pure display helpers shared by the dashboards. TWIN FILE: identical in both apps.

export interface Schedule {
  id: number; teacher_id: number; teacher_name: string; class_name: string;
  session_date: string; start_time: string; end_time: string; camera_ids: number[];
  subject_code?: string | null; subject_title?: string | null; edp_code?: string | null;
  department_id?: number | null; department_name?: string | null; subject_id?: number | null;
}
export interface Unknown {
  id: number; camera_id: number; camera_name: string; schedule_id: number | null; status: string;
  detected_at: string; face_crop_url: string | null; person_crop_url: string | null;
  possible_match_name: string | null; possible_match_distance: number | null; possible_match_student_id?: number | null;
  /** S6.3b: replay clip(s) of this walk-by, oldest first (empty until the worker processed the class) */
  event_ids?: number[];
  /** D-27: worst PPE verdict over this Unknown's walk-bys (null = not processed yet) */
  ppe_status?: 'COMPLIANT' | 'NON_COMPLIANT' | 'UNKNOWN' | null; violations?: string[] | null;
}
export interface Attendance {
  id: number; student_id: number; student_name: string; student_number: string | null;
  schedule_id: number; class_name: string; session_date: string; camera_name: string | null;
  source: 'camera' | 'manual'; ppe_status: 'COMPLIANT' | 'NON_COMPLIANT' | 'UNKNOWN';
  violations: string[] | null; face_crop_url: string | null; person_crop_url: string | null; detected_at: string;
  event_ids?: number[];
}
export interface Camera { id: number; name: string; location: string; status: 'online' | 'offline' | 'error' }

/**
 * DATETIME columns come back from APIserver as "...Z" because the mysql2 pool runs with
 * timezone '+00:00', while the rows hold LOCAL wall-clock time. This is defect D-2
 * (PROGRESS register 2). Until S3 fixes it at the source, read the digits as wall-clock
 * so screens show the time that was stored.
 */
export function dbWall(ts: string): Date {
  return new Date(ts.replace(/Z$/, '').replace(/\.\d+$/, ''));
}

/** For columns filled by MySQL itself (DEFAULT CURRENT_TIMESTAMP / NOW(): created_at, reviewed_at):
 *  the server clock is UTC, so these really are UTC and parse as-is. Detection times are not (see dbWall). */
export function dbUtc(ts: string): Date { return new Date(ts); }

const pad = (n: number) => String(n).padStart(2, '0');
export const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const sessionDay = (s: Pick<Schedule, 'session_date'>) => s.session_date.slice(0, 10);

/** "16:30:00" → minutes since midnight */
export const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

/** Figma style: "4:30-6:30PM"; a range crossing noon keeps both suffixes ("9:30AM-12:30PM"). */
export function timeRange(start: string, end: string) {
  const f = (t: string) => { const m = toMin(t); const h = Math.floor(m / 60); return { s: `${h % 12 || 12}:${pad(m % 60)}`, ap: h < 12 ? 'AM' : 'PM' }; };
  const a = f(start), b = f(end);
  return a.ap === b.ap ? `${a.s}-${b.s}${b.ap}` : `${a.s}${a.ap}-${b.s}${b.ap}`;
}

export function clock(d: Date) {
  return `${d.getHours() % 12 || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}

export const shiftOf = (start: string): 'Morning' | 'Afternoon' => (toMin(start) < 12 * 60 ? 'Morning' : 'Afternoon');

export type SchedStatus = 'active' | 'next' | 'later' | 'done';
/** Status of each of today's schedules: the first upcoming one is "next". */
export function scheduleStatuses(today: Schedule[], now: Date): Map<number, SchedStatus> {
  const m = now.getHours() * 60 + now.getMinutes();
  const out = new Map<number, SchedStatus>();
  const upcoming = today.filter((s) => toMin(s.start_time) > m).sort((a, b) => toMin(a.start_time) - toMin(b.start_time));
  for (const s of today) {
    if (toMin(s.start_time) <= m && m < toMin(s.end_time)) out.set(s.id, 'active');
    else if (toMin(s.end_time) <= m) out.set(s.id, 'done');
    else out.set(s.id, s.id === upcoming[0]?.id ? 'next' : 'later');
  }
  return out;
}

/** violation code → readable PPE item ("eyeshield_missing" → "eye shield"). Taxonomy: docs/track/CLASSES.md */
export function violationLabel(code: string) {
  const c = code.toLowerCase();
  if (c.includes('eyeshield') || c.includes('eye_shield') || c.includes('goggle')) return 'eye shield';
  if (c.includes('steeltoe') || c.includes('steel_toe') || c.includes('boot') || c.includes('shoe')) return 'steel-toe shoes';
  if (c.includes('coverall_upper') || c.includes('upper')) return 'coverall (upper)';
  if (c.includes('coverall_lower') || c.includes('lower')) return 'coverall (lower)';
  if (c.includes('coverall')) return 'coverall';
  return c.replace(/_(missing|improper)$/, '').replace(/_/g, ' ');
}

export function timeAgo(d: Date, now = new Date()) {
  const s = Math.max(0, Math.round((now.getTime() - d.getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Seconds → "45 s" / "12 min" / "2 h 5 min" (backlog estimates, S3.0). */
export function duration(sec: number) {
  if (sec < 60) return `${Math.max(0, Math.round(sec))} s`;
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
