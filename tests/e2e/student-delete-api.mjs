// DELETE /api/students/:id (owner 2026-11-26: "delete students in both admin and teachers"; teachers delete DIRECTLY,
// only their own students; erase EVERYTHING). Live dev API + dev DB + the dev API's CLIPS_DIR, so it runs ON vf
// (the API host: the fixture files must be where the API deletes them). Fixture data only ([FX] rows, dummy files).
// Builds one student with: 2 face samples, a roster row, an attendance row in the fixture teacher's class, the Unknown
// row they were named from (with sample crops), a walk-by event of theirs and one of that Unknown, each with files.
// Proves: 401 without login; 403 for a teacher who is not theirs; the owning teacher deletes it (200); every row and
// every file is gone; nothing else changed (other students' rows counted before/after); a second delete is 404.
// Usage (on vf, dev checkout): node tests/e2e/student-delete-api.mjs     (env from server/APIserver/.env)
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const apiDir = path.join(root, 'server/APIserver');
const req = createRequire(path.join(apiDir, 'package.json'));
req('dotenv').config({ path: path.join(apiDir, '.env') });
if (process.env.DB_NAME !== 'safewatch_dev') { console.error('refusing: DB_NAME must be safewatch_dev'); process.exit(2); }
const mysql = req('mysql2/promise');
const API = process.env.API || `http://127.0.0.1:${process.env.PORT || 3001}`;
const CLIPS_DIR = path.resolve(process.env.CLIPS_DIR);
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const q = async (sql, args = []) => (await db.query(sql, args))[0];
const login = async (role, email, password = 'password123') => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).json()).token;
const del = async (id, token) => fetch(`${API}/api/students/${id}`, { method: 'DELETE', headers: token ? { Authorization: `Bearer ${token}` } : {} });

const admin = await login('admin', 'admin@safewatch.local');
const teacher = await login('teacher', 'teacher@safewatch.local');
const [me] = await q("SELECT id FROM teachers WHERE email = 'teacher@safewatch.local'");
const [sched] = await q("SELECT id, camera_ids FROM schedules WHERE teacher_id = ? AND class_name LIKE '[FX]%' ORDER BY id DESC LIMIT 1", [me.id]);
const cam = (typeof sched.camera_ids === 'string' ? JSON.parse(sched.camera_ids) : sched.camera_ids)[0];

// a second teacher who has nothing to do with the student
const otherEmail = `fx-other-${process.pid}@safewatch.local`;
const tr = await fetch(`${API}/api/teachers`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin}` }, body: JSON.stringify({ name: '[FX] Other teacher', email: otherEmail, password: 'password123' }) });
const otherId = (await tr.json()).id;
const other = await login('teacher', otherEmail);

// ---- fixture files + rows
const dir = `fixtures-delete/${process.pid}`;
const files = ['face1.jpg', 'enroll1.jpg', 'att_face.jpg', 'att_person.jpg', 'u_face.jpg', 'u_person.jpg', 'u_s1_face.jpg', 'u_s1_person.jpg',
  'ev1.mp4', 'ev1.json', 'ev1_face.jpg', 'ev1_person.jpg', 'ev2.mp4', 'ev2.json', 'ev2_face.jpg', 'ev2_person.jpg'].map((f) => `${dir}/${f}`);
for (const rel of files) { fs.mkdirSync(path.dirname(path.join(CLIPS_DIR, rel)), { recursive: true }); fs.writeFileSync(path.join(CLIPS_DIR, rel), 'fixture'); }
const f = (name) => `${dir}/${name}`;
const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
const emb = JSON.stringify(Array(512).fill(0.01));
const sid = (await q("INSERT INTO students (name, student_number, is_enrolled, enrolled_by, thumbnail_url) VALUES ('[FX] Delete me', ?, 1, NULL, ?)", [`FX-DEL-${process.pid}`, f('face1.jpg')])).insertId;
await q('INSERT INTO face_embeddings (student_id, embedding, source_url) VALUES (?, ?, ?), (?, ?, NULL)', [sid, emb, f('enroll1.jpg'), sid, emb]);
await q('INSERT INTO schedule_students (schedule_id, student_id) VALUES (?, ?)', [sched.id, sid]);
const attId = (await q("INSERT INTO attendance_logs (student_id, schedule_id, camera_id, source, entry_type, ppe_status, violations, thumbnail_url, face_crop_url, person_crop_url, detected_at) VALUES (?, ?, ?, 'camera', 'entry', 'UNKNOWN', '[]', ?, ?, ?, ?)",
  [sid, sched.id, cam, f('att_face.jpg'), f('att_face.jpg'), f('att_person.jpg'), now])).insertId;
const samples = JSON.stringify([{ score: 0.9, face_crop_url: f('u_s1_face.jpg'), person_crop_url: f('u_s1_person.jpg') }]);
const uId = (await q("INSERT INTO unknown_detections (camera_id, schedule_id, clip_url, embedding, face_crop_url, person_crop_url, detected_at, status, student_id, samples) VALUES (?, ?, ?, ?, ?, ?, ?, 'enrolled', ?, ?)",
  [cam, sched.id, f('u_face.jpg'), emb, f('u_face.jpg'), f('u_person.jpg'), now, sid, samples])).insertId;
const ev = async (key, studentId, unknownId, n) => (await q(`INSERT INTO events (event_key, camera_id, schedule_id, student_id, unknown_detection_id, attendance_log_id, ppe_status, violations, started_at, ended_at, clip_path, boxes_path, face_crop_url, person_crop_url)
  VALUES (?, ?, ?, ?, ?, ?, 'UNKNOWN', '[]', ?, ?, ?, ?, ?, ?)`, [key, cam, sched.id, studentId, unknownId, studentId ? attId : null, now, now, f(`ev${n}.mp4`), f(`ev${n}.json`), f(`ev${n}_face.jpg`), f(`ev${n}_person.jpg`)])).insertId;
const e1 = await ev(`fx-del-${process.pid}-1`, sid, null, 1);
const e2 = await ev(`fx-del-${process.pid}-2`, null, uId, 2);

const totals = async () => (await q(`SELECT (SELECT COUNT(*) FROM students) s, (SELECT COUNT(*) FROM events) e, (SELECT COUNT(*) FROM attendance_logs) a,
  (SELECT COUNT(*) FROM face_embeddings) f, (SELECT COUNT(*) FROM unknown_detections) u, (SELECT COUNT(*) FROM schedule_students) r`))[0];
const before = await totals();

try {
  check('no login -> 401', (await del(sid)).status === 401);
  const r403 = await del(sid, other);
  check('a teacher who is not theirs -> 403, nothing deleted', r403.status === 403 && (await q('SELECT id FROM students WHERE id = ?', [sid])).length === 1, `${r403.status}`);
  const r = await del(sid, teacher);
  const body = await r.json().catch(() => ({}));
  check('the owning teacher deletes directly -> 200', r.status === 200 && body.success, `${r.status} ${JSON.stringify(body.deleted)}`);
  check('counts reported: 2 events, 1 attendance, 2 faces, 1 Unknown, 16 files removed',
    body.deleted?.events === 2 && body.deleted?.attendance === 1 && body.deleted?.faces === 2 && body.deleted?.unknowns === 1 && body.deleted?.files?.removed === 16 && body.deleted?.files?.failed === 0);
  const left = (await q(`SELECT (SELECT COUNT(*) FROM students WHERE id = ?) s, (SELECT COUNT(*) FROM face_embeddings WHERE student_id = ?) f,
    (SELECT COUNT(*) FROM attendance_logs WHERE id = ?) a, (SELECT COUNT(*) FROM schedule_students WHERE student_id = ?) r,
    (SELECT COUNT(*) FROM unknown_detections WHERE id = ?) u, (SELECT COUNT(*) FROM events WHERE id IN (?, ?)) e`, [sid, sid, attId, sid, uId, e1, e2]))[0];
  check('every row of the student is gone (student, faces, attendance, roster, Unknown, both walk-bys)', Object.values(left).every((n) => Number(n) === 0), JSON.stringify(left));
  const still = files.filter((rel) => fs.existsSync(path.join(CLIPS_DIR, rel)));
  check('every file is gone (clips, box JSON, crops, Unknown sample crops, enrolment photo)', still.length === 0, still.join(', '));
  const after = await totals();
  const diff = Object.fromEntries(Object.keys(before).map((k) => [k, Number(before[k]) - Number(after[k])]));
  check('nothing else changed (only this student\'s rows left the tables)', diff.s === 1 && diff.e === 2 && diff.a === 1 && diff.f === 2 && diff.u === 1 && diff.r === 1, JSON.stringify(diff));
  check('deleting again -> 404', (await del(sid, admin)).status === 404);
} finally {
  // leave nothing behind even when a check failed
  await q('DELETE FROM events WHERE id IN (?, ?)', [e1, e2]);
  await q('DELETE FROM unknown_detections WHERE id = ?', [uId]);
  await q('DELETE FROM students WHERE id = ?', [sid]);
  if (otherId) await fetch(`${API}/api/teachers/${otherId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${admin}` } });
  fs.rmSync(path.join(CLIPS_DIR, dir), { recursive: true, force: true });
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
