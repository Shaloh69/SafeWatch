// Raw footage panel (owner 2026-11-18) in Chrome against the LIVE dev API: a fixture processing_jobs row (pointing at
// a SYNTHETIC test-pattern recording in the dev recorder's folder, REC_FIXTURE) on one of teacher A's PAST classes;
// the panel lists it, Play streams it through the signed link and the video PLAYS (currentTime advances). Admin in
// both themes, the owning teacher at 390. The row is removed after. Usage: node tests/e2e/raw-footage-ui.mjs <outdir>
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
const FIX = process.env.REC_FIXTURE;
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
if (process.env.DB_NAME !== 'safewatch_dev') throw new Error(`refusing DB ${process.env.DB_NAME}`);
if (!FIX) { console.log('SKIP  REC_FIXTURE not set (needs a synthetic dev recording)'); process.exit(0); }
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, dateStrings: true });
const login = async (role, email) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'password123' }) })).json());
const admin = await login('admin', 'admin@safewatch.local');
const teacher = await login('teacher', 'teacher@safewatch.local');

// a PAST class of teacher A (the Replays class list shows started classes only)
const [[cls]] = await db.query(
  `SELECT s.id, s.camera_ids, s.session_date FROM schedules s JOIN teachers t ON t.id = s.teacher_id
    WHERE t.email = 'teacher@safewatch.local' AND s.session_date < CURDATE() ORDER BY s.session_date DESC LIMIT 1`);
const camIds = typeof cls.camera_ids === 'string' ? JSON.parse(cls.camera_ids) : cls.camera_ids;
const [ins] = await db.query(
  `INSERT INTO processing_jobs (segment_path, camera_id, schedule_id, segment_start, segment_end, state, events_written, enqueued_at)
   VALUES (?, ?, ?, ?, ?, 'done', 0, NOW())`, [FIX, Number(camIds[0]), cls.id, `${cls.session_date} 07:41:00`, `${cls.session_date} 07:46:00`]);
const jobId = ins.insertId;
const browser = await chromium.launch({ channel: 'chrome' });

async function open(app, auth, theme, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: auth.token, url: app }, { name: 'user', value: encodeURIComponent(JSON.stringify(auth.user)), url: app }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));
  await page.goto(`${app}/replays?schedule=${cls.id}`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  return { page, ctx, errors };
}
async function playsIt(o, label, shot) {
  const panel = o.page.locator('[aria-label="Raw footage"]');
  await panel.waitFor({ timeout: 20000 });
  const row = panel.getByRole('button', { name: /^Play 07:41:00/ });
  check(`[${label}] the class's recording is listed (07:41:00-07:46:00)`, await row.count() === 1);
  await row.first().click();
  const ok = await o.page.waitForFunction(() => { const v = document.querySelector('[data-testid="raw-video"]'); return v && v.currentTime > 2; }, null, { timeout: 30000 }).then(() => true, () => false);
  const t = await o.page.evaluate(() => document.querySelector('[data-testid="raw-video"]')?.currentTime ?? -1);
  check(`[${label}] raw video plays (currentTime advances)`, ok, `currentTime ${t.toFixed(1)}`);
  await panel.scrollIntoViewIfNeeded();
  await o.page.screenshot({ path: path.join(out, shot) });
  check(`[${label}] no console errors`, o.errors.length === 0, o.errors.join(' | '));
}
try {
  for (const theme of ['dark', 'light']) { const o = await open(ADMIN, admin, theme); await playsIt(o, `admin ${theme}`, `admin-raw-footage-${theme}.png`); await o.ctx.close(); }
  const t = await open(TEACHER, teacher, 'light', { width: 390, height: 844 });
  await playsIt(t, 'teacher 390', 'teacher-raw-footage-390-light.png');
  check('[teacher 390] no sideways scroll', !(await t.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  await t.ctx.close();
} finally {
  await browser.close();
  await db.query('DELETE FROM processing_jobs WHERE id = ?', [jobId]);
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
