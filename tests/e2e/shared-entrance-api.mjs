// Shared entrance (owner 2026-11-26: "The Area Entrance has huge use so multiple classes could happen on the same time"),
// against the LIVE dev API + dev DB. Fixture rows only, on 2031-12-01, removed at the end.
// Proves: a different instructor's class may overlap on the same camera (201), the same instructor's may not (409);
// an Unknown seen there during BOTH windows is listed for teacher B too (whose class does not own the row) and its
// replay opens for B; a teacher with no class there sees neither (not listed, 403); when B names it, the attendance is
// written in B's OWN class and the walk-by moves to B's class.
// Usage: node tests/e2e/shared-entrance-api.mjs   (env: API, DB_* of the dev DB)
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const req = createRequire(path.join(root, 'server/APIserver/package.json'));
if (process.env.DB_NAME !== 'safewatch_dev') { console.error('refusing: DB_NAME must be safewatch_dev'); process.exit(2); }
const mysql = req('mysql2/promise');
const API = process.env.API || 'http://localhost:3001';
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, dateStrings: true });
const q = async (sql, args = []) => (await db.query(sql, args))[0];
const login = async (role, email, password = 'password123') => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).json()).token;
const call = async (method, p, token, body) => {
  const r = await fetch(`${API}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.json(); } catch { /* empty */ }
  return { s: r.status, json };
};

const admin = await login('admin', 'admin@safewatch.local');
const made = { teachers: [], scheds: [], cam: null, ud: null, ev: null, student: null };
const mkTeacher = async (tag) => {
  const email = `fx-shared-${tag}-${process.pid}@safewatch.local`;
  const r = await call('POST', '/api/teachers', admin, { name: `[FX] Shared ${tag}`, email, password: 'password123' });
  made.teachers.push(r.json.id);
  return { id: r.json.id, token: await login('teacher', email) };
};

try {
  const A = await mkTeacher('A'), B = await mkTeacher('B'), C = await mkTeacher('C');
  made.cam = (await call('POST', '/api/cameras', admin, { name: '[FX] Shared entrance', location: 'e2e' })).json.id;
  const cls = (t, name, a, b) => ({ teacher_id: t.id, subject_id: null, class_name: name, session_date: '2031-12-01', start_time: a, end_time: b, camera_ids: [made.cam] });
  const sa = await call('POST', '/api/schedules', admin, cls(A, '[FX] Class A', '08:00', '10:00'));
  made.scheds.push(sa.json?.id);
  const sb = await call('POST', '/api/schedules', admin, cls(B, '[FX] Class B', '09:00', '10:30'));
  made.scheds.push(sb.json?.id);
  check("a DIFFERENT instructor's class may overlap on the same camera -> 201", sa.s === 201 && sb.s === 201, `${sa.s} ${sb.s}`);
  const same = await call('POST', '/api/schedules', admin, cls(A, '[FX] Class A2', '09:30', '11:00'));
  if (same.json?.id) made.scheds.push(same.json.id);
  check('the SAME instructor overlapping on that camera -> 409', same.s === 409, `${same.s} ${same.json?.error ?? ''}`);

  // an Unknown seen at 09:15 (both classes on), filed under class A by the worker
  const emb = JSON.stringify(Array(512).fill(0.02));
  made.ud = (await q("INSERT INTO unknown_detections (camera_id, schedule_id, clip_url, embedding, detected_at, status) VALUES (?, ?, 'fx/shared.jpg', ?, '2031-12-01 09:15:00', 'pending')",
    [made.cam, sa.json.id, emb])).insertId;
  made.ev = (await q(`INSERT INTO events (event_key, camera_id, schedule_id, unknown_detection_id, ppe_status, violations, started_at, ended_at, clip_path, boxes_path)
    VALUES (?, ?, ?, ?, 'UNKNOWN', '[]', '2031-12-01 09:15:00', '2031-12-01 09:15:03', 'fx/shared.mp4', 'fx/shared.json')`,
    [`fx-shared-${process.pid}`, made.cam, sa.json.id, made.ud])).insertId;

  const listB = await call('GET', '/api/unknowns', B.token);
  const rowB = listB.json?.find?.((u) => u.id === made.ud);
  check("teacher B (class on the same camera at that time) sees the Unknown filed under A's class", !!rowB, `${listB.s}`);
  check('... with its walk-by listed for the replay', rowB?.event_ids?.includes(made.ev), JSON.stringify(rowB?.event_ids));
  check("teacher B may open that walk-by's replay -> 200", (await call('GET', `/api/events/${made.ev}`, B.token)).s === 200);
  const listC = await call('GET', '/api/unknowns', C.token);
  check('teacher C (no class there) does not see it', listC.s === 200 && !listC.json.some((u) => u.id === made.ud));
  check("teacher C cannot open the walk-by -> 403", (await call('GET', `/api/events/${made.ev}`, C.token)).s === 403);
  check('teacher C cannot name it -> 403', (await call('POST', `/api/unknowns/${made.ud}/enroll`, C.token, { name: '[FX] Not mine' })).s === 403);

  // B names it: attendance in B's own class, the walk-by moves to B's class
  const en = await call('POST', `/api/unknowns/${made.ud}/enroll`, B.token, { name: '[FX] Shared student', student_number: `FX-SH-${process.pid}` });
  made.student = en.json?.student_id;
  check('teacher B names the Unknown -> 200', en.s === 200, `${en.s} ${JSON.stringify(en.json)}`);
  const att = await q('SELECT schedule_id FROM attendance_logs WHERE student_id = ?', [made.student]);
  check("the attendance is in B's OWN class (not the class that owned the row)", att.length === 1 && att[0].schedule_id === sb.json.id, JSON.stringify(att));
  const [ev] = await q('SELECT schedule_id, student_id FROM events WHERE id = ?', [made.ev]);
  check("the walk-by moved to B's class and is linked to the student", ev.schedule_id === sb.json.id && ev.student_id === made.student, JSON.stringify(ev));
} finally {
  if (made.ev) await q('DELETE FROM events WHERE id = ?', [made.ev]);
  if (made.student) await q('DELETE FROM students WHERE id = ?', [made.student]);
  if (made.ud) await q('DELETE FROM unknown_detections WHERE id = ?', [made.ud]);
  for (const id of made.scheds.filter(Boolean)) await call('DELETE', `/api/schedules/${id}`, admin);
  if (made.cam) await call('DELETE', `/api/cameras/${made.cam}`, admin);
  for (const id of made.teachers.filter(Boolean)) await call('DELETE', `/api/teachers/${id}`, admin);
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
