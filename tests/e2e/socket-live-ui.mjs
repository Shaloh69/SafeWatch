// S-1 in the browser: both dashboards open their Socket.IO connection WITH the user's token (the API refuses one
// without it) and still get live events: an attendance mark shows its toast on the admin dashboard and on the owning
// teacher's portal; a mark in ANOTHER teacher's class never reaches this teacher. Live API + fixture DB (P1).
// Usage: node tests/e2e/socket-live-ui.mjs <outdir>     (env: API, ADMIN, TEACHER, DB_*)
import { chromium } from 'playwright';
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
const ADMIN = process.env.ADMIN || 'http://localhost:3100';
const TEACHER = process.env.TEACHER || 'http://localhost:3102';
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
if (process.env.DB_NAME !== 'safewatch_dev') throw new Error(`refusing DB ${process.env.DB_NAME}`);
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const login = async (role, email) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'password123' }) })).json());
const sched = async (email) => (await db.query(
  `SELECT s.id FROM schedules s JOIN teachers t ON t.id = s.teacher_id WHERE t.email = ? ORDER BY s.session_date DESC, s.id LIMIT 1`, [email]))[0][0].id;

const admin = await login('admin', 'admin@safewatch.local');
const teacher = await login('teacher', 'teacher@safewatch.local');
const schedMine = await sched('teacher@safewatch.local'), schedOther = await sched('rivera@fixture.safewatch.local');
const names = ['[FX] Live Mine', '[FX] Live Other'];
const ids = [];
for (const [i, n] of names.entries()) {
  const [r] = await db.query('INSERT INTO students (name, student_number, is_enrolled) VALUES (?, ?, 1)', [n, `FX-S1-L${i}`]);
  ids.push(r.insertId);
}
const mark = (studentId, scheduleId) => fetch(`${API}/api/attendance/manual`, { method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
  body: JSON.stringify({ student_id: studentId, schedule_id: scheduleId }) }).then((r) => r.status);

const browser = await chromium.launch({ channel: 'chrome' });
async function open(app, auth) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: auth.token, url: app }, { name: 'user', value: encodeURIComponent(JSON.stringify(auth.user)), url: app }]);
  const page = await ctx.newPage();
  const ws = [];
  page.on('websocket', (w) => ws.push(w.url()));
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${app}/dashboard`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);   // sockets connect after mount
  return { page, ws, errors };
}
try {
  const a = await open(ADMIN, admin), t = await open(TEACHER, teacher);
  check('both apps opened a Socket.IO websocket', a.ws.some((u) => u.includes('socket.io')) && t.ws.some((u) => u.includes('socket.io')), `${a.ws.length}/${t.ws.length}`);
  const s1 = await mark(ids[0], schedMine);
  const toastA = await a.page.getByText(`Attendance marked: ${names[0]}`).first().waitFor({ timeout: 6000 }).then(() => true, () => false);
  const toastT = await t.page.getByText(`Attendance marked: ${names[0]}`).first().waitFor({ timeout: 6000 }).then(() => true, () => false);
  check(`mark in the teacher's own class (${s1}) → live toast on the admin dashboard`, s1 === 201 && toastA);
  check('… and on the teacher portal (authenticated socket, own class)', toastT);
  await t.page.screenshot({ path: path.join(out, 'socket-live-teacher-toast.png') });
  const s2 = await mark(ids[1], schedOther);
  const otherA = await a.page.getByText(`Attendance marked: ${names[1]}`).first().waitFor({ timeout: 6000 }).then(() => true, () => false);
  await t.page.waitForTimeout(2000);
  const otherT = await t.page.getByText(names[1]).count();
  check(`mark in another teacher's class (${s2}) → admin toast`, s2 === 201 && otherA);
  check("… NOT on this teacher's portal (S-1 scope)", otherT === 0, `matches ${otherT}`);
  check('no page errors in either app', a.errors.length === 0 && t.errors.length === 0, [...a.errors, ...t.errors].join(' | '));
} finally {
  await browser.close();
  for (const id of ids) { await db.query('DELETE FROM attendance_logs WHERE student_id = ?', [id]); await db.query('DELETE FROM students WHERE id = ?', [id]); }
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
