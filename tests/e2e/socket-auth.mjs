// S-1: Socket.IO used to accept anyone and broadcast every event (students' names on attendance:marked) to every
// socket, including whoever has the public teacher tunnel URL. Now: the handshake must carry a valid JWT, admins get
// every event, a teacher only the events of their own classes. Live APIserver + fixture DB (P1).
// Usage: node tests/e2e/socket-auth.mjs
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '../../server/APIserver');
const req = createRequire(path.join(apiDir, 'package.json'));
req('dotenv').config({ path: path.join(apiDir, '.env') });
const { io } = createRequire(path.resolve(here, '../../client/adminConsole/package.json'))('socket.io-client');
const mysql = req('mysql2/promise');
const API = process.env.API || 'http://localhost:3001';
if (process.env.DB_NAME !== 'safewatch_dev') { console.error('refusing: DB_NAME must be safewatch_dev'); process.exit(2); }
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const login = async (role, email) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'password123' }) })).json()).token;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Resolves 'connected' or 'refused: <reason>' within 5 s.
function connect(token) {
  return new Promise((resolve) => {
    const s = io(API, { transports: ['websocket'], reconnection: false, timeout: 5000, ...(token !== undefined ? { auth: { token } } : {}) });
    const got = [];
    s.onAny((ev, payload) => got.push({ ev, payload }));
    s.on('connect', () => resolve({ s, got, state: 'connected' }));
    s.on('connect_error', (e) => resolve({ s, got, state: `refused: ${e.message}` }));
  });
}

const admin = await login('admin', 'admin@safewatch.local');
const tA = await login('teacher', 'teacher@safewatch.local');
const tB = await login('teacher', 'rivera@fixture.safewatch.local');
const sched = async (email) => (await db.query(
  `SELECT s.id FROM schedules s JOIN teachers t ON t.id = s.teacher_id WHERE t.email = ? ORDER BY s.session_date DESC, s.id LIMIT 1`, [email]))[0][0].id;
const schedA = await sched('teacher@safewatch.local'), schedB = await sched('rivera@fixture.safewatch.local');
const [st] = await db.query("INSERT INTO students (name, student_number, is_enrolled) VALUES ('[FX] Socket Probe', 'FX-S1-1', 1)");
const sockets = [];
try {
  const none = await connect(undefined); sockets.push(none.s);
  check('no token → refused', none.state.startsWith('refused'), none.state);
  const bad = await connect('not-a-jwt'); sockets.push(bad.s);
  check('garbage token → refused', bad.state.startsWith('refused'), bad.state);

  const [a, ta, tb] = [await connect(admin), await connect(tA), await connect(tB)];
  sockets.push(a.s, ta.s, tb.s);
  check('admin, teacher A, teacher B connect with their tokens', [a, ta, tb].every((c) => c.state === 'connected'), [a, ta, tb].map((c) => c.state).join(' / '));

  const mark = async (scheduleId) => fetch(`${API}/api/attendance/manual`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin}` },
    body: JSON.stringify({ student_id: st.insertId, schedule_id: scheduleId }) }).then((r) => r.status);
  const s1 = await mark(schedA); await sleep(800);
  const seen = (c, sid) => c.got.some((g) => g.ev === 'attendance:marked' && g.payload?.schedule_id === sid && g.payload?.student_id === st.insertId);
  check(`mark in teacher A's class (${s1}) → admin + A get it`, s1 === 201 && seen(a, schedA) && seen(ta, schedA));
  check("… teacher B does NOT get it (another teacher's class + a student's name)", !seen(tb, schedA), JSON.stringify(tb.got.map((g) => g.ev)));
  check('… the unauthenticated socket got nothing', none.got.length === 0);

  const s2 = await mark(schedB); await sleep(800);
  check(`mark in teacher B's class (${s2}) → B gets it, A does not`, s2 === 201 && seen(tb, schedB) && !seen(ta, schedB) && seen(a, schedB));
} finally {
  for (const s of sockets) s?.close();
  await db.query('DELETE FROM attendance_logs WHERE student_id = ?', [st.insertId]);
  await db.query('DELETE FROM students WHERE id = ?', [st.insertId]);
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
