/**
 * Analytics (S6.4): aggregates for the Analytics page, both apps.
 *
 *   GET /api/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD[&at=HH:MM[:SS]][&class=<key>]
 *
 * Dates are the viewer's LOCAL calendar days, sent by the client: detection times are stored as local
 * wall-clock (D-2) and the pool runs at +00:00, so the server's CURDATE() would be the UTC day.
 * `at` = the viewer's local time on `to`; a class on `to` that hasn't started by then is not "held"
 * (it would otherwise count as a 0% session). `class` = "<teacher_id>|<class_name>", one class across
 * its dated sessions (schedules are one row per date until R-2 recurrence lands).
 *
 * S-3: a teacher only ever sees their own classes; asking for another teacher's class is 403.
 * Walk-bys = `events` inside a class window (R-9: nothing is processed outside one).
 * Attendance rate = students present per held session ÷ students seen in that class in the range.
 * There are no class rosters yet (R-1), so "seen" stands in for "enrolled"; the page says so.
 * The response also carries the same totals for the period of equal length just before `from`.
 */
const router = require('express').Router();
const { query: q } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

const MAX_DAYS = 92;
const ITEMS = ['eye', 'upper', 'lower', 'boots'];
const DAY_MS = 86400000;

// Violation code → item (CLASSES.md taxonomy: eye shield, coverall upper/lower, steel-toe shoes).
function itemOf(code) {
  const c = String(code).toLowerCase();
  if (/eye|goggle/.test(c)) return 'eye';
  if (/steel|boot|shoe/.test(c)) return 'boots';
  if (/upper/.test(c)) return 'upper';
  if (/lower/.test(c)) return 'lower';
  return null;
}
const parseDay = (s) => new Date(`${s}T00:00:00Z`);
const fmtDay = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => fmtDay(new Date(parseDay(s).getTime() + n * DAY_MS));
const json = (v) => (v == null ? null : typeof v === 'string' ? JSON.parse(v) : v);

async function period(user, from, to, at, classKey) {
  const scope = [];
  const params = [from, to];
  if (user.role === 'teacher') { scope.push('sc.teacher_id = ?'); params.push(user.id); }
  const where = scope.length ? ` AND ${scope.join(' AND ')}` : '';

  // Sessions in range (+ who was there). DATE_FORMAT keeps the stored local date as a plain string.
  const sessions = await query(
    `SELECT sc.id, sc.teacher_id, sc.class_name, DATE_FORMAT(sc.session_date, '%Y-%m-%d') AS day,
            TIME_FORMAT(sc.start_time, '%H:%i:%s') AS start_time,
            su.code AS subject_code, su.title AS subject_title, t.name AS teacher_name
     FROM schedules sc JOIN teachers t ON t.id = sc.teacher_id LEFT JOIN subjects su ON su.id = sc.subject_id
     WHERE sc.session_date BETWEEN ? AND ?${where}`, params);
  const present = await query(
    `SELECT al.schedule_id, al.student_id FROM attendance_logs al JOIN schedules sc ON sc.id = al.schedule_id
     WHERE sc.session_date BETWEEN ? AND ?${where} GROUP BY al.schedule_id, al.student_id`, params);
  const events = await query(
    `SELECT e.schedule_id, DATE_FORMAT(e.started_at, '%Y-%m-%d') AS day, e.ppe_status, e.violations,
            COALESCE(e.student_id, ud.student_id) AS student_id
     FROM events e JOIN schedules sc ON sc.id = e.schedule_id LEFT JOIN unknown_detections ud ON ud.id = e.unknown_detection_id
     WHERE sc.session_date BETWEEN ? AND ?${where}`, params);

  const keyOf = (s) => `${s.teacher_id}|${s.class_name}`;
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  const attended = new Set(present.map((p) => p.schedule_id));
  // held = started by `at` on the last day, or already has attendance (R-10 lead-window walk-ins)
  const held = (s) => s.day < to || s.start_time <= at || attended.has(s.id);

  // per class (always all classes in scope: the filter list and the table need them)
  const classes = new Map();
  for (const s of sessions) {
    const k = keyOf(s);
    if (!classes.has(k)) classes.set(k, { key: k, class_name: s.class_name, subject_code: s.subject_code, subject_title: s.subject_title,
      teacher_id: s.teacher_id, teacher_name: s.teacher_name, sessions_held: 0, students: new Set(), attendances: 0, walkbys: 0, violations: 0 });
    if (held(s)) classes.get(k).sessions_held++;
  }
  for (const p of present) {
    const s = sessionById.get(p.schedule_id); const c = classes.get(keyOf(s));
    c.students.add(p.student_id); c.attendances++;
  }
  const inClass = (scheduleId) => !classKey || keyOf(sessionById.get(scheduleId)) === classKey;

  // per day (every day in range, zeros included, so the axis is honest)
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const daily = new Map(days.map((d) => [d, { date: d, walkbys: 0, compliant: 0, violation: 0, unchecked: 0, unidentified: 0 }]));
  const byItem = new Map(days.map((d) => [d, { date: d, eye: 0, upper: 0, lower: 0, boots: 0 }]));
  const totals = { walkbys: 0, checked: 0, compliant: 0, violations: 0, unidentified: 0 };
  for (const e of events) {
    const c = classes.get(keyOf(sessionById.get(e.schedule_id)));
    c.walkbys++; if (e.ppe_status === 'NON_COMPLIANT') c.violations++;
    if (!inClass(e.schedule_id) || !daily.has(e.day)) continue;
    const row = daily.get(e.day);
    row.walkbys++; totals.walkbys++;
    if (e.student_id == null) { row.unidentified++; totals.unidentified++; }
    if (e.ppe_status === 'COMPLIANT') { row.compliant++; totals.checked++; totals.compliant++; }
    else if (e.ppe_status === 'NON_COMPLIANT') {
      row.violation++; totals.checked++; totals.violations++;
      const items = new Set((json(e.violations) || []).map(itemOf).filter(Boolean));
      for (const it of items) byItem.get(e.day)[it]++;
    } else row.unchecked++;
  }

  const list = [...classes.values()].map(({ students, ...c }) => {
    const seen = students.size;
    const possible = c.sessions_held * seen;
    return { ...c, students_seen: seen, rate: possible ? c.attendances / possible : null };
  });
  const scoped = list.filter((c) => !classKey || c.key === classKey);
  const att = scoped.reduce((a, c) => a + c.attendances, 0);
  const possible = scoped.reduce((a, c) => a + c.sessions_held * c.students_seen, 0);
  return {
    classes: list.sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || a.class_name.localeCompare(b.class_name)),
    daily: [...daily.values()],
    violations_by_item: [...byItem.values()],
    totals: { ...totals, sessions_held: scoped.reduce((a, c) => a + c.sessions_held, 0), attendances: att, attendance_rate: possible ? att / possible : null },
  };
}

router.get(
  '/',
  requireAuth(['admin', 'teacher']),
  q('from').isISO8601({ strict: true }).matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('from must be YYYY-MM-DD'),
  q('to').isISO8601({ strict: true }).matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('to must be YYYY-MM-DD'),
  q('at').optional({ values: 'falsy' }).matches(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/).withMessage('at must be HH:MM'),
  q('class').optional({ values: 'falsy' }).isLength({ max: 200 }).matches(/^\d+\|.+$/).withMessage('class must be "<teacher_id>|<class name>"'),
  validate,
  async (req, res, next) => {
    try {
      const { from, to } = req.query;
      const at = req.query.at ? (req.query.at.length === 5 ? `${req.query.at}:00` : req.query.at) : '23:59:59';
      const classKey = req.query.class || null;
      const span = Math.round((parseDay(to) - parseDay(from)) / DAY_MS) + 1;
      if (span < 1) return res.status(400).json({ error: 'from must be on or before to' });
      if (span > MAX_DAYS) return res.status(400).json({ error: `range is limited to ${MAX_DAYS} days` });
      if (classKey && req.user.role === 'teacher' && Number(classKey.split('|')[0]) !== req.user.id)
        return res.status(403).json({ error: 'Not your class' });

      const prevTo = addDays(from, -1);
      const prevFrom = addDays(from, -span);
      const [cur, prev] = await Promise.all([
        period(req.user, from, to, at, classKey),
        period(req.user, prevFrom, prevTo, '23:59:59', classKey),
      ]);
      res.json({
        range: { from, to, days: span, prev_from: prevFrom, prev_to: prevTo },
        items: ITEMS,
        classes: cur.classes,
        daily: cur.daily,
        violations_by_item: cur.violations_by_item,
        totals: cur.totals,
        previous: prev.totals,
      });
    } catch (e) { next(e); }
  }
);

module.exports = router;
module.exports.itemOf = itemOf;   // S4.2: scripts/check_taxonomy.mjs checks it against ppe_taxonomy.json
