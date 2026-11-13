// R-1 / D-6 (S3.5): the class roster, by request on the live APIserver + SQL on the fixture DB (P1: [FX] names only).
// A roster is a per-session snapshot (`schedule_students`): the admin writes it (optionally to the class's LATER sessions
// too), the owning teacher reads it, a new session of the same class (teacher + class name + subject) copies the latest
// earlier session's list. The attendance summary is computed against it: present / absent / seen-but-not-on-the-list;
// a session with no list has no absentees (never "the whole school", D-6). Own classes in 2030 (no overlap with the
// seeded days). Cleans up after itself. Usage: node tests/e2e/roster-api.mjs
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '../../server/APIserver');
const req = createRequire(path.join(apiDir, 'package.json'));
req('dotenv').config({ path: path.join(apiDir, '.env') });
const mysql = req('mysql2/promise');
const API = process.env.API || 'http://localhost:3001';
if (process.env.DB_NAME !== 'safewatch_dev') { console.error('refusing: DB_NAME must be safewatch_dev'); process.exit(2); }
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, dateStrings: true });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const login = async (role, email) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'password123' }) })).json()).token;
const call = async (method, url, token, body) => {
  const r = await fetch(`${API}${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await r.text(); let b = null; try { b = JSON.parse(text); } catch { b = text; }
  return { s: r.status, b };
};

const admin = await login('admin', 'admin@safewatch.local');
const tA = await login('teacher', 'teacher@safewatch.local');
const tB = await login('teacher', 'rivera@fixture.safewatch.local');
const [[teacherA]] = await db.query("SELECT id FROM teachers WHERE email = 'teacher@safewatch.local'");
const [[teacherB]] = await db.query("SELECT id FROM teachers WHERE email = 'rivera@fixture.safewatch.local'");
const [[cam]] = await db.query('SELECT id FROM cameras ORDER BY id LIMIT 1');
const CLASS = '[FX] R1 Lathe Work';
const made = { students: [] };
const student = async (name, enrolled = 1) => {
  const [r] = await db.query('INSERT INTO students (name, student_number, is_enrolled) VALUES (?, ?, ?)', [name, `FX-R1-${made.students.length}`, enrolled]);
  made.students.push(r.insertId); return r.insertId;
};
const newSched = (teacherId, date, start, end, className = CLASS) => call('POST', '/api/schedules', admin,
  { teacher_id: teacherId, class_name: className, session_date: date, start_time: start, end_time: end, camera_ids: [cam.id] });
const roster = async (sid) => (await db.query('SELECT student_id FROM schedule_students WHERE schedule_id = ? ORDER BY student_id', [sid]))[0].map((r) => r.student_id);
const attend = (sid, scheduleId) => db.query(
  "INSERT INTO attendance_logs (student_id, schedule_id, camera_id, source, ppe_status, detected_at) VALUES (?, ?, ?, 'camera', 'COMPLIANT', '2030-01-07 08:05:00')",
  [sid, scheduleId, cam.id]);
const same = (a, b) => JSON.stringify([...a].sort((x, y) => x - y)) === JSON.stringify([...b].sort((x, y) => x - y));
const byStatus = (sum, st) => (sum?.students ?? []).filter((r) => r.status === st).map((r) => r.id);

try {
  await db.query("DELETE FROM schedules WHERE class_name LIKE '[FX] R1 %'");   // a previous aborted run
  const a = await student('[FX] R1 Ana'), b = await student('[FX] R1 Ben'), c = await student('[FX] R1 Cara'), d = await student('[FX] R1 Dan');
  const e = await student('[FX] R1 Eve');                    // seen in class but not on the list
  const p = await student('[FX] R1 Pia', 0);                 // pre-registered by the admin: named, no face yet
  const [ph] = await db.query("INSERT INTO students (name, student_number, is_enrolled) VALUES ('Unknown', 'FX-R1-U', 0)");
  made.students.push(ph.insertId);

  const c1 = await newSched(teacherA.id, '2030-01-07', '08:00', '09:00');
  const c2 = await newSched(teacherA.id, '2030-01-14', '08:00', '09:00');
  const cB = await newSched(teacherB.id, '2030-01-07', '10:00', '11:00', '[FX] R1 Rivera Class');
  check('setup: three fixture sessions created (201)', c1.s === 201 && c2.s === 201 && cB.s === 201, `${c1.s} ${c2.s} ${cB.s} ${JSON.stringify(c1.b)}`);
  const S1 = c1.b?.id, S2 = c2.b?.id, SB = cB.b?.id;

  // access
  check('anonymous GET /api/schedules/:id/students → 401', (await call('GET', `/api/schedules/${S1}/students`)).s === 401);
  const tput = await call('PUT', `/api/schedules/${S1}/students`, tA, { student_ids: [a] });
  check('teacher PUT a class list (even their own class) → 403, nothing written', tput.s === 403 && (await roster(S1)).length === 0, `${tput.s}`);
  const ph400 = await call('PUT', `/api/schedules/${S1}/students`, admin, { student_ids: [a, ph.insertId] });
  check("admin PUT with an 'Unknown' placeholder → 400, nothing written", ph400.s === 400 && (await roster(S1)).length === 0, `${ph400.s} ${JSON.stringify(ph400.b)}`);
  const miss = await call('PUT', `/api/schedules/${S1}/students`, admin, { student_ids: [a, 99999999] });
  check('admin PUT with a missing student id → 400, nothing written', miss.s === 400 && (await roster(S1)).length === 0, `${miss.s}`);
  const bad = await call('PUT', `/api/schedules/${S1}/students`, admin, { student_ids: 'all' });
  check('admin PUT with a malformed body → 400', bad.s === 400, `${bad.s}`);
  const nos = await call('PUT', '/api/schedules/99999999/students', admin, { student_ids: [a] });
  check('admin PUT on a missing class → 404', nos.s === 404, `${nos.s}`);

  // save, with the class's later sessions
  const put = await call('PUT', `/api/schedules/${S1}/students`, admin, { student_ids: [a, b, c, d, p, a], apply_to_later: true });
  check('admin saves 5 students (one id twice) to the class and its later sessions → 200, both sessions = the list in SQL',
    put.s === 200 && same(await roster(S1), [a, b, c, d, p]) && same(await roster(S2), [a, b, c, d, p]) && put.b?.sessions === 2,
    `${put.s} ${JSON.stringify(put.b)} S1=${await roster(S1)} S2=${await roster(S2)}`);
  const [[by]] = await db.query('SELECT COUNT(*) n FROM schedule_students WHERE schedule_id = ? AND added_by IS NOT NULL', [S1]);
  check('… the admin is recorded as who added them', by.n === 5, `${by.n}`);

  const ga = await call('GET', `/api/schedules/${S1}/students`, tA);
  check("owning teacher reads the list → 200, 5 names, no face data", ga.s === 200 && Array.isArray(ga.b) && same(ga.b.map((r) => r.id), [a, b, c, d, p])
    && ga.b.every((r) => r.name && !('thumbnail_url' in r)), `${ga.s} ${JSON.stringify(ga.b)?.slice(0, 160)}`);
  check("another teacher reads it → 403", (await call('GET', `/api/schedules/${S1}/students`, tB)).s === 403);

  // summary against the roster
  await attend(a, S1); await attend(b, S1); await attend(e, S1);
  const sum = await call('GET', `/api/attendance/summary/${S1}`, tA);
  check('summary: has_roster, present = Ana + Ben, absent = Cara + Dan + Pia, Eve = seen but not on the list',
    sum.s === 200 && sum.b?.has_roster === true && same(byStatus(sum.b, 'present'), [a, b]) && same(byStatus(sum.b, 'absent'), [c, d, p])
      && same(byStatus(sum.b, 'not_on_roster'), [e]),
    `${sum.s} ${JSON.stringify(sum.b)?.slice(0, 240)}`);
  check('summary counts = { roster 5, present 2, absent 3, not_on_roster 1 } and no other student of the school',
    JSON.stringify(sum.b?.counts) === JSON.stringify({ roster: 5, present: 2, absent: 3, not_on_roster: 1 }) && sum.b?.students?.length === 6,
    `${JSON.stringify(sum.b?.counts)} n=${sum.b?.students?.length}`);

  // manual mark of a pre-registered roster student (named, no face yet: is_enrolled = 0)
  const mk = await call('POST', '/api/attendance/manual', tA, { student_id: p, schedule_id: S1 });
  const sum2 = await call('GET', `/api/attendance/summary/${S1}`, tA);
  check('teacher marks the pre-registered roster student present → 201, now present (absent 2)',
    mk.s === 201 && byStatus(sum2.b, 'present').includes(p) && sum2.b?.counts?.absent === 2, `${mk.s} ${JSON.stringify(mk.b)} ${JSON.stringify(sum2.b?.counts)}`);
  const mkB = await call('POST', '/api/attendance/manual', tA, { student_id: p, schedule_id: SB });
  check("… marking them into another teacher's class stays refused", mkB.s === 403 || mkB.s === 404, `${mkB.s}`);

  // CSV export lists the absentees
  const csv = await call('GET', `/api/attendance/export?schedule_id=${S1}`, tA);
  const lines = typeof csv.b === 'string' ? csv.b.split('\n') : [];
  const absentLines = lines.filter((l) => l.includes('ABSENT'));
  check('CSV export has an ABSENT row for Cara and Dan only', csv.s === 200 && absentLines.length === 2
    && absentLines.some((l) => l.includes('[FX] R1 Cara')) && absentLines.some((l) => l.includes('[FX] R1 Dan')), `${csv.s} ${absentLines.length} ${lines[0]}`);

  // no roster → no absentees
  const sb = await call('GET', `/api/attendance/summary/${SB}`, admin);
  check('a class with no list: has_roster false, nobody absent (not the whole school)', sb.s === 200 && sb.b?.has_roster === false
    && sb.b?.counts?.absent === 0 && sb.b?.students?.length === 0, `${sb.s} ${JSON.stringify(sb.b)?.slice(0, 160)}`);

  // edit one session only
  const one = await call('PUT', `/api/schedules/${S1}/students`, admin, { student_ids: [a] });
  check('admin edits ONE session (no apply_to_later) → only that session changes', one.s === 200 && same(await roster(S1), [a]) && same(await roster(S2), [a, b, c, d, p]),
    `${one.s} S1=${await roster(S1)} S2=${await roster(S2)}`);

  // copy on create
  const c3 = await newSched(teacherA.id, '2030-01-21', '08:00', '09:00');
  check("a new session of the same class copies the latest earlier session's list", c3.s === 201 && same(await roster(c3.b?.id), [a, b, c, d, p])
    && c3.b?.roster_copied_from === S2, `${c3.s} ${JSON.stringify(c3.b)} ${await roster(c3.b?.id)}`);
  const c4 = await newSched(teacherB.id, '2030-01-28', '08:00', '09:00');
  check("… but not another teacher's class with the same name", c4.s === 201 && (await roster(c4.b?.id)).length === 0, `${c4.s} ${JSON.stringify(c4.b)}`);

  // clear + cascade
  const clr = await call('PUT', `/api/schedules/${S2}/students`, admin, { student_ids: [] });
  check('admin clears a list (empty array) → 200, no rows', clr.s === 200 && (await roster(S2)).length === 0, `${clr.s}`);
  await call('DELETE', `/api/schedules/${c3.b?.id}`, admin);
  check('deleting a session deletes its list (FK cascade)', (await roster(c3.b?.id)).length === 0);
} finally {
  await db.query("DELETE FROM schedules WHERE class_name LIKE '[FX] R1 %'");
  for (const s of made.students) await db.query('DELETE FROM students WHERE id = ?', [s]);
  const [[left]] = await db.query("SELECT (SELECT COUNT(*) FROM students WHERE student_number LIKE 'FX-R1-%') s, (SELECT COUNT(*) FROM schedules WHERE class_name LIKE '[FX] R1 %') c");
  console.log(`cleanup: ${left.s} students, ${left.c} classes left`);
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
