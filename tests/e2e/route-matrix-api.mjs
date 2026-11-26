// S1.2 route matrix (S2.2's last box): EVERY APIserver route x 401 (no token, forged token) / 403 wrong role /
// 403 wrong teacher (S-3) / 400 malformed input / the happy path, on the live dev API + fixture DB (P1: [FX] rows
// only, made here and removed after). The route list is read from the routers themselves: a route without an entry
// here, or an entry for a route that no longer exists, FAILS the suite. A teacher-reachable route with an id must
// have an owner-403 case or a written reason (`scope`) why the listing is filtered instead.
// Usage: node tests/e2e/route-matrix-api.mjs     (MATRIX_DROP="GET /api/alerts" drops one entry: the coverage check
// must then fail; used once to see it fail.)
// Design (R-26): the "disposable Docker MySQL" in S1-test-harness predates R-30 (nothing on the laptop): this runs in
// run-all on gk against the dev API on vf, which reseeds safewatch_dev before and after every suite.
import { createRequire } from 'module';
import fs from 'fs';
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
const skipped = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info && !ok ? '  ' + info : ''}`); };

// ── 1. The routes, from the routers (mount points from src/index.js) ───────────────────────────────────────────────
function liveRoutes() {
  const src = fs.readFileSync(path.join(apiDir, 'src/index.js'), 'utf8');
  const vars = Object.fromEntries([...src.matchAll(/const\s+(\w+)\s*=\s*require\('\.\/routes\/(\w+)'\)/g)].map((m) => [m[1], m[2]]));
  const mounts = [...src.matchAll(/app\.use\(\s*'([^']+)'\s*,\s*(?:require\('\.\/routes\/(\w+)'\)|(\w+))\s*\)/g)]
    .map((m) => [m[1], m[2] || vars[m[3]]]).filter(([, f]) => f);
  const out = new Set(['GET /health']);
  for (const [base, file] of mounts) {
    const router = req(path.join(apiDir, 'src/routes', file));
    for (const layer of router.stack) {
      if (!layer.route) continue;
      for (const m of Object.keys(layer.route.methods)) out.add(`${m.toUpperCase()} ${base}${layer.route.path === '/' ? '' : layer.route.path}`);
    }
  }
  return out;
}

// ── 2. HTTP helpers ─────────────────────────────────────────────────────────────────────────────────────────────────
const login = async (role, email) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'password123' }) })).json()).token;
async function call(method, url, { token, body, headers = {}, form } = {}) {
  const h = { ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(`${API}${url}`, { method, headers: h, body: payload });
  const text = await r.text();
  let b = null; try { b = JSON.parse(text); } catch { b = text; }
  return { s: r.status, b };
}
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const jpeg = () => { const f = new FormData(); f.append('image', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'x.jpg'); return f; };
const vec = (k) => JSON.stringify(Array.from({ length: 512 }, (_, i) => +Math.sin(i * 0.37 + k).toFixed(6)));

// ── 3. Fixtures (looked up, plus throwaway [FX] RM rows) ────────────────────────────────────────────────────────────
const T = { admin: await login('admin', 'admin@safewatch.local'), teacher: await login('teacher', 'teacher@safewatch.local'),
  teacherB: await login('teacher', 'rivera@fixture.safewatch.local') };
const one = async (sql, p = []) => (await db.query(sql, p))[0][0];
const tA = (await one("SELECT id FROM teachers WHERE email = 'teacher@safewatch.local'")).id;
const tB = (await one("SELECT id FROM teachers WHERE email = 'rivera@fixture.safewatch.local'")).id;
const sched = async (t) => (await one('SELECT id FROM schedules WHERE teacher_id = ? ORDER BY session_date DESC, id LIMIT 1', [t])).id;
const made = { students: [], unknowns: [], cameras: [], schedules: [], subjects: [], teachers: [], requests: [], access: [] };
const C = { sA: await sched(tA), sB: await sched(tB), cam: (await one('SELECT id FROM cameras ORDER BY id LIMIT 1')).id,
  dept: (await one('SELECT id FROM departments ORDER BY id LIMIT 1')).id,
  stuB: (await one("SELECT id FROM students WHERE student_number = 'FX-2026-0009'")).id };
const evOf = async (t) => (await one('SELECT e.id FROM events e JOIN schedules sc ON sc.id = e.schedule_id WHERE sc.teacher_id = ? ORDER BY e.id LIMIT 1', [t]))?.id;
C.evA = await evOf(tA); C.evB = await evOf(tB);
C.alB = (await one("SELECT al.id FROM attendance_logs al JOIN schedules sc ON sc.id = al.schedule_id WHERE sc.teacher_id = ? AND al.source = 'camera' ORDER BY al.id LIMIT 1", [tB]))?.id;
const student = async (name, by) => { const [r] = await db.query('INSERT INTO students (name, student_number, enrolled_by, is_enrolled) VALUES (?, ?, ?, 1)', [name, `FX-RM-${made.students.length}-${Date.now() % 100000}`, by]); made.students.push(r.insertId); return r.insertId; };
const unknown = async (scheduleId, k) => { const [r] = await db.query("INSERT INTO unknown_detections (camera_id, schedule_id, clip_url, embedding, detected_at, status) VALUES (?, ?, 'fx/rm.jpg', ?, NOW(), 'pending')", [C.cam, scheduleId, vec(k)]); made.unknowns.push(r.insertId); return r.insertId; };
C.mine = await student('[FX] RM Mine', tA);
C.doomed = await student('[FX] RM Doomed', tA);   // DELETE /api/students/:id erases this one (2026-11-26)
C.uA1 = await unknown(C.sA, 1); C.uA2 = await unknown(C.sA, 2); C.uA3 = await unknown(C.sA, 3); C.uB = await unknown(C.sB, 4);
{ const [r] = await db.query("INSERT INTO face_embeddings (student_id, embedding, source_url, angle) VALUES (?, ?, 'fx/rm.jpg', 'front')", [C.mine, vec(9)]); C.emb = r.insertId; }
C.cropUrl = (await call('GET', `/api/students/${C.mine}`, { token: T.admin })).b?.thumbnail_url
  || (await call('GET', '/api/students', { token: T.admin })).b?.find?.((s) => s.thumbnail_url)?.thumbnail_url;
C.key = process.env.INTERNAL_API_KEY;
// two pending access requests of our own (approve / reject), so neither depends on the form's per-IP limiter or a reseed
for (const k of ['A', 'B']) {
  const [r] = await db.query("INSERT INTO access_requests (name, email, department_id, password_hash, created_at) VALUES (?, ?, ?, '$2a$10$fixturefixturefixturefixturefixturefixturefixtureFXrm', NOW())",
    [`[FX] RM Access ${k}`, `rm-${k.toLowerCase()}${Date.now() % 100000}@fixture.safewatch.local`, C.dept]);
  C[`access${k}`] = r.insertId;
}
const rmCode = `FXRM${Date.now() % 100000}`;

// ── 4. The matrix ───────────────────────────────────────────────────────────────────────────────────────────────────
// roles: 'public' | 'key' | 'token' (signed media/clip token) | array of JWT roles. Cases: { as, path, body, form,
// headers, expect (status or array) } with path/body optionally functions of C (filled as earlier cases run).
const BOTH = ['admin', 'teacher'];
const P = (s) => (typeof s === 'function' ? s(C) : s);
const M = [
  { r: 'GET /health', roles: 'public', happy: [{ path: '/health' }] },
  { r: 'POST /api/auth/admin/login', roles: 'public',
    bad: [{ path: '/api/auth/admin/login', body: {} }, { path: '/api/auth/admin/login', body: { email: 'admin@safewatch.local', password: 12345678 } }],
    happy: [{ path: '/api/auth/admin/login', body: { email: 'admin@safewatch.local', password: 'password123' } }] },
  { r: 'POST /api/auth/teacher/login', roles: 'public', bad: [{ path: '/api/auth/teacher/login', body: {} }],
    happy: [{ path: '/api/auth/teacher/login', body: { email: 'teacher@safewatch.local', password: 'password123' } }] },

  // students
  { r: 'GET /api/students', roles: BOTH, happy: [{ as: 'admin' }, { as: 'teacher' }], path: '/api/students',
    scope: "teacher: own students in full, others' a name-only directory (S-12, teacher-scope-api)" },
  { r: 'GET /api/students/:id', roles: BOTH, path: (c) => `/api/students/${c.mine}`, bad: [{ as: 'teacher', path: '/api/students/abc' }],
    happy: [{ as: 'teacher' }, { as: 'admin' }], scope: "another teacher's student = name-only 200 by design (S-12, Mark present); checked in teacher-scope-api" },
  { r: 'POST /api/students', roles: ['admin'], path: '/api/students', bad: [{ as: 'admin', body: { name: '   ' } }, { as: 'admin', body: { student_number: 'x'.repeat(51) } }],
    happy: [{ as: 'admin', body: { name: '[FX] RM Created', student_number: `FX-RMC-${Date.now() % 100000}` }, expect: [200, 201], save: (c, b) => made.students.push(b.id) }] },
  { r: 'PATCH /api/students/:id/name', roles: BOTH, path: (c) => `/api/students/${c.mine}/name`,
    bad: [{ as: 'teacher', body: { name: '' } }, { as: 'teacher', path: '/api/students/abc/name', body: { name: 'x' } }],
    owner: [{ path: (c) => `/api/students/${c.stuB}/name`, body: { name: '[FX] RM Hijack' } }],
    happy: [{ as: 'teacher', body: { name: '[FX] RM Mine 2' } }] },
  { r: 'POST /api/students/:id/enroll-face', roles: BOTH, path: (c) => `/api/students/${c.mine}/enroll-face`,
    bad: [{ as: 'teacher', form: 'none' }, { as: 'teacher', path: '/api/students/abc/enroll-face', form: 'jpeg' }],
    owner: [{ path: (c) => `/api/students/${c.stuB}/enroll-face`, form: 'jpeg' }],
    // the dev stack runs without the AI server: own student + an image reaches it and gets "service offline"
    happy: [{ as: 'teacher', form: 'jpeg', expect: [200, 400, 503], note: 'AI server off in dev: 503' }] },
  { r: 'GET /api/students/:id/enrollment-status', roles: BOTH, path: (c) => `/api/students/${c.mine}/enrollment-status`,
    bad: [{ as: 'teacher', path: '/api/students/abc/enrollment-status' }], owner: [{ path: (c) => `/api/students/${c.stuB}/enrollment-status` }],
    happy: [{ as: 'teacher', expect: [200, 503] }] },
  { r: 'GET /api/students/:id/embeddings', roles: ['admin'], path: (c) => `/api/students/${c.mine}/embeddings`,
    bad: [{ as: 'admin', path: '/api/students/abc/embeddings' }], happy: [{ as: 'admin' }] },
  { r: 'DELETE /api/students/:id/embeddings/:embeddingId', roles: ['admin'], path: (c) => `/api/students/${c.mine}/embeddings/${c.emb}`,
    bad: [{ as: 'admin', path: '/api/students/1/embeddings/x' }], happy: [{ as: 'admin' }] },
  // owner 2026-11-26: teachers delete their OWN students directly; another teacher's student is refused
  { r: 'DELETE /api/students/:id', roles: BOTH, path: (c) => `/api/students/${c.doomed}`,
    bad: [{ as: 'teacher', path: '/api/students/abc' }], owner: [{ path: (c) => `/api/students/${c.stuB}` }],
    happy: [{ as: 'teacher' }] },

  // attendance
  { r: 'GET /api/attendance', roles: BOTH, path: '/api/attendance', bad: [{ as: 'teacher', path: '/api/attendance?schedule_id=abc' }],
    happy: [{ as: 'teacher' }, { as: 'admin' }], scope: "teacher rows filtered to their own schedules (S-3)" },
  { r: 'GET /api/attendance/export', roles: BOTH, path: (c) => `/api/attendance/export?schedule_id=${c.sA}`,
    bad: [{ as: 'teacher', path: '/api/attendance/export' }], owner: [{ path: (c) => `/api/attendance/export?schedule_id=${c.sB}` }],
    happy: [{ as: 'teacher' }] },
  { r: 'GET /api/attendance/summary/:schedule_id', roles: BOTH, path: (c) => `/api/attendance/summary/${c.sA}`,
    bad: [{ as: 'teacher', path: '/api/attendance/summary/abc' }], owner: [{ path: (c) => `/api/attendance/summary/${c.sB}` }],
    happy: [{ as: 'teacher' }] },
  { r: 'POST /api/attendance/manual', roles: BOTH, path: '/api/attendance/manual',
    bad: [{ as: 'teacher', body: {} }, { as: 'teacher', body: { student_id: 'x', schedule_id: 1 } }],
    owner: [{ body: (c) => ({ student_id: c.mine, schedule_id: c.sB }) }],
    happy: [{ as: 'teacher', body: (c) => ({ student_id: c.mine, schedule_id: c.sA }), expect: [200, 201],
      save: async (c) => { c.manual = (await one("SELECT id FROM attendance_logs WHERE student_id = ? AND source = 'manual' ORDER BY id DESC LIMIT 1", [c.mine]))?.id; } }] },
  { r: 'DELETE /api/attendance/:id', roles: ['admin'], path: (c) => `/api/attendance/${c.manual}`,
    bad: [{ as: 'admin', path: '/api/attendance/abc' }], happy: [{ as: 'admin' }] },

  // cameras
  { r: 'GET /api/cameras', roles: BOTH, path: '/api/cameras', happy: [{ as: 'teacher' }, { as: 'admin' }] },
  { r: 'GET /api/cameras/health', roles: ['admin'], path: `/api/cameras/health?from=${today}&to=${today}`,
    bad: [{ as: 'admin', path: '/api/cameras/health' }, { as: 'admin', path: `/api/cameras/health?from=${today}&to=2001-01-01` }], happy: [{ as: 'admin' }] },
  { r: 'POST /api/cameras', roles: ['admin'], path: '/api/cameras', bad: [{ as: 'admin', body: {} }, { as: 'admin', body: { name: 'x', location: 'y', stream_url: 'not a url' } }],
    happy: [{ as: 'admin', body: { name: '[FX] RM Cam', location: 'RM' }, expect: 201, save: (c, b) => { c.newCam = b.id; made.cameras.push(b.id); } }] },
  { r: 'PUT /api/cameras/:id/status', roles: ['admin'], path: (c) => `/api/cameras/${c.newCam}/status`,
    bad: [{ as: 'admin', body: { status: 'melting' } }], happy: [{ as: 'admin', body: { status: 'offline' } }] },
  { r: 'PUT /api/cameras/:id/region', roles: ['admin'], path: (c) => `/api/cameras/${c.newCam}/region`,
    bad: [{ as: 'admin', body: { region: 'nonsense' } }], happy: [{ as: 'admin', body: { region: null } }] },
  { r: 'DELETE /api/cameras/:id', roles: ['admin'], path: (c) => `/api/cameras/${c.newCam}`,
    bad: [{ as: 'admin', path: '/api/cameras/abc' }], happy: [{ as: 'admin', save: () => made.cameras.pop() }] },

  // events
  { r: 'GET /api/events', roles: BOTH, path: '/api/events', bad: [{ as: 'teacher', path: '/api/events?schedule_id=abc' }],
    happy: [{ as: 'teacher' }, { as: 'admin' }], scope: 'teacher rows filtered to their own classes (S-3, events-api)' },
  { r: 'GET /api/events/summary', roles: BOTH, path: '/api/events/summary', happy: [{ as: 'teacher' }, { as: 'admin' }] },
  { r: 'GET /api/events/hourly', roles: BOTH, path: `/api/events/hourly?date=${today}`, bad: [{ as: 'teacher', path: '/api/events/hourly?date=today' }],
    happy: [{ as: 'teacher' }, { as: 'admin' }] },
  { r: 'GET /api/events/:id', roles: BOTH, path: (c) => `/api/events/${c.evA}`, bad: [{ as: 'teacher', path: '/api/events/abc' }],
    owner: [{ path: (c) => `/api/events/${c.evB}` }],
    happy: [{ as: 'teacher', save: (c, b) => { c.clip = b.clip_url; } }] },
  { r: 'GET /api/events/:id/clip', roles: 'token', path: (c) => c.clip,
    unauth: [{ path: (c) => `/api/events/${c.evA}/clip?token=forged.token.value`, expect: 401 }],
    owner: [{ path: (c) => `/api/events/${c.evB}/clip?${c.clip.split('?')[1]}`, note: "a token for another clip" }],
    bad: [{ path: (c) => `/api/events/${c.evA}/clip` }], happy: [{ expect: [200, 206, 404], note: '404 = fixture clip file not on this host' }] },

  // internal relay (machine key)
  { r: 'POST /api/internal/events', roles: 'key', path: '/api/internal/events',
    unauth: [{ body: { event: 'unknown:detected', payload: {} }, expect: 401 },
      { headers: { 'x-internal-key': 'wrong-key' }, body: { event: 'unknown:detected', payload: {} }, expect: 401 }],
    // needsKey: the dev machine key lives on vf only (the gk runner never gets it): SKIP there, run the matrix on vf too
    bad: [{ needsKey: true, headers: (c) => ({ 'x-internal-key': c.key }), body: { event: 'safety:unsupervised_alert', payload: {} } }],
    happy: [{ needsKey: true, headers: (c) => ({ 'x-internal-key': c.key }), body: (c) => ({ event: 'unknown:detected', payload: { unknown_detection_id: c.uA3, camera_id: c.cam, schedule_id: c.sA, clip_url: null, detected_at: new Date().toISOString() } }) }] },

  // media (signed crop token)
  { r: 'GET /api/media/crop/:token', roles: 'token', path: (c) => c.cropUrl,
    unauth: [{ path: '/api/media/crop/forged.token.value', expect: 401 }], happy: [{ expect: [200, 404], note: '404 = fixture crop file not on this host' }] },

  // raw footage (owner 2026-11-18): a class's recorded segments; the video itself is token-only like a clip
  { r: 'GET /api/recordings', roles: BOTH, path: (c) => `/api/recordings?schedule_id=${c.sA}`,
    bad: [{ as: 'teacher', path: '/api/recordings?schedule_id=abc' }, { as: 'admin', path: '/api/recordings' }],
    owner: [{ path: (c) => `/api/recordings?schedule_id=${c.sB}` }], happy: [{ as: 'teacher' }, { as: 'admin' }] },
  { r: 'GET /api/recordings/:id/video', roles: 'token', path: '/api/recordings/1/video?token=forged.token.value',
    unauth: [{ path: '/api/recordings/1/video?token=forged.token.value', expect: 401 }],
    bad: [{ path: '/api/recordings/abc/video?token=x' }, { path: '/api/recordings/1/video' }],
    happy: [{ path: '/api/recordings/1/video?token=forged.token.value', expect: [401], note: 'a real token needs a recorded segment: recordings-api covers 200/206' }] },

  // live view (owner 2026-11-17, R-14 amended): HLS through the API, teacher = own class camera inside its window
  { r: 'GET /api/live/cameras', roles: BOTH, path: '/api/live/cameras', happy: [{ as: 'teacher' }, { as: 'admin' }],
    scope: "teacher sees only cameras of their own class in its window" },
  { r: 'GET /api/live/:id/:file', roles: BOTH, path: (c) => `/api/live/${c.cam}/index.m3u8`,
    bad: [{ as: 'admin', path: '/api/live/abc/index.m3u8' }, { as: 'admin', path: (c) => `/api/live/${c.cam}/.hidden` }],
    owner: [{ path: '/api/live/999999/index.m3u8', note: 'no class of this teacher on that camera now' }],
    happy: [{ as: 'admin', expect: [200, 404, 503], note: '503 = no live HLS configured on this API, 404 = not publishing' }] },

  // requests (teacher -> admin)
  { r: 'GET /api/requests', roles: BOTH, path: '/api/requests', bad: [{ as: 'teacher', path: '/api/requests?status=maybe' }],
    happy: [{ as: 'teacher' }, { as: 'admin' }], scope: "teacher sees only their own requests" },
  { r: 'POST /api/requests', roles: ['teacher'], path: '/api/requests',
    bad: [{ as: 'teacher', body: { type: 'nope' } }, { as: 'teacher', body: { type: 'delete_attendance' } }],
    owner: [{ body: (c) => ({ type: 'delete_attendance', target_id: c.alB }) }],
    happy: [{ as: 'teacher', body: { type: 'add_subject', payload: { department_id: 1, code: `${rmCode}A`, title: '[FX] RM Subject A', edp_code: `${rmCode}A` } }, expect: [200, 201], save: (c, b) => { c.reqA = b.id; made.requests.push(b.id); } },
      { as: 'teacher', body: { type: 'add_subject', payload: { department_id: 1, code: `${rmCode}B`, title: '[FX] RM Subject B', edp_code: `${rmCode}B` } }, expect: [200, 201], save: (c, b) => { c.reqB = b.id; made.requests.push(b.id); } }] },
  { r: 'POST /api/requests/:id/approve', roles: ['admin'], path: (c) => `/api/requests/${c.reqA}/approve`,
    bad: [{ as: 'admin', path: '/api/requests/abc/approve' }], happy: [{ as: 'admin', body: {} }] },
  { r: 'POST /api/requests/:id/reject', roles: ['admin'], path: (c) => `/api/requests/${c.reqB}/reject`,
    bad: [{ as: 'admin', path: '/api/requests/abc/reject' }], happy: [{ as: 'admin', body: { note: 'matrix' } }] },

  // schedules
  { r: 'GET /api/schedules', roles: BOTH, path: '/api/schedules', happy: [{ as: 'teacher' }, { as: 'admin' }] },
  { r: 'GET /api/schedules/:id', roles: BOTH, path: (c) => `/api/schedules/${c.sA}`, bad: [{ as: 'teacher', path: '/api/schedules/abc' }],
    owner: [{ path: (c) => `/api/schedules/${c.sB}` }], happy: [{ as: 'teacher' }] },
  { r: 'POST /api/schedules', roles: ['admin'], path: '/api/schedules',
    bad: [{ as: 'admin', body: {} }, { as: 'admin', body: (c) => ({ teacher_id: tA, class_name: 'x', session_date: '2027-01-15', start_time: '7am', end_time: '09:00', camera_ids: [c.cam] }) }],
    happy: [{ as: 'admin', body: (c) => ({ teacher_id: tA, class_name: '[FX] RM Class', session_date: '2027-01-15', start_time: '07:30', end_time: '09:00', camera_ids: [c.cam] }), expect: 201,
      save: (c, b) => { c.newSched = b.id; made.schedules.push(b.id); } }] },
  // R-1 class list (roster-api has the full set: placeholders, later sessions, copy on create, summary)
  { r: 'PUT /api/schedules/:id/students', roles: ['admin'], path: (c) => `/api/schedules/${c.newSched}/students`,
    bad: [{ as: 'admin', body: {} }, { as: 'admin', body: { student_ids: ['x'] } }, { as: 'admin', path: '/api/schedules/abc/students', body: { student_ids: [] } }],
    happy: [{ as: 'admin', body: (c) => ({ student_ids: [c.mine] }) }] },
  { r: 'GET /api/schedules/:id/students', roles: BOTH, path: (c) => `/api/schedules/${c.newSched}/students`,
    bad: [{ as: 'teacher', path: '/api/schedules/abc/students' }], owner: [{ path: (c) => `/api/schedules/${c.sB}/students` }],
    happy: [{ as: 'teacher' }, { as: 'admin' }] },
  { r: 'DELETE /api/schedules/:id', roles: ['admin'], path: (c) => `/api/schedules/${c.newSched}`,
    bad: [{ as: 'admin', path: '/api/schedules/abc' }], happy: [{ as: 'admin', save: () => made.schedules.pop() }] },

  // subjects
  { r: 'GET /api/subjects/departments', roles: BOTH, path: '/api/subjects/departments', happy: [{ as: 'teacher' }, { as: 'admin' }] },
  { r: 'GET /api/subjects', roles: BOTH, path: '/api/subjects', happy: [{ as: 'teacher' }, { as: 'admin' }] },
  { r: 'POST /api/subjects', roles: ['admin'], path: '/api/subjects', bad: [{ as: 'admin', body: {} }],
    happy: [{ as: 'admin', body: (c) => ({ department_id: c.dept, code: `${rmCode}C`, title: '[FX] RM Subject C', edp_code: `${rmCode}C` }), expect: 201 }] },

  // semesters (R-2, 2026-11-26): everyone reads (the schedule form), the admin writes
  { r: 'GET /api/semesters', roles: BOTH, path: '/api/semesters', happy: [{ as: 'teacher' }, { as: 'admin' }] },
  { r: 'POST /api/semesters', roles: ['admin'], path: '/api/semesters', bad: [{ as: 'admin', body: {} }],
    happy: [{ as: 'admin', body: { name: '[FX] RM Semester', start_date: '2040-08-01', end_date: '2040-12-20' }, expect: 201, save: (c, b) => { c.sem = b.id; } }] },
  { r: 'PATCH /api/semesters/:id', roles: ['admin'], path: (c) => `/api/semesters/${c.sem}`, bad: [{ as: 'admin', path: '/api/semesters/abc', body: {} }],
    happy: [{ as: 'admin', body: { name: '[FX] RM Semester 2', start_date: '2040-08-01', end_date: '2040-12-21' } }] },
  { r: 'DELETE /api/semesters/:id', roles: ['admin'], path: (c) => `/api/semesters/${c.sem}`, bad: [{ as: 'admin', path: '/api/semesters/abc' }],
    happy: [{ as: 'admin' }] },

  { r: 'GET /api/system/detection', roles: ['admin'], path: '/api/system/detection', happy: [{ as: 'admin' }] },

  // teachers
  { r: 'GET /api/teachers', roles: ['admin'], path: '/api/teachers', happy: [{ as: 'admin' }] },
  { r: 'POST /api/teachers', roles: ['admin'], path: '/api/teachers',
    bad: [{ as: 'admin', body: {} }, { as: 'admin', body: { name: 'x', email: 'not-an-email', password: 'password123' } }, { as: 'admin', body: { name: 'x', email: 'a@b.co', password: 'short' } }],
    happy: [{ as: 'admin', body: { name: '[FX] RM Teacher', email: `rm${Date.now() % 100000}@fixture.safewatch.local`, password: 'password123' }, expect: 201,
      save: (c, b) => { c.newTeacher = b.id; made.teachers.push(b.id); } }] },
  { r: 'DELETE /api/teachers/:id', roles: ['admin'], path: (c) => `/api/teachers/${c.newTeacher}`,
    bad: [{ as: 'admin', path: '/api/teachers/abc' }], happy: [{ as: 'admin', save: () => made.teachers.pop() }] },

  // unknowns
  { r: 'GET /api/unknowns', roles: BOTH, path: '/api/unknowns', happy: [{ as: 'teacher' }, { as: 'admin' }],
    scope: 'teacher sees Unknowns of their own classes or of no class (S-3)' },
  { r: 'POST /api/unknowns/:id/enroll', roles: BOTH, path: (c) => `/api/unknowns/${c.uA1}/enroll`,
    bad: [{ as: 'teacher', path: '/api/unknowns/abc/enroll', body: { name: 'x' } }, { as: 'teacher', body: { existing_student_id: 'x' } }],
    owner: [{ path: (c) => `/api/unknowns/${c.uB}/enroll`, body: { name: '[FX] RM Hijack' } }],
    happy: [{ as: 'teacher', body: { name: '[FX] RM Named' }, save: (c, b) => b?.student_id && made.students.push(b.student_id) }] },
  { r: 'POST /api/unknowns/:id/dismiss', roles: ['admin'], path: (c) => `/api/unknowns/${c.uA2}/dismiss`,
    bad: [{ as: 'admin', path: '/api/unknowns/abc/dismiss' }], happy: [{ as: 'admin' }] },
  { r: 'POST /api/unknowns/:id/instructor', roles: BOTH, path: (c) => `/api/unknowns/${c.uA3}/instructor`,
    bad: [{ as: 'teacher', path: '/api/unknowns/abc/instructor' }], owner: [{ path: (c) => `/api/unknowns/${c.uB}/instructor` }],
    happy: [{ as: 'teacher' }] },

  { r: 'GET /api/alerts', roles: ['admin'], path: '/api/alerts', happy: [{ as: 'admin' }] },
  { r: 'GET /api/analytics', roles: BOTH, path: `/api/analytics?from=${today}&to=${today}`,
    bad: [{ as: 'teacher', path: '/api/analytics' }, { as: 'teacher', path: `/api/analytics?from=${today}&to=2001-01-01` }],
    owner: [{ path: `/api/analytics?from=${today}&to=${today}&class=${encodeURIComponent(`${tB}|Some class`)}` }],
    happy: [{ as: 'teacher' }, { as: 'admin' }] },

  // access requests (public form, admin queue)
  { r: 'GET /api/access-requests/departments', roles: 'public', happy: [{ path: '/api/access-requests/departments' }] },
  { r: 'POST /api/access-requests', roles: 'public', path: '/api/access-requests',
    bad: [{ body: {} }, { body: { name: 'RM Person', email: 'bad', password: 'password123' } }],
    happy: [{ body: { name: '[FX] RM Person', email: `rm-${Date.now() % 100000}@fixture.safewatch.local`, password: 'password123' }, expect: 202 }] },
  { r: 'GET /api/access-requests', roles: ['admin'], path: '/api/access-requests', bad: [{ as: 'admin', path: '/api/access-requests?status=maybe' }],
    happy: [{ as: 'admin' }] },
  { r: 'POST /api/access-requests/:id/approve', roles: ['admin'], path: (c) => `/api/access-requests/${c.accessA}/approve`,
    bad: [{ as: 'admin', path: '/api/access-requests/abc/approve' }], happy: [{ as: 'admin', body: {} }] },
  { r: 'POST /api/access-requests/:id/reject', roles: ['admin'], path: (c) => `/api/access-requests/${c.accessB}/reject`,
    bad: [{ as: 'admin', path: '/api/access-requests/abc/reject' }], happy: [{ as: 'admin', body: { note: 'matrix' } }] },
];

// ── 5. Coverage and completeness ────────────────────────────────────────────────────────────────────────────────────
const drop = process.env.MATRIX_DROP || '';
const matrix = M.filter((e) => e.r !== drop);
const live = liveRoutes();
const keys = new Set(matrix.map((e) => e.r));
const missing = [...live].filter((r) => !keys.has(r));
const stale = [...keys].filter((r) => !live.has(r));
check(`coverage: every one of the ${live.size} live routes has a matrix entry`, missing.length === 0, `missing: ${missing.join(' | ')}`);
check('coverage: no matrix entry for a route that no longer exists', stale.length === 0, `stale: ${stale.join(' | ')}`);
const incomplete = matrix.filter((e) => Array.isArray(e.roles) && e.roles.includes('teacher') && e.r.includes(':') && !e.owner && !e.scope).map((e) => e.r);
check('completeness: every teacher route with an id has an owner-403 case or a scope reason', incomplete.length === 0, incomplete.join(' | '));

// ── 6. Run ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const statusOk = (s, exp) => (Array.isArray(exp) ? exp.includes(s) : s === exp);
const FORGED = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6MSwicm9sZSI6ImFkbWluIn0.Zm9yZ2Vk';
async function run(e, kase, kind, dflt) {
  const method = e.r.split(' ')[0];
  const url = P(kase.path ?? e.path);
  const body = P(kase.body);
  const headers = P(kase.headers) || {};
  const form = kase.form === 'jpeg' ? jpeg() : kase.form === 'none' ? new FormData() : undefined;
  const token = kase.token !== undefined ? kase.token : kase.as ? T[kase.as] : undefined;
  if (!url) { check(`${e.r}  ${kind}`, false, 'no fixture for this case (url empty)'); return null; }
  if (kase.needsKey && !C.key) { skipped.push(`${e.r} ${kind}`); console.log(`SKIP  ${e.r}  ${kind}  (no INTERNAL_API_KEY on this runner: run this suite on the API host)`); return null; }
  const r = await call(method, url, { token, body, headers, form });
  const exp = kase.expect ?? dflt;
  check(`${e.r}  ${kind}${kase.as ? ` (${kase.as})` : ''} -> ${Array.isArray(exp) ? exp.join('/') : exp}${kase.note ? `  [${kase.note}]` : ''}`,
    statusOk(r.s, exp), `got ${r.s} ${typeof r.b === 'string' ? r.b.slice(0, 120) : JSON.stringify(r.b)?.slice(0, 160)}`);
  return r;
}

try {
  for (const e of matrix) {
    if (Array.isArray(e.roles)) {
      await run(e, { token: null }, '401 no token', 401);
      await run(e, { token: FORGED }, '401 forged token', 401);
      for (const role of ['admin', 'teacher'].filter((x) => !e.roles.includes(x))) await run(e, { as: role, body: e.r.startsWith('GET') ? undefined : {} }, '403 wrong role', 403);
    }
    for (const k of e.unauth || []) await run(e, k, '401', 401);
    for (const k of e.owner || []) await run(e, { as: e.roles === 'token' ? undefined : 'teacher', ...k }, '403 wrong teacher', 403);
    for (const k of e.bad || []) await run(e, k, '400 malformed', 400);
    for (const k of e.happy || []) {
      const r = await run(e, k, 'happy', 200);
      if (r && k.save && r.s < 300) await k.save(C, r.b);
    }
  }
} finally {
  const ids = (a) => (a.length ? a : [0]);
  await db.query(`DELETE FROM attendance_logs WHERE student_id IN (${ids(made.students).join(',')})`);
  await db.query(`DELETE FROM face_embeddings WHERE student_id IN (${ids(made.students).join(',')})`);
  await db.query(`DELETE FROM unknown_detections WHERE id IN (${ids(made.unknowns).join(',')}) OR clip_url = 'fx/rm.jpg'`);
  await db.query(`DELETE FROM students WHERE id IN (${ids(made.students).join(',')}) OR name LIKE '[FX] RM%'`);
  await db.query(`DELETE FROM schedules WHERE class_name = '[FX] RM Class'`);
  await db.query(`DELETE FROM cameras WHERE name = '[FX] RM Cam'`);
  await db.query(`DELETE FROM admin_requests WHERE id IN (${ids(made.requests).join(',')})`).catch(() => {});
  await db.query(`DELETE FROM subjects WHERE code LIKE ?`, [`${rmCode}%`]).catch(() => {});
  await db.query(`DELETE FROM teachers WHERE (name LIKE '[FX] RM%') AND email LIKE '%@fixture.safewatch.local'`).catch(() => {});
  await db.query(`DELETE FROM access_requests WHERE email LIKE 'rm-%@fixture.safewatch.local'`).catch(() => {});
  const [[left]] = await db.query("SELECT (SELECT COUNT(*) FROM students WHERE name LIKE '[FX] RM%') s, (SELECT COUNT(*) FROM cameras WHERE name = '[FX] RM Cam') c, (SELECT COUNT(*) FROM schedules WHERE class_name = '[FX] RM Class') sc");
  console.log(`cleanup: ${left.s} students, ${left.c} cameras, ${left.sc} schedules left`);
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed${skipped.length ? `, ${skipped.length} SKIPPED (not passed): ${skipped.join(' | ')}` : ''}${failed ? '' : '  ALL PASS'}`);
process.exit(failed ? 1 : 0);   // the routers required above hold timers (rate limiters): exit explicitly
