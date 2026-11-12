// S6.4 Student profile page, both apps, live API + fixture data (P1). Screenshots: admin 1440 both
// themes, teacher 1440 both + 390 both, empty, teacher-scoped, 404, API down. Read them (§3).
// Usage: node tests/e2e/student-profile-ui.mjs <outdir>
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
const APPS = { admin: process.env.ADMIN || 'http://localhost:3100', teacher: process.env.TEACHER || 'http://localhost:3102' };
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const browser = await chromium.launch({ channel: 'chrome' });
const login = async (role) => (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json();

async function open(role, theme, url, { vp = { width: 1440, height: 900 }, block } = {}) {
  const { token, user } = await login(role);
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: token, url: APPS[role] }, { name: 'user', value: encodeURIComponent(JSON.stringify(user)), url: APPS[role] }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text().slice(0, 160)} @ ${m.location()?.url ?? ''}`); }); page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));   // prod React reports hydration errors here (D-30)
  if (block) await page.route(block, (r) => r.abort());
  await page.goto(`${APPS[role]}${url}`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  return { page, ctx, errors, token };
}
const waitVideo = (page) => page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.readyState >= 2 && !v.seeking; }, null, { timeout: 15000 });
const text = (page) => page.locator('main').innerText();

// fixture student with a lacking-PPE walk-by in teacher 1's classes
const [[stu]] = await db.query(`SELECT s.id, s.name FROM students s JOIN attendance_logs al ON al.student_id = s.id JOIN schedules sc ON sc.id = al.schedule_id
  WHERE s.student_number LIKE 'FX-%' AND al.ppe_status = 'NON_COMPLIANT' AND sc.teacher_id = (SELECT id FROM teachers WHERE email = 'teacher@safewatch.local') ORDER BY s.id LIMIT 1`);
// fixture student seen only in another teacher's class
const [[other]] = await db.query(`SELECT s.id, s.name FROM students s JOIN attendance_logs al ON al.student_id = s.id JOIN schedules sc ON sc.id = al.schedule_id
  WHERE s.student_number LIKE 'FX-%' AND s.is_enrolled = 1
    AND NOT (s.enrolled_by <=> (SELECT id FROM teachers WHERE email = 'teacher@safewatch.local')) GROUP BY s.id HAVING SUM(sc.teacher_id = (SELECT id FROM teachers WHERE email = 'teacher@safewatch.local')) = 0 LIMIT 1`);
let emptyId = null;
try {
  // 1) admin: list → sheet → full profile
  {
    const { page, ctx, errors } = await open('admin', 'dark', '/students');
    await page.getByRole('row').filter({ hasText: stu.name }).first().click();
    // The sheet's face-photo panel asks AIserver (via the API). Where AIserver isn't running (the
    // server-PC dev stack), the API answers 503 and the panel must say so; that one error is expected.
    await page.getByText(/Face recognition service is offline|angles saved/).first().waitFor({ timeout: 10000 });
    const aiOffline = await page.getByText('Face recognition service is offline').first().isVisible();
    await page.getByRole('link', { name: 'Open full profile' }).click();
    await page.waitForURL(`**/students/${stu.id}`); await waitVideo(page); await page.waitForTimeout(500);
    const t = await text(page);
    await page.screenshot({ path: `${out}/student-profile-admin-1440-dark.png` });
    const [[n]] = await db.query("SELECT COUNT(DISTINCT schedule_id) c FROM attendance_logs WHERE student_id = ?", [stu.id]);
    const unexpected = errors.filter((e) => !(aiOffline && /status of 503/.test(e) && e.includes('/enrollment-status')));
    check('admin: sheet → full profile, clip plays, KPIs + meters + classes shown', t.includes('PPE by item') && t.includes('Attendance by class') && t.includes(stu.name) && new RegExp(`Classes attended\\s+${n.c}\\b`).test(t) && unexpected.length === 0, `${n.c} classes${aiOffline ? ' (AIserver offline: panel said so)' : ''} ${unexpected.join(' | ')}`);
    // a missing item shows its meter below 100% and a "Missing on" note
    check('admin: a lacking-PPE item shows "Missing on N walk-by"', /Missing on \d+ walk-by/.test(t));
    // switch replay
    const items = page.locator('section').filter({ hasText: 'Walk-by replays' }).locator('ul > li > button'); // list rows, not the player controls
    if (await items.count() > 1) {
      const before = await page.evaluate(() => document.querySelector('video')?.src);
      await items.nth(1).click(); await page.waitForFunction((b) => document.querySelector('video')?.src !== b, before, { timeout: 10000 }).catch(() => {});
      const after = await page.evaluate(() => document.querySelector('video')?.src);
      check('admin: picking another walk-by loads its clip', before !== after);
    }
    // back to the editable sheet
    await page.getByRole('link', { name: /Name & face photos/ }).click();
    const sheetOk = await page.getByRole('dialog', { name: stu.name }).waitFor({ timeout: 10000 }).then(() => true, () => false);
    check('admin: "Name & face photos" opens the Students sheet for them', sheetOk && page.url().includes(`/students?open=${stu.id}`));
    await ctx.close();
  }
  {
    const { page, ctx } = await open('admin', 'light', `/students/${stu.id}`);
    await waitVideo(page); await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/student-profile-admin-1440-light.png` });
    // class row → Database sheet for that attendance row
    await page.locator('section').filter({ hasText: 'Attendance by class' }).getByRole('link').first().click();
    const ok = await page.getByRole('dialog').waitFor({ timeout: 10000 }).then(() => true, () => false);
    check('admin: a class row opens that detection in the Database', ok && /\/attendance\?schedule=\d+&open=a\d+/.test(page.url()), page.url());
    await ctx.close();
  }

  // 2) teacher: both themes 1440 + 390
  for (const [vp, tag] of [[{ width: 1440, height: 900 }, '1440'], [{ width: 390, height: 844 }, '390']]) {
    for (const theme of ['dark', 'light']) {
      const { page, ctx, errors } = await open('teacher', theme, `/students/${stu.id}`, { vp });
      await waitVideo(page); await page.waitForTimeout(500);
      await page.screenshot({ path: `${out}/student-profile-teacher-${tag}-${theme}.png`, fullPage: tag === '390' });
      check(`teacher ${tag} ${theme}: profile renders with a clip, no console errors`, (await text(page)).includes('PPE by item') && errors.length === 0, errors.join(' | '));
      await ctx.close();
    }
  }

  // 3) teacher scope: a student only seen in another teacher's class
  if (other) {
    const { page, ctx } = await open('teacher', 'dark', `/students/${other.id}`);
    await page.getByText('Not seen in any of your classes yet.').waitFor({ timeout: 10000 }).catch(() => {});
    const t = await text(page);
    await page.screenshot({ path: `${out}/student-profile-teacher-scoped-dark.png` });
    check('teacher: other-class student shows no classes and no replays (S-3)', t.includes('Not seen in any of your classes yet.') && t.includes('No replays yet'), other.name);
    // S-12: the API sends that student name-only; the page says so, no face photo, no edit link, no broken date
    const img = await page.locator('section img').count();
    check('teacher: other-class student is name-only (S-12): says so, no face photo, no "Name & face photos", no "Invalid Date"',
      t.includes('Not one of your students') && img === 0 && !t.includes('Name & face photos') && !t.includes('Invalid Date'), `imgs ${img}`);
    await ctx.close();
    { // the same name-only state in the light theme (screenshot gate: both themes)
      const l = await open('teacher', 'light', `/students/${other.id}`);
      await l.page.getByText('Not one of your students').waitFor({ timeout: 10000 }).catch(() => {});
      await l.page.screenshot({ path: `${out}/student-profile-teacher-scoped-light.png` });
      await l.ctx.close();
    }
    // …and the teacher's Students page ("My classes") lists only their own students
    const s2 = await open('teacher', 'dark', '/students');
    await s2.page.getByRole('heading', { name: 'Students' }).waitFor({ timeout: 10000 }).catch(() => {});
    await s2.page.waitForTimeout(1500);
    const t2 = await text(s2.page);
    await s2.page.screenshot({ path: `${out}/students-teacher-own-only-dark.png` });
    check("teacher Students page doesn't list the other-class student (S-12)", !t2.includes(other.name), other.name);
    await s2.ctx.close();
  }

  // 4) empty: a brand-new record (admin-created, fixture number so seeds clean it too)
  {
    const { token } = await login('admin');
    const r = await (await fetch(`${API}/api/students`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ name: 'Test Student Empty', student_number: `FX-E2E-${Date.now() % 100000}` }) })).json();
    emptyId = r.id;
    const { page, ctx } = await open('admin', 'dark', `/students/${emptyId}`);
    await page.getByText('No replays yet').waitFor({ timeout: 10000 }).catch(() => {});
    const t = await text(page);
    await page.screenshot({ path: `${out}/student-profile-admin-empty-dark.png` });
    check('empty: "Not seen in any class yet", "No replays yet", meters say not checked', t.includes('Not seen in any class yet.') && t.includes('No replays yet') && t.includes('not checked yet'));
    await ctx.close();
  }

  // 5) 404 and API down
  {
    const { page, ctx } = await open('admin', 'dark', '/students/99999999');
    const ok = await page.getByRole('heading', { name: 'Student not found' }).waitFor({ timeout: 10000 }).then(() => true, () => false);
    await page.screenshot({ path: `${out}/student-profile-404-dark.png` });
    check('unknown id → "Student not found" with a way back', ok && (await page.getByRole('link', { name: 'All students' }).count()) === 1);
    await ctx.close();
  }
  {
    const { page, ctx } = await open('admin', 'dark', `/students/${stu.id}`, { block: `${API}/**` });
    const ok = await page.getByRole('alert').filter({ hasText: "This profile can't load" }).waitFor({ timeout: 10000 }).then(() => true, () => false);
    await page.screenshot({ path: `${out}/student-profile-api-down-dark.png` });
    const t = await text(page);
    check('API down → error with Retry and no false all-clear (no "No replays yet", "not checked yet", "Waiting for a name")',
      ok && !/No replays yet|not checked yet|Waiting for a name|Not seen in any/.test(t), t.slice(0, 120).replace(/\n/g, ' '));
    await ctx.close();
  }
} finally {
  if (emptyId) await db.query('DELETE FROM students WHERE id = ?', [emptyId]);
  await db.end(); await browser.close();
}
const failed = results.filter((r) => !r).length;
console.log(failed ? `${failed} FAILED of ${results.length}` : `ALL PASS (${results.length})`);
process.exit(failed ? 1 : 0);
