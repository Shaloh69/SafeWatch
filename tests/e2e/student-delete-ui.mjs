// Delete a student from the Students sheet (owner 2026-11-26), in Chrome against the LIVE dev API: the TEACHER portal
// (teachers delete directly, their own students only) and the admin console. A fixture student with one attendance row
// in the fixture teacher's class is made per run; the UI deletes it through the two-step confirm.
// Proves: the sheet shows 'Delete student'; the first press only asks (nothing deleted yet); 'Yes, delete everything'
// erases it (row gone in the DB, the student leaves the list, a toast reports the counts); no console errors.
// Usage: node tests/e2e/student-delete-ui.mjs <outdir>   (env: API, ADMIN, TEACHER, DB_* of the dev DB)
import { chromium } from 'playwright';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const req = createRequire(path.join(root, 'server/APIserver/package.json'));
if (process.env.DB_NAME !== 'safewatch_dev') { console.error('refusing: DB_NAME must be safewatch_dev'); process.exit(2); }
const mysql = req('mysql2/promise');
const API = process.env.API || 'http://localhost:3001';
const APPS = { admin: process.env.ADMIN || 'http://localhost:3100', teacher: process.env.TEACHER || 'http://localhost:3102' };
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const q = async (sql, args = []) => (await db.query(sql, args))[0];
const login = async (role) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json());
const [me] = await q("SELECT id FROM teachers WHERE email = 'teacher@safewatch.local'");
const [sched] = await q("SELECT id, camera_ids FROM schedules WHERE teacher_id = ? AND class_name LIKE '[FX]%' ORDER BY id DESC LIMIT 1", [me.id]);
const cam = (typeof sched.camera_ids === 'string' ? JSON.parse(sched.camera_ids) : sched.camera_ids)[0];
const made = [];

async function fixture(tag) {
  const sid = (await q("INSERT INTO students (name, student_number, is_enrolled) VALUES (?, ?, 1)", [`[FX] Delete UI ${tag}`, `FX-DELUI-${process.pid}-${tag}`])).insertId;
  await q("INSERT INTO attendance_logs (student_id, schedule_id, camera_id, source, entry_type, ppe_status, violations, detected_at) VALUES (?, ?, ?, 'camera', 'entry', 'UNKNOWN', '[]', NOW())", [sid, sched.id, cam]);
  made.push(sid);
  return sid;
}

const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const [role, theme] of [['teacher', 'dark'], ['teacher', 'light'], ['admin', 'dark']]) {
    const auth = await login(role);
    const sid = await fixture(`${role}-${theme}`);
    const name = `Delete UI ${role}-${theme}`;   // the [FX] prefix is hidden in the UI
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addCookies([{ name: 'token', value: auth.token, url: APPS[role] }, { name: 'user', value: encodeURIComponent(JSON.stringify(auth.user)), url: APPS[role] }]);
    await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 160)); });
    const bad = [];   // failed requests, by URL (a bare 'Failed to load resource' console line names none)
    // (the enrolment panel's /enrollment-status needs the AI server, which does not run in dev: a known 503, not this feature)
    page.on('response', (r) => { if (r.status() >= 500) bad.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
    await page.goto(`${APPS[role]}/students?open=${sid}`, { waitUntil: 'networkidle' });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    const tag = `[${role} ${theme}]`;
    const sheet = page.getByRole('dialog');
    await sheet.waitFor({ timeout: 20000 });
    const delBtn = sheet.getByRole('button', { name: 'Delete student' });
    await delBtn.scrollIntoViewIfNeeded();
    check(`${tag} the sheet offers 'Delete student'`, await delBtn.isVisible());
    await delBtn.click();
    const yes = sheet.getByRole('button', { name: 'Yes, delete everything' });
    check(`${tag} the first press only asks (student still in the DB)`, await yes.isVisible() && (await q('SELECT id FROM students WHERE id = ?', [sid])).length === 1);
    await yes.scrollIntoViewIfNeeded();
    await sheet.screenshot({ path: path.join(out, `student-delete-confirm-${role}-${theme}.png`) });
    await yes.click();
    const toast = await page.getByText(/deleted: \d+ walk-by/).first().waitFor({ timeout: 15000 }).then(() => true, () => false);
    check(`${tag} confirmed: a toast reports what was erased`, toast);
    await page.waitForTimeout(1200);
    check(`${tag} the student row is gone from the DB`, (await q('SELECT id FROM students WHERE id = ?', [sid])).length === 0);
    // the toast names the student too, so look only outside it: the sheet (aria-label = the name) and the page list
    const sheetOpen = await page.getByRole('dialog', { name: new RegExp(name) }).isVisible().catch(() => false);
    const inList = await page.locator('main').getByText(name).count();
    check(`${tag} the sheet closed and the student left the list`, !sheetOpen && inList === 0, `sheet ${sheetOpen}, list matches ${inList}`);
    check(`${tag} no console errors`, errors.length === 0, errors.join(' | '));
    const delBad = bad.filter((x) => x.includes('DELETE /api/students'));
    check(`${tag} the DELETE request did not fail`, delBad.length === 0, delBad.join(', '));
    await ctx.close();
  }
} finally {
  await browser.close();
  if (made.length) await q(`DELETE FROM students WHERE id IN (${made.map(() => '?').join(',')})`, made);
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
