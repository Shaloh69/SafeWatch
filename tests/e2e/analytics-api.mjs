// S6.4 Analytics API matrix: live APIserver + fixture DB (P1), every number checked against SQL
// written independently of the route. Run after a reseed (run-all does it).
// Usage: node tests/e2e/analytics-api.mjs
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '../../server/APIserver');
const req = createRequire(path.join(apiDir, 'package.json'));
req('dotenv').config({ path: path.join(apiDir, '.env') });
const mysql = req('mysql2/promise');
const API = process.env.API || 'http://localhost:3001';
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });

const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const login = async (role, email) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'password123' }) })).json()).token;
const get = async (url, token) => { const r = await fetch(`${API}${url}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }); return { s: r.status, b: await r.json().catch(() => null) }; };

const pad = (n) => String(n).padStart(2, '0');
const day = (back) => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const today = day(0), from14 = day(13), from7 = day(6);
const at = (() => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; })();

const admin = await login('admin', 'admin@safewatch.local');
const teacher = await login('teacher', 'teacher@safewatch.local');
const santos = await login('teacher', 'santos@fixture.safewatch.local');
const [[{ id: tId }]] = await db.query("SELECT id FROM teachers WHERE email = 'teacher@safewatch.local'");
const [[{ id: rId }]] = await db.query("SELECT id FROM teachers WHERE email = 'rivera@fixture.safewatch.local'");

// independent SQL
async function sqlTotals(from, to, teacherId = null, cls = null) {
  const w = ['sc.session_date BETWEEN ? AND ?']; const p = [from, to];
  if (teacherId) { w.push('sc.teacher_id = ?'); p.push(teacherId); }
  if (cls) { w.push('sc.teacher_id = ? AND sc.class_name = ?'); p.push(...cls); }
  const [[r]] = await db.query(`SELECT COUNT(*) walkbys, SUM(e.ppe_status='NON_COMPLIANT') violations, SUM(e.ppe_status='COMPLIANT') compliant,
      SUM(JSON_SEARCH(e.violations, 'one', 'eyeshield%') IS NOT NULL) eye, SUM(JSON_SEARCH(e.violations, 'one', 'steeltoe%') IS NOT NULL) boots,
      SUM(COALESCE(e.student_id, ud.student_id) IS NULL) unidentified
    FROM events e JOIN schedules sc ON sc.id = e.schedule_id LEFT JOIN unknown_detections ud ON ud.id = e.unknown_detection_id WHERE ${w.join(' AND ')}`, p);
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v ?? 0)]));
}

try {
  // auth + validation
  check('no token → 401', (await get(`/api/analytics?from=${from7}&to=${today}`)).s === 401);
  for (const [label, qs] of [
    ['missing dates', ''], ['bad from', `from=2026-13-01&to=${today}`], ['from after to', `from=${today}&to=${from7}`],
    ['range > 92 days', `from=${day(120)}&to=${today}`], ['bad at', `from=${from7}&to=${today}&at=25:00`], ['bad class key', `from=${from7}&to=${today}&class=abc`],
  ]) { const r = await get(`/api/analytics?${qs}`, admin); check(`400 on ${label}`, r.s === 400, `${r.s} ${r.b?.error ?? ''}`); }

  // admin, 14 days
  const a = await get(`/api/analytics?from=${from14}&to=${today}&at=${at}`, admin);
  const s = await sqlTotals(from14, today);
  check('admin 14 d: 200, 14 daily rows', a.s === 200 && a.b.daily.length === 14 && a.b.range.days === 14, `${a.s} ${a.b?.daily?.length}`);
  check('admin 14 d: walk-bys / violations / compliant equal SQL', a.b.totals.walkbys === s.walkbys && a.b.totals.violations === s.violations && a.b.totals.compliant === s.compliant,
    `api ${a.b.totals.walkbys}/${a.b.totals.violations}/${a.b.totals.compliant} sql ${s.walkbys}/${s.violations}/${s.compliant}`);
  check('admin 14 d: unidentified equals SQL', a.b.totals.unidentified === s.unidentified, `${a.b.totals.unidentified} vs ${s.unidentified}`);
  const sumDaily = a.b.daily.reduce((n, d) => n + d.walkbys, 0);
  const sumEye = a.b.violations_by_item.reduce((n, d) => n + d.eye, 0), sumBoots = a.b.violations_by_item.reduce((n, d) => n + d.boots, 0);
  check('admin 14 d: daily rows sum to the total', sumDaily === a.b.totals.walkbys, `${sumDaily}`);
  check('admin 14 d: eye-shield / boots violations by item equal SQL', sumEye === s.eye && sumBoots === s.boots, `api ${sumEye}/${sumBoots} sql ${s.eye}/${s.boots}`);
  check('admin 14 d: data spans several days (fixtures)', a.b.daily.filter((d) => d.walkbys > 0).length >= 8, `${a.b.daily.filter((d) => d.walkbys > 0).length} days with walk-bys`);
  check('admin sees the other instructor’s class', a.b.classes.some((c) => c.teacher_id === rId));

  // attendance rate for one class, from SQL
  const cls = a.b.classes.find((c) => c.teacher_id === tId && c.class_name.includes('Machine Shop'));
  const [[r]] = await db.query(`SELECT (SELECT COUNT(*) FROM (SELECT DISTINCT al.schedule_id, al.student_id FROM attendance_logs al JOIN schedules sc ON sc.id = al.schedule_id
        WHERE sc.teacher_id = ? AND sc.class_name = ? AND sc.session_date BETWEEN ? AND ?) x) att,
      (SELECT COUNT(DISTINCT al.student_id) FROM attendance_logs al JOIN schedules sc ON sc.id = al.schedule_id WHERE sc.teacher_id = ? AND sc.class_name = ? AND sc.session_date BETWEEN ? AND ?) seen,
      (SELECT COUNT(*) FROM schedules sc WHERE sc.teacher_id = ? AND sc.class_name = ? AND sc.session_date BETWEEN ? AND ?
        AND (sc.session_date < ? OR sc.start_time <= ? OR EXISTS (SELECT 1 FROM attendance_logs al WHERE al.schedule_id = sc.id))) held`,
    [tId, cls.class_name, from14, today, tId, cls.class_name, from14, today, tId, cls.class_name, from14, today, today, `${at}:00`]);
  const want = Number(r.att) / (Number(r.held) * Number(r.seen));
  check('attendance rate (Machine Shop) equals SQL present ÷ (held × seen)', Math.abs(cls.rate - want) < 1e-9 && cls.sessions_held === Number(r.held) && cls.students_seen === Number(r.seen),
    `api ${cls.rate?.toFixed(3)} (${cls.attendances}/${cls.sessions_held}×${cls.students_seen}) sql ${want.toFixed(3)}`);
  check('every rate is between 0 and 1', a.b.classes.every((c) => c.rate === null || (c.rate >= 0 && c.rate <= 1)));
  // at=00:00: today's session can't have started yet whatever the clock says (the seeder's "+90 min"
  // class wraps past midnight late at night), and the upcoming class has no attendance
  const early = await get(`/api/analytics?from=${from14}&to=${today}&at=00:00`, admin);
  const upcoming = early.b.classes.find((c) => c.class_name.includes('Industrial Safety'));
  check('a class that has not started today is not counted as held', upcoming && upcoming.sessions_held === Number((await db.query(
    `SELECT COUNT(*) n FROM schedules WHERE teacher_id = ? AND class_name = ? AND session_date BETWEEN ? AND ? AND session_date < ?`, [tId, upcoming.class_name, from14, today, today]))[0][0].n), `${upcoming?.sessions_held} held`);

  // previous period
  const w7 = await get(`/api/analytics?from=${from7}&to=${today}&at=${at}`, admin);
  const prev = await sqlTotals(day(13), day(7));
  check('7 d: previous period = the 7 days before, equals SQL', w7.b.range.prev_from === day(13) && w7.b.range.prev_to === day(7) && w7.b.previous.walkbys === prev.walkbys && w7.b.previous.violations === prev.violations,
    `prev ${w7.b.previous.walkbys}/${w7.b.previous.violations} sql ${prev.walkbys}/${prev.violations}`);

  // S-3: teacher scope
  const t = await get(`/api/analytics?from=${from14}&to=${today}&at=${at}`, teacher);
  const st = await sqlTotals(from14, today, tId);
  check('teacher: own classes only (no other instructor’s class)', t.s === 200 && t.b.classes.length > 0 && t.b.classes.every((c) => c.teacher_id === tId), t.b.classes.map((c) => c.teacher_id).join());
  check('teacher: totals equal SQL for own classes', t.b.totals.walkbys === st.walkbys && t.b.totals.violations === st.violations, `api ${t.b.totals.walkbys}/${t.b.totals.violations} sql ${st.walkbys}/${st.violations}`);
  const rivKey = a.b.classes.find((c) => c.teacher_id === rId).key;
  check('teacher asking for another instructor’s class → 403', (await get(`/api/analytics?from=${from14}&to=${today}&class=${encodeURIComponent(rivKey)}`, teacher)).s === 403);

  // class filter
  const f = await get(`/api/analytics?from=${from14}&to=${today}&at=${at}&class=${encodeURIComponent(cls.key)}`, teacher);
  const sf = await sqlTotals(from14, today, null, [tId, cls.class_name]);
  check('class filter: totals equal SQL for that class; class list still complete', f.s === 200 && f.b.totals.walkbys === sf.walkbys && f.b.totals.violations === sf.violations && f.b.classes.length === t.b.classes.length,
    `api ${f.b.totals.walkbys}/${f.b.totals.violations} sql ${sf.walkbys}/${sf.violations}`);

  // empty: an instructor with no classes
  const e = await get(`/api/analytics?from=${from14}&to=${today}`, santos);
  check('instructor with no classes: 200, zeros, no classes, rate null', e.s === 200 && e.b.totals.walkbys === 0 && e.b.classes.length === 0 && e.b.totals.attendance_rate === null && e.b.daily.length === 14);
} finally {
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
