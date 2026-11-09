// D-29 a: the dashboard "Violations" tile counts WALK-BYS lacking PPE from the events (Unknown and faceless walkers
// included, D-7), scoped like the API (teacher = own classes). Live API + fixture DB (P1). Adds one temporary FACELESS
// lacking-PPE event to one of teacher@'s classes today and removes it in finally.
// Usage: node tests/e2e/dashboard-violations.mjs <outdir>     (env: API, ADMIN, TEACHER, DB_*)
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
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const login = async (role) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json());
const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const [[t]] = await db.query("SELECT id FROM teachers WHERE email = 'teacher@safewatch.local'");
const sqlCount = async (teacherId) => Number((await db.query(`SELECT COUNT(*) n FROM events e JOIN schedules s ON s.id = e.schedule_id
  WHERE s.session_date = ? AND e.ppe_status = 'NON_COMPLIANT'${teacherId ? ' AND s.teacher_id = ?' : ''}`, teacherId ? [today, teacherId] : [today]))[0][0].n);
const [[cls]] = await db.query('SELECT id, camera_ids, start_time FROM schedules WHERE session_date = ? AND teacher_id = ? ORDER BY start_time LIMIT 1', [today, t.id]);
const browser = await chromium.launch({ channel: 'chrome' });
let evId = null;

async function tile(app, auth, shot) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: 'token', value: auth.token, url: app }, { name: 'user', value: encodeURIComponent(JSON.stringify(auth.user)), url: app }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 120)));
  await page.goto(`${app}/dashboard`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  const link = page.locator('a', { hasText: 'Violations' }).first();
  await link.waitFor({ timeout: 20000 });
  await page.waitForTimeout(600);
  const v = Number((await link.locator('span.tabular-nums').first().innerText()).trim());
  const text = await link.innerText();
  if (shot) await page.screenshot({ path: path.join(out, shot) });
  await ctx.close();
  return { v, text, errors };
}

try {
  check('fixture: teacher@ has a class today', !!cls);
  const admin = await login('admin'), teacher = await login('teacher');
  for (const [name, app, auth, tid] of [['admin', ADMIN, admin, null], ['teacher', TEACHER, teacher, t.id]]) {
    const want = await sqlCount(tid);
    const got = await tile(app, auth);
    check(`[${name}] Violations tile = SQL walk-bys lacking PPE today (${want})`, got.v === want, `${got.v} | ${got.text.replace(/\n/g, ' ')}`);
    check(`[${name}] no page errors`, got.errors.length === 0, got.errors.join(' ; '));
  }
  // a faceless walker lacking PPE (no attendance row, no Unknown): only events know about it
  const cam = (typeof cls.camera_ids === 'string' ? JSON.parse(cls.camera_ids) : cls.camera_ids)[0];
  const at = `${today} ${cls.start_time}`;
  const [r] = await db.query(`INSERT INTO events (event_key, camera_id, schedule_id, ppe_status, violations, started_at, ended_at, clip_path, clip_offset_ms, boxes_path)
    VALUES (?, ?, ?, 'NON_COMPLIANT', ?, ?, ?, 'events/none.mp4', 0, 'events/none.json')`, [`d29a-fixture:${Date.now()}`, cam, cls.id, JSON.stringify(['steel_toe_improper']), at, at]);
  evId = r.insertId;
  for (const [name, app, auth, tid] of [['admin', ADMIN, admin, null], ['teacher', TEACHER, teacher, t.id]]) {
    const want = await sqlCount(tid);
    const got = await tile(app, auth, `${name}-dashboard-violations.png`);
    check(`[${name}] + faceless lacking-PPE walk-by → tile ${want} (includes it)`, got.v === want, `${got.v} | ${got.text.replace(/\n/g, ' ')}`);
    check(`[${name}] foot says some were not identified`, /not identified/.test(got.text), got.text.replace(/\n/g, ' '));
  }
} finally {
  if (evId) await db.query('DELETE FROM events WHERE id = ?', [evId]);
  await browser.close();
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${failed ? 'FAILED' : 'ALL PASS'} (${results.length - failed}/${results.length})`);
process.exit(failed ? 1 : 0);
