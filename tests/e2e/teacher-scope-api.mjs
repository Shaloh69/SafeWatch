// S-3 rest + S-4 (S2.2/S2.3): a teacher may act only on their own classes, their own (or class-less) Unknowns and
// their own students, by ATTACK on the live APIserver + fixture DB (P1: synthetic vectors, [FX] names). A teacher's
// students = enrolled by them, or seen by the CAMERA in one of their classes (a manual mark grants nothing: a teacher
// could mark anyone into their class). Linking an Unknown without renaming is also allowed for the system's own
// possible match. Admins: everything. Every refusal is also checked in SQL (nothing changed). Cleans up after itself.
// Usage: node tests/e2e/teacher-scope-api.mjs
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
const call = async (method, url, token, body) => { const r = await fetch(`${API}${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined }); return { s: r.status, b: await r.json().catch(() => null) }; };
const vec = (k) => JSON.stringify(Array.from({ length: 512 }, (_, i) => +Math.sin(i * 0.41 + k).toFixed(6)));

const admin = await login('admin', 'admin@safewatch.local');
const tA = await login('teacher', 'teacher@safewatch.local');
const [[teacherA]] = await db.query("SELECT id FROM teachers WHERE email = 'teacher@safewatch.local'");
const sched = async (email) => (await db.query(
  `SELECT s.id, s.camera_ids FROM schedules s JOIN teachers t ON t.id = s.teacher_id WHERE t.email = ?
    ORDER BY s.session_date DESC, s.id LIMIT 1`, [email]))[0][0];
const sA = await sched('teacher@safewatch.local'), sB = await sched('rivera@fixture.safewatch.local');
const [[cam]] = await db.query('SELECT id FROM cameras ORDER BY id LIMIT 1');
const made = { students: [], unknowns: [] };
const student = async (name, enrolledBy = null) => {
  const [r] = await db.query('INSERT INTO students (name, student_number, enrolled_by, is_enrolled) VALUES (?, ?, ?, 1)', [name, `FX-S34-${made.students.length}`, enrolledBy]);
  made.students.push(r.insertId); return r.insertId;
};
const attend = (sid, scheduleId, source) => db.query(
  'INSERT INTO attendance_logs (student_id, schedule_id, camera_id, source, detected_at) VALUES (?, ?, ?, ?, NOW())',
  [sid, scheduleId, source === 'camera' ? cam.id : null, source]);
const unknown = async (scheduleId, k, possible = null) => {
  const [r] = await db.query(
    `INSERT INTO unknown_detections (camera_id, schedule_id, clip_url, embedding, detected_at, status, possible_match_student_id)
     VALUES (?, ?, 'fx/s34.jpg', ?, NOW(), 'pending', ?)`, [cam.id, scheduleId, vec(k), possible]);
  made.unknowns.push(r.insertId); return r.insertId;
};
const name = async (sid) => (await db.query('SELECT name, student_number, enrolled_by FROM students WHERE id = ?', [sid]))[0][0];
const faces = async (sid) => (await db.query('SELECT COUNT(*) n FROM face_embeddings WHERE student_id = ?', [sid]))[0][0].n;
const ustatus = async (id) => (await db.query('SELECT status, student_id FROM unknown_detections WHERE id = ?', [id]))[0][0];

try {
  const SA = await student('[FX] S34 Mine', teacherA.id);       // enrolled by teacher A
  const SX = await student('[FX] S34 Nobody');                  // nobody's
  const SC = await student('[FX] S34 Seen');  await attend(SC, sA.id, 'camera');   // camera saw them in A's class
  const SM = await student('[FX] S34 Marked'); await attend(SM, sA.id, 'manual');  // only a manual mark in A's class
  const SY = await student('[FX] S34 Other');                   // nobody's, never linked below
  const [[teacherB]] = await db.query("SELECT id FROM teachers WHERE email = 'rivera@fixture.safewatch.local'");
  const SB = await student('[FX] S34 Bs', teacherB.id);         // enrolled by teacher B
  const UA = await unknown(sA.id, 1), UB = await unknown(sB.id, 2), UN = await unknown(null, 3), UP = await unknown(sA.id, 4, SX);

  // S-12: the roster gives a teacher a face thumbnail (a crop of a minor's face), the enroller and the first camera only
  // for THEIR students; everyone else's named students stay a name-only directory (Mark present needs it: no R-1 rosters).
  for (const s of [SA, SB, SC, SM]) await db.query("UPDATE students SET thumbnail_url = 'fx/s34-thumb.jpg', first_seen_camera = ? WHERE id = ?", [cam.id, s]);
  const [ph] = await db.query("INSERT INTO students (name, student_number, is_enrolled) VALUES ('Unknown', 'FX-S34-U', 0)");
  made.students.push(ph.insertId);
  const roster = await call('GET', '/api/students', tA);
  const srow = (id) => (Array.isArray(roster.b) ? roster.b.find((r) => r.id === id) : undefined);
  const bare = (r) => !!r && r.mine === false && !r.thumbnail_url && !('enrolled_by' in r) && !('enrolled_by_name' in r) && !('first_seen_camera' in r);
  check("S-12: teacher A's roster: teacher B's student is name-only (no face thumbnail, enroller, camera)",
    roster.s === 200 && bare(srow(SB)) && srow(SB).name === '[FX] S34 Bs', JSON.stringify(srow(SB)));
  check("S-12: … a student only MARKED into A's class is name-only too", bare(srow(SM)), JSON.stringify(srow(SM)));
  check('S-12: … own students (enrolled by A, camera-seen in A\'s class) keep the thumbnail, mine = true',
    !!srow(SA)?.thumbnail_url && srow(SA).mine === true && !!srow(SC)?.thumbnail_url && srow(SC).mine === true, `${JSON.stringify(srow(SA))?.slice(0, 120)}`);
  check("S-12: … another class's unnamed placeholder is not listed", roster.s === 200 && !srow(ph.insertId));
  const oneB = await call('GET', `/api/students/${SB}`, tA);
  check("S-12: teacher A opens teacher B's student → 200 name-only", oneB.s === 200 && bare(oneB.b), `${oneB.s} ${JSON.stringify(oneB.b)?.slice(0, 160)}`);
  const oneA = await call('GET', `/api/students/${SA}`, tA);
  check('S-12: teacher A opens own student → thumbnail + enroller', oneA.s === 200 && !!oneA.b?.thumbnail_url && oneA.b.enrolled_by === teacherA.id && oneA.b.mine === true, `${oneA.s}`);
  const adm = await call('GET', '/api/students', admin);
  const aB = Array.isArray(adm.b) ? adm.b.find((r) => r.id === SB) : null;
  check('S-12: admin roster unchanged (thumbnail + enroller for everyone, placeholders listed)',
    adm.s === 200 && !!aB?.thumbnail_url && aB.enrolled_by === teacherB.id && adm.b.some((r) => r.id === ph.insertId), JSON.stringify(aB)?.slice(0, 120));
  const esB = await call('GET', `/api/students/${SB}/enrollment-status`, tA);
  check("S-12: teacher A reads teacher B's student's enrollment status → 403", esB.s === 403, `${esB.s}`);
  const esA = await call('GET', `/api/students/${SA}/enrollment-status`, tA);
  check('S-12: … own student → not refused (200, or 503 with the AI server off)', esA.s === 200 || esA.s === 503, `${esA.s}`);

  // S-3: schedules
  check("teacher A reads own schedule → 200", (await call('GET', `/api/schedules/${sA.id}`, tA)).s === 200);
  const gb = await call('GET', `/api/schedules/${sB.id}`, tA);
  check("teacher A reads teacher B's schedule → 403", gb.s === 403, `${gb.s}`);
  check("teacher A reads own class's attendance summary → 200", (await call('GET', `/api/attendance/summary/${sA.id}`, tA)).s === 200);
  const sb = await call('GET', `/api/attendance/summary/${sB.id}`, tA);
  check("teacher A reads teacher B's attendance summary (names + face crops) → 403", sb.s === 403, `${sb.s}`);
  const xb = await fetch(`${API}/api/attendance/export?schedule_id=${sB.id}`, { headers: { Authorization: `Bearer ${tA}` } });
  check("teacher A exports teacher B's attendance CSV → 403", xb.status === 403, `${xb.status}`);
  const mb = await call('POST', '/api/attendance/manual', tA, { student_id: SA, schedule_id: sB.id });
  check("teacher A marks a student present in teacher B's class → 403", mb.s === 403, `${mb.s}`);

  // S-3: another teacher's Unknown
  const before = (await db.query('SELECT COUNT(*) n FROM students'))[0][0].n;
  const eb = await call('POST', `/api/unknowns/${UB}/enroll`, tA, { name: '[FX] S34 Hijack B' });
  const after = (await db.query('SELECT COUNT(*) n FROM students'))[0][0].n;
  if (eb.b?.student_id) made.students.push(eb.b.student_id);
  check("teacher A names teacher B's Unknown → 403, no student made, still pending",
    eb.s === 403 && after === before && (await ustatus(UB)).status === 'pending', `${eb.s} students ${before}->${after}`);
  const ib = await call('POST', `/api/unknowns/${UB}/instructor`, tA);
  check("teacher A marks teacher B's Unknown 'instructor' → 403", ib.s === 403 && (await ustatus(UB)).status === 'pending', `${ib.s}`);

  // S-4: linking / relabelling through the Unknown
  const lx = await call('POST', `/api/unknowns/${UA}/enroll`, tA, { existing_student_id: SX });
  check("teacher A links own Unknown to a student who isn't theirs → 403, no face added",
    lx.s === 403 && (await faces(SX)) === 0 && (await ustatus(UA)).status === 'pending', `${lx.s}`);
  const rx = await call('POST', `/api/unknowns/${UP}/enroll`, tA, { existing_student_id: SX, name: '[FX] S34 Hijacked', student_number: 'HACK' });
  const nx = await name(SX);
  check("… renaming that student through the link (even as the possible match) → 403, name unchanged",
    rx.s === 403 && nx.name === '[FX] S34 Nobody' && nx.student_number === 'FX-S34-1', `${rx.s} ${JSON.stringify(nx)}`);
  const px = await call('POST', `/api/unknowns/${UP}/enroll`, tA, { existing_student_id: SX });
  check("teacher A confirms the system's possible match (no rename) → 200, face added, name kept",
    px.s === 200 && (await faces(SX)) === 1 && (await name(SX)).name === '[FX] S34 Nobody' && (await ustatus(UP)).student_id === SX, `${px.s} ${JSON.stringify(px.b)}`);
  // (R-12 backfills SX's attendance in A's class from that walk-by: from now on SX counts as seen in A's class.)
  const lb = await call('POST', `/api/unknowns/${UA}/enroll`, tA, { existing_student_id: SB });
  check("teacher A links own Unknown to teacher B's student → 403", lb.s === 403 && (await faces(SB)) === 0, `${lb.s}`);
  const again = await call('POST', `/api/unknowns/${UP}/enroll`, tA, { existing_student_id: SX });
  check('naming an already-named Unknown again → 409, no duplicate face', again.s === 409 && (await faces(SX)) === 1, `${again.s} faces ${await faces(SX)}`);
  const la = await call('POST', `/api/unknowns/${UA}/enroll`, tA, { existing_student_id: SC });
  check("teacher A links own Unknown to a student the camera saw in their class → 200", la.s === 200 && (await faces(SC)) === 1, `${la.s}`);
  const un = await call('POST', `/api/unknowns/${UN}/enroll`, tA, { name: '[FX] S34 Classless' });
  if (un.b?.student_id) made.students.push(un.b.student_id);
  check('teacher A names a class-less Unknown (visible to every teacher) → 200', un.s === 200, `${un.s}`);

  // S-4: renaming and adding faces directly
  const pr = async (sid, token, n) => (await call('PATCH', `/api/students/${sid}/name`, token, { name: n })).s;
  const p1 = await pr(SY, tA, '[FX] S34 Renamed Y');
  check("teacher A renames a student who isn't theirs → 403, unchanged", p1 === 403 && (await name(SY)).name === '[FX] S34 Other', `${p1}`);
  const p1b = await pr(SB, tA, '[FX] S34 Renamed B');
  const nb = await name(SB);
  check("… nor teacher B's student → 403, name and enroller unchanged", p1b === 403 && nb.name === '[FX] S34 Bs' && nb.enrolled_by === teacherB.id, `${p1b}`);
  const p2 = await pr(SM, tA, '[FX] S34 Renamed M');
  check('… nor one they only MARKED into their class → 403', p2 === 403 && (await name(SM)).name === '[FX] S34 Marked', `${p2}`);
  check('teacher A renames a student they enrolled → 200', (await pr(SA, tA, '[FX] S34 Mine 2')) === 200 && (await name(SA)).name === '[FX] S34 Mine 2');
  check('teacher A renames a student the camera saw in their class → 200', (await pr(SC, tA, '[FX] S34 Seen 2')) === 200);
  const SBC = await student('[FX] S34 Bs seen by A', teacherB.id); await attend(SBC, sA.id, 'camera');
  const p6 = await pr(SBC, tA, '[FX] S34 Bs renamed by A');
  const nbc = await name(SBC);
  check("teacher A renames B's student the camera saw in A's class → 200, enroller stays B (first enroller kept)",
    p6 === 200 && nbc.name === '[FX] S34 Bs renamed by A' && nbc.enrolled_by === teacherB.id, `${p6} ${JSON.stringify(nbc)}`);
  const p5 = await pr(SY, admin, '[FX] S34 Admin named');
  const ax = await name(SY);
  check("admin renames anyone → 200, enrolled_by not set to the admin's id (teachers FK)", p5 === 200 && ax.name === '[FX] S34 Admin named' && ax.enrolled_by === null, `${p5} ${JSON.stringify(ax)}`);
  check('rename of a missing student → 404', (await pr(999999999, admin, '[FX] none')) === 404);
  const fd = new FormData(); fd.append('image', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'x.jpg');
  const ef = await fetch(`${API}/api/students/${SY}/enroll-face`, { method: 'POST', headers: { Authorization: `Bearer ${tA}` }, body: fd });
  check("teacher A uploads a face for a student who isn't theirs → 403 (before the AI server)", ef.status === 403, `${ef.status}`);

  // S2.3 undo: an admin lists (no vectors) and deletes one face embedding
  const la2 = await call('GET', `/api/students/${SX}/embeddings`, admin);
  const row = Array.isArray(la2.b) ? la2.b[0] : null;
  check('admin lists the faces of a student → 200, ids + source, never the vector',
    la2.s === 200 && la2.b.length === 1 && row?.id > 0 && !('embedding' in row), `${la2.s} ${JSON.stringify(la2.b)?.slice(0, 160)}`);
  check('teacher lists faces → 403', (await call('GET', `/api/students/${SX}/embeddings`, tA)).s === 403);
  check('anonymous lists faces → 401', (await call('GET', `/api/students/${SX}/embeddings`)).s === 401);
  const td = await call('DELETE', `/api/students/${SX}/embeddings/${row?.id}`, tA);
  check('teacher deletes a face → 403, still there', td.s === 403 && (await faces(SX)) === 1, `${td.s}`);
  const wrong = await call('DELETE', `/api/students/${SA}/embeddings/${row?.id}`, admin);
  check("admin deletes a face through the WRONG student's URL → 404, still there", wrong.s === 404 && (await faces(SX)) === 1, `${wrong.s}`);
  const ad = await call('DELETE', `/api/students/${SX}/embeddings/${row?.id}`, admin);
  check('admin deletes that face → 200, gone', ad.s === 200 && (await faces(SX)) === 0, `${ad.s} ${JSON.stringify(ad.b)}`);
  const ab = await call('POST', `/api/unknowns/${UB}/enroll`, admin, { existing_student_id: SM });
  check("admin links teacher B's Unknown to any student → 200", ab.s === 200 && (await faces(SM)) === 1, `${ab.s}`);
} finally {
  for (const s of made.students) {
    await db.query('DELETE FROM attendance_logs WHERE student_id = ?', [s]);
    await db.query('DELETE FROM face_embeddings WHERE student_id = ?', [s]);
  }
  if (made.unknowns.length) await db.query(`DELETE FROM unknown_detections WHERE id IN (${made.unknowns.map(() => '?').join(',')})`, made.unknowns);
  for (const s of made.students) await db.query('DELETE FROM students WHERE id = ?', [s]);
  const [[left]] = await db.query("SELECT (SELECT COUNT(*) FROM students WHERE name LIKE '[FX] S34%') s, (SELECT COUNT(*) FROM unknown_detections WHERE clip_url = 'fx/s34.jpg') u");
  console.log(`cleanup: ${left.s} students, ${left.u} unknowns left`);
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
