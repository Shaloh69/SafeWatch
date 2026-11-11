// R-12 (S3.8): naming an Unknown turns that class's walk-bys into attendance. Live APIserver + fixture DB (P1:
// synthetic vectors, [FX] names), every outcome checked in SQL. Rules (same as the offline worker, store.py):
// a walk-by within 300 s of the student's row in that class is the same sighting (linked, not logged again);
// otherwise a new row at the walk-by's time with its PPE ('re-entry' if an earlier row exists); events relinked to
// the student and the row; an Unknown with no class (R-9) writes nothing. Cleans up after itself.
// Usage: node tests/e2e/unknown-backfill-api.mjs
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '../../server/APIserver');
const req = createRequire(path.join(apiDir, 'package.json'));
req('dotenv').config({ path: path.join(apiDir, '.env') });
const mysql = req('mysql2/promise');
const API = process.env.API || 'http://localhost:3001';
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, dateStrings: true });
if (process.env.DB_NAME !== 'safewatch_dev') { console.error('refusing: DB_NAME must be safewatch_dev'); process.exit(2); }
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const login = async (role) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json()).token;
const call = async (method, url, token, body) => { const r = await fetch(`${API}${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined }); return { s: r.status, b: await r.json().catch(() => null) }; };
const vec = (k) => JSON.stringify(Array.from({ length: 512 }, (_, i) => +Math.sin(i * 0.37 + k).toFixed(6)));
const at = (base, s) => { const d = new Date(base.replace(' ', 'T') + 'Z'); d.setUTCSeconds(d.getUTCSeconds() + s); return d.toISOString().slice(0, 19).replace('T', ' '); };

const teacher = await login('teacher'), admin = await login('admin');
const [[sched]] = await db.query(
  `SELECT s.id, s.camera_ids, DATE_FORMAT(s.session_date, '%Y-%m-%d') d, s.start_time FROM schedules s
     JOIN teachers t ON t.id = s.teacher_id WHERE t.email = 'teacher@safewatch.local' AND JSON_LENGTH(s.camera_ids) > 0
    ORDER BY s.session_date DESC, s.start_time LIMIT 1`);
const cam = (typeof sched.camera_ids === 'string' ? JSON.parse(sched.camera_ids) : sched.camera_ids)[0];   // mysql2 parses JSON
const T = at(`${sched.d} ${sched.start_time}`, 600);            // 10 min into the class
const made = { unknowns: [], students: [] };

async function unknown(scheduleId, k, detected) {
  const [r] = await db.query(
    `INSERT INTO unknown_detections (camera_id, schedule_id, clip_url, embedding, detected_at, status)
     VALUES (?, ?, 'fx/r12.jpg', ?, ?, 'pending')`, [cam, scheduleId, vec(k), detected]);
  made.unknowns.push(r.insertId);
  return r.insertId;
}
async function event(ud, scheduleId, startedAt, ppe, viol, tag) {
  const [r] = await db.query(
    `INSERT INTO events (event_key, camera_id, schedule_id, unknown_detection_id, ppe_status, violations, started_at, ended_at,
       clip_path, boxes_path, face_crop_url, person_crop_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'fx/r12.mp4', 'fx/r12.json', 'fx/face.jpg', 'fx/person.jpg')`,
    [`fx-r12-${tag}`, cam, scheduleId, ud, ppe, JSON.stringify(viol), startedAt, at(startedAt, 3)]);
  return r.insertId;
}
const rows = async (sid) => (await db.query(
  `SELECT id, detected_at, entry_type, ppe_status, violations, source, camera_id, face_crop_url FROM attendance_logs
    WHERE student_id = ? AND schedule_id = ? ORDER BY detected_at`, [sid, sched.id]))[0];
const ev = async (id) => (await db.query('SELECT student_id, attendance_log_id FROM events WHERE id = ?', [id]))[0][0];

try {
  // 1. Three walk-bys of one Unknown in one class: E1 and E2 (120 s apart) are one sighting, E3 (15 min) a re-entry
  const u1 = await unknown(sched.id, 1, T);
  const e1 = await event(u1, sched.id, T, 'NON_COMPLIANT', ['eyeshield_improper'], 'a1');
  const e2 = await event(u1, sched.id, at(T, 120), 'COMPLIANT', [], 'a2');
  const e3 = await event(u1, sched.id, at(T, 900), 'COMPLIANT', [], 'a3');
  const n1 = await call('POST', `/api/unknowns/${u1}/enroll`, teacher, { name: '[FX] R12 Walker', student_number: 'FX-R12-1' });
  check('teacher names the Unknown → 200', n1.s === 200 && n1.b?.student_id > 0, JSON.stringify(n1.b));
  const s1 = n1.b?.student_id; if (s1) made.students.push(s1);
  check('response says 2 attendance rows backfilled', n1.b?.attendance_backfilled === 2, JSON.stringify(n1.b));
  const r1 = s1 ? await rows(s1) : [];
  check('2 rows in that class (E2 within 300 s of E1 = same sighting)', r1.length === 2, JSON.stringify(r1.map((r) => r.detected_at)));
  check('row 1 = the walk-by time, entry, its PPE + violations, camera source',
    r1[0]?.detected_at === T && r1[0]?.entry_type === 'entry' && r1[0]?.ppe_status === 'NON_COMPLIANT'
    && JSON.stringify(typeof r1[0]?.violations === 'string' ? JSON.parse(r1[0].violations) : r1[0]?.violations) === '["eyeshield_improper"]'
    && r1[0]?.source === 'camera'
    && r1[0]?.camera_id === cam && r1[0]?.face_crop_url === 'fx/face.jpg', JSON.stringify(r1[0]));
  check('row 2 = E3 time, re-entry', r1[1]?.detected_at === at(T, 900) && r1[1]?.entry_type === 're-entry', JSON.stringify(r1[1]));
  const [a1, a2, a3] = [await ev(e1), await ev(e2), await ev(e3)];
  check('E1 + E2 link row 1, E3 links row 2, all carry the student',
    a1.attendance_log_id === r1[0]?.id && a2.attendance_log_id === r1[0]?.id && a3.attendance_log_id === r1[1]?.id
    && [a1, a2, a3].every((e) => e.student_id === s1), JSON.stringify([a1, a2, a3]));

  // 2. Naming into an existing student who already has a row 60 s after the walk-by: link, don't duplicate
  const [[fx]] = await db.query("SELECT id FROM students WHERE name NOT LIKE '[FX] R12%' ORDER BY id LIMIT 1");
  const T2 = at(T, 3000);
  const [pre] = await db.query(
    `INSERT INTO attendance_logs (student_id, schedule_id, camera_id, source, entry_type, ppe_status, detected_at)
     VALUES (?, ?, ?, 'camera', 'entry', 'COMPLIANT', ?)`, [fx.id, sched.id, cam, at(T2, 60)]);
  const before = (await rows(fx.id)).length;
  const u2 = await unknown(sched.id, 2, T2);
  const e4 = await event(u2, sched.id, T2, 'COMPLIANT', [], 'b1');
  const n2 = await call('POST', `/api/unknowns/${u2}/enroll`, admin, { existing_student_id: fx.id });
  check('admin links the Unknown to an existing student → 200, 0 new rows', n2.s === 200 && n2.b?.attendance_backfilled === 0, JSON.stringify(n2.b));
  check('no duplicate row (the one 60 s later is the same sighting)', (await rows(fx.id)).length === before);
  const a4 = await ev(e4);
  check('E4 links that existing row', a4.attendance_log_id === pre.insertId && a4.student_id === fx.id, JSON.stringify(a4));
  await db.query('DELETE FROM attendance_logs WHERE id = ?', [pre.insertId]);

  // 3. An Unknown with no class (R-9): naming writes no attendance
  const u3 = await unknown(null, 3, T);
  const n3 = await call('POST', `/api/unknowns/${u3}/enroll`, teacher, { name: '[FX] R12 Classless', student_number: 'FX-R12-3' });
  if (n3.b?.student_id) made.students.push(n3.b.student_id);
  const [[c3]] = await db.query('SELECT COUNT(*) n FROM attendance_logs WHERE student_id = ?', [n3.b?.student_id || 0]);
  check('no class → 200, 0 rows backfilled, none in the DB', n3.s === 200 && n3.b?.attendance_backfilled === 0 && c3.n === 0, JSON.stringify(n3.b));

  // 4. Naming the same Unknown again adds nothing. Since S-4 (2026-11-11) the route refuses it (409: it used to enroll
  // the faces twice); backfill.js stays idempotent for its retry case (the Unknown is still pending after a failure).
  const again = await call('POST', `/api/unknowns/${u1}/enroll`, admin, { existing_student_id: s1 });
  check('re-naming an enrolled Unknown → 409, still 2 rows', again.s === 409 && (await rows(s1)).length === 2, `${again.s} ${JSON.stringify(again.b)}`);
} finally {
  await db.query("DELETE FROM events WHERE event_key LIKE 'fx-r12-%'");
  for (const s of made.students) {
    await db.query('DELETE FROM attendance_logs WHERE student_id = ?', [s]);
    await db.query('DELETE FROM face_embeddings WHERE student_id = ?', [s]);
  }
  if (made.unknowns.length) await db.query(`DELETE FROM unknown_detections WHERE id IN (${made.unknowns.map(() => '?').join(',')})`, made.unknowns);
  for (const s of made.students) await db.query('DELETE FROM students WHERE id = ?', [s]);
  await db.query("DELETE FROM face_embeddings WHERE source_url = 'fx/r12.jpg'");
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
