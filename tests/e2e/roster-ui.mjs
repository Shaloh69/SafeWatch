// R-1 / D-6 in the dashboards: the class roll on Attendance (present / absent / not on the list, quick Mark present),
// "Expected" before a class starts, the no-list state, the admin's class-list editor in the Schedules sheet, and the
// teacher's read-only list. Live API + dev DB with the seeded fixtures (P1: Test Student A–J only): today's current
// class lists A–H, the camera saw C–H, J was marked by hand (not on the list), so A + B are absent. Every action is
// checked in SQL. Screenshots: admin roll + editor in both themes, teacher roll at 390. Read them (TRACK-RULES §3).
// Usage: node tests/e2e/roster-ui.mjs <outdir>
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
if (process.env.DB_NAME !== 'safewatch_dev') { console.error('refusing: DB_NAME must be safewatch_dev'); process.exit(2); }
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, dateStrings: true });
const browser = await chromium.launch({ channel: 'chrome' });
const login = async (role) => (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json();

async function open(role, url, theme, width = 1440) {
  const { token, user } = await login(role);
  const ctx = await browser.newContext({ viewport: { width, height: width < 800 ? 844 : 900 }, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: token, url: APPS[role] }, { name: 'user', value: encodeURIComponent(JSON.stringify(user)), url: APPS[role] }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text().slice(0, 160)} @ ${m.location()?.url ?? ''}`); });
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));
  await page.goto(`${APPS[role]}${url}`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  return { page, ctx, errors };
}
const TODAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date().getDay()];   // List view shows the whole week
const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`), fullPage: false });
const settle = (page) => page.waitForTimeout(700);   // sheet slide-in / bar width transition

const sched = async (cls) => (await db.query(
  `SELECT sc.id, sc.class_name, su.code FROM schedules sc LEFT JOIN subjects su ON su.id = sc.subject_id
    WHERE sc.class_name = ? AND sc.session_date = CURDATE()`, [cls]))[0][0];
const cur = await sched('[FX] Welding Fundamentals');      // in session: A–H listed, C–H seen, J marked
const later = await sched('[FX] Industrial Safety Lab');   // upcoming: A–H listed, nobody yet
const [[hist]] = await db.query(
  `SELECT sc.id FROM schedules sc JOIN teachers t ON t.id = sc.teacher_id
    WHERE t.email = 'teacher@safewatch.local' AND sc.session_date < CURDATE() AND sc.class_name LIKE '[FX] %'
      AND NOT EXISTS (SELECT 1 FROM schedule_students ss WHERE ss.schedule_id = sc.id) ORDER BY sc.session_date DESC LIMIT 1`);
const sid = async (letter) => (await db.query("SELECT id FROM students WHERE name = ? AND student_number LIKE 'FX-2026-%'", [`Test Student ${letter}`]))[0][0].id;
const rosterSql = async (id) => (await db.query('SELECT s.name FROM schedule_students ss JOIN students s ON s.id = ss.student_id WHERE ss.schedule_id = ? ORDER BY s.name', [id]))[0].map((r) => r.name.replace('Test Student ', '')).join('');

try {
  check('fixtures: current + upcoming class with lists, a past class without one', !!cur && !!later && !!hist, `${cur?.id} ${later?.id} ${hist?.id}`);

  // ── admin: the roll of the class in session ──
  for (const theme of ['dark', 'light']) {
    const { page, ctx, errors } = await open('admin', `/attendance?schedule=${cur.id}`, theme);
    const roll = page.getByRole('region', { name: 'Class roll' });
    await roll.waitFor({ timeout: 10000 }).catch(() => {});
    const text = (await roll.innerText().catch(() => '')).replace(/\s+/g, ' ');
    if (theme === 'dark') {
      check('admin roll: "6 of 8 on the list present", Present 6 · Absent 2 · Not on list 1', /6\s*of 8 on the list present/.test(text) && /Present 6/.test(text) && /Absent 2/.test(text) && /Not on list 1/.test(text), text.slice(0, 200));
      const absentNames = await roll.getByRole('listitem').allInnerTexts();
      check('admin roll: the absentees are Test Student A and B (each with Mark present)', absentNames.length === 2 && /Student A/.test(absentNames[0]) && /Student B/.test(absentNames[1])
        && (await roll.getByRole('button', { name: /^Mark .* present$/ }).count()) === 2, JSON.stringify(absentNames));
      check('admin roll: J named as "not on the class list"', /Not on the class list: Test Student J was seen or marked/.test(text), text.slice(-160));
      await settle(page); await shot(page, 'admin-roll-dark');
      // quick mark
      const a = await sid('A');
      await roll.getByRole('button', { name: 'Mark Test Student A present' }).click({ timeout: 8000 }).catch(() => {});
      await page.getByText('Test Student A marked present').waitFor({ timeout: 8000 }).catch(() => {});
      const [[row]] = await db.query("SELECT COUNT(*) n FROM attendance_logs WHERE student_id = ? AND schedule_id = ? AND source = 'manual'", [a, cur.id]);
      await page.waitForTimeout(1500);
      const after = (await roll.innerText().catch(() => '')).replace(/\s+/g, ' ');
      check('Mark present on A → a manual row in SQL, roll now 7 of 8 with only B absent', row.n === 1 && /7\s*of 8/.test(after) && /Absent 1/.test(after) && !/Test Student A/.test(after.split('Absent ·')[1] ?? after), `sql ${row.n} | ${after.slice(0, 160)}`);
      // picker: the list's absentee first
      await page.getByRole('button', { name: 'Mark present', exact: true }).click();
      const groups = await page.getByRole('alertdialog').locator('optgroup').evaluateAll((gs) => gs.map((g) => `${g.label}: ${[...g.querySelectorAll('option')].map((o) => o.textContent).join(', ')}`));
      check('Mark present dialog: "On the class list" group = B first, others after', /^On the class list: Test Student B/.test(groups[0] ?? '') && /^Not on the class list/.test(groups[1] ?? ''), JSON.stringify(groups).slice(0, 200));
      await page.getByRole('alertdialog').getByText('Cancel', { exact: true }).click();   // the backdrop is labelled Cancel too
    } else {
      check('light theme: roll rendered', /of 8 on the list present/.test(text), text.slice(0, 80));
      await settle(page); await shot(page, 'admin-roll-light');
    }
    check(`admin attendance (${theme}): no console errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ── upcoming class: "Expected", no marking; past class with no list: says so ──
  {
    const { page, ctx } = await open('admin', `/attendance?schedule=${later.id}`, 'dark');
    const roll = page.getByRole('region', { name: 'Class roll' });
    await roll.waitFor({ timeout: 10000 }).catch(() => {});
    const t = (await roll.innerText().catch(() => '')).replace(/\s+/g, ' ');
    check('upcoming class: "0 of 8", Expected 8, no Mark present buttons', /0\s*of 8/.test(t) && /Expected 8/.test(t) && /hasn.t started yet/.test(t)
      && (await roll.getByRole('button', { name: /^Mark .* present$/ }).count()) === 0, t.slice(0, 160));
    await page.goto(`${APPS.admin}/attendance?schedule=${hist.id}`, { waitUntil: 'networkidle' });
    const none = page.getByText('No class list for this session');
    await none.waitFor({ timeout: 10000 }).catch(() => {});
    check('past class with no list: "No class list for this session" + link to Schedules (admin)', await none.isVisible().catch(() => false)
      && (await page.getByRole('link', { name: 'Schedules' }).filter({ hasText: /^Schedules$/ }).count()) >= 1);
    await shot(page, 'admin-roll-nolist-dark');
    await ctx.close();
  }

  // ── admin: the class-list editor in the Schedules sheet ──
  for (const theme of ['dark', 'light']) {
    const { page, ctx, errors } = await open('admin', '/schedules', theme);
    await page.getByRole('tab', { name: 'List' }).click();
    await page.getByRole('row').filter({ hasText: cur.code ?? 'Welding' }).filter({ hasText: TODAY }).first().click();
    const sheet = page.getByRole('dialog');
    const list = sheet.getByRole('region', { name: 'Class list' });
    await list.getByRole('listitem').first().waitFor({ timeout: 10000 }).catch(() => {});
    const items = await list.getByRole('listitem').count();
    check(`schedule sheet (${theme}): class list shows the session's list from SQL`, items === (await rosterSql(cur.id)).length, `${items} vs ${await rosterSql(cur.id)}`);
    if (theme === 'dark') {
      const presentTile = (await sheet.locator('dl').innerText()).replace(/\s+/g, ' ');
      check('schedule sheet: "Present 7 of 8" (A was marked above)', /Present 7 of 8/.test(presentTile), presentTile.slice(0, 160));
      await settle(page); await shot(page, 'admin-schedule-list-dark');
      await list.getByRole('button', { name: 'Edit list' }).click();
      const ed = page.getByRole('dialog', { name: 'Who should attend?' });
      await ed.getByRole('checkbox').first().waitFor({ timeout: 10000 });
      check('editor: A–H ticked, I–J not', (await ed.getByRole('checkbox', { checked: true }).count()) === 8
        && (await ed.getByRole('checkbox', { name: /Test Student I/, checked: false }).count()) === 1);
      await ed.getByRole('checkbox', { name: /Test Student H/ }).click();
      await ed.getByRole('checkbox', { name: /Test Student I/ }).click();
      await settle(page); await shot(page, 'admin-roster-editor-dark');
      await ed.getByRole('button', { name: /^Save list \(8\)$/ }).click();
      await page.getByText(/Class list saved: 8 students/).waitFor({ timeout: 8000 }).catch(() => {});
      check('editor save → SQL list = A–G + I (H off, I on)', (await rosterSql(cur.id)) === 'ABCDEFGI', await rosterSql(cur.id));
      await list.getByRole('listitem').first().waitFor({ timeout: 8000 }).catch(() => {});
      const txt = (await list.innerText()).replace(/\s+/g, ' ');
      check('… back on the sheet, the list shows I and no H', /Test Student I/.test(txt) && !/Test Student H/.test(txt), txt.slice(0, 200));
      // cancel leaves the list alone
      await list.getByRole('button', { name: 'Edit list' }).click();
      const ed2 = page.getByRole('dialog', { name: 'Who should attend?' });
      await ed2.getByRole('checkbox').first().waitFor({ timeout: 10000 });
      await ed2.getByRole('button', { name: 'Clear' }).click();
      await ed2.getByRole('button', { name: 'Cancel' }).click();
      check('editor: Clear then Cancel writes nothing', (await rosterSql(cur.id)) === 'ABCDEFGI', await rosterSql(cur.id));
    } else {
      await list.getByRole('button', { name: 'Edit list' }).click();
      await page.getByRole('dialog', { name: 'Who should attend?' }).getByRole('checkbox').first().waitFor({ timeout: 10000 });
      await settle(page); await shot(page, 'admin-roster-editor-light');
    }
    check(`admin schedules (${theme}): no console errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ── teacher: read-only list, roll on a phone ──
  {
    const { page, ctx, errors } = await open('teacher', '/schedule', 'dark');
    await page.getByRole('tab', { name: 'List' }).click();
    await page.getByRole('row').filter({ hasText: cur.code ?? 'Welding' }).filter({ hasText: TODAY }).first().click();
    const list = page.getByRole('dialog').getByRole('region', { name: 'Class list' });
    await list.getByRole('listitem').first().waitFor({ timeout: 10000 }).catch(() => {});
    check('teacher schedule sheet: list shown, no Edit button', (await list.getByRole('listitem').count()) === 8 && (await list.getByRole('button').count()) === 0);
    check('teacher schedules: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  for (const theme of ['dark', 'light']) {
    const { page, ctx, errors } = await open('teacher', `/attendance?schedule=${cur.id}`, theme, 390);
    const roll = page.getByRole('region', { name: 'Class roll' });
    await roll.waitFor({ timeout: 10000 }).catch(() => {});
    const t = (await roll.innerText().catch(() => '')).replace(/\s+/g, ' ');
    // list is now A–G + I: present C–G (5) + A (marked) = 6 of 8; absent B + I; H (seen) and J (marked) not on the list
    check(`teacher roll at 390 (${theme}): 6 of 8, Absent 2, Not on list 2`, /6\s*of 8/.test(t) && /Absent 2/.test(t) && /Not on list 2/.test(t), t.slice(0, 160));
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    check(`teacher roll at 390 (${theme}): no sideways scroll`, sw <= 390, `scrollWidth ${sw}`);
    await roll.scrollIntoViewIfNeeded().catch(() => {});
    await settle(page); await shot(page, `teacher-roll-390-${theme}`);
    check(`teacher attendance (${theme}): no console errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
