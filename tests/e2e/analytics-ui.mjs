// S6.4 Analytics page, both apps, live API + fixture DB (P1). Every number checked on screen is
// compared with SQL written here, not with the API. Screenshots: admin 1440 both themes, hover,
// table view, class filter; teacher 1440 both + 390 both; empty (instructor with no classes); API down.
// Read them (TRACK-RULES §3). Usage: node tests/e2e/analytics-ui.mjs <outdir>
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

const pad = (n) => String(n).padStart(2, '0');
const day = (back) => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
async function sqlWalkbys(back, teacherEmail = null, className = null) {
  const w = ['sc.session_date BETWEEN ? AND ?']; const p = [day(back), day(0)];
  if (teacherEmail) { w.push('sc.teacher_id = (SELECT id FROM teachers WHERE email = ?)'); p.push(teacherEmail); }
  if (className) { w.push('sc.class_name = ?'); p.push(className); }
  const [[r]] = await db.query(`SELECT COUNT(*) n FROM events e JOIN schedules sc ON sc.id = e.schedule_id WHERE ${w.join(' AND ')}`, p);
  return Number(r.n);
}

async function open(role, theme, { email = `${role}@safewatch.local`, vp = { width: 1440, height: 900 }, block } = {}) {
  const { token, user } = await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'password123' }) })).json();
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: token, url: APPS[role] }, { name: 'user', value: encodeURIComponent(JSON.stringify(user)), url: APPS[role] }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text().slice(0, 160)} @ ${m.location()?.url ?? ''}`); }); page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));   // prod React reports hydration errors here (D-30)
  if (block) await page.route(block, (r) => r.abort());
  await page.goto(`${APPS[role]}/analytics`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  return { page, ctx, errors };
}
const ready = (page) => page.getByText(/Walk-bys per day|No classes in the last|Analytics can.t load/).first().waitFor({ timeout: 20000 });
const settle = async (page) => { await page.waitForFunction(() => !document.querySelector('.animate-spin')); await page.waitForTimeout(400); };
// the big value in a KPI tile, by its label
const tile = (page, label) => page.locator('div.rounded-2xl', { has: page.locator(`span:text-is("${label}")`) }).locator('span.text-\\[30px\\]').first().innerText();
const main = (page) => page.locator('main').innerText();

try {
  // 1) admin, both themes: numbers equal SQL
  for (const theme of ['dark', 'light']) {
    const { page, ctx, errors } = await open('admin', theme);
    await ready(page); await settle(page);
    const shown = Number((await tile(page, 'Walk-bys')).replace(/,/g, ''));
    const want = await sqlWalkbys(13);
    await page.screenshot({ path: `${out}/analytics-admin-1440-${theme}.png`, fullPage: true });
    check(`admin ${theme}: Walk-bys tile = SQL (14 days)`, shown === want, `${shown} vs ${want}`);
    check(`admin ${theme}: columns drawn, both instructors' classes listed, no console errors`,
      (await page.locator('.recharts-bar-rectangle path, .recharts-bar path').count()) > 10 && (await main(page)).includes('Instructor Rivera') && errors.length === 0, errors.join(' | '));
    if (theme === 'dark') {
      // hover layer
      const box = await page.locator('.recharts-wrapper').first().boundingBox();
      await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.5);
      await page.waitForTimeout(300);
      const tip = await page.locator('.recharts-tooltip-wrapper').first().innerText().catch(() => '');
      await page.screenshot({ path: `${out}/analytics-admin-hover-dark.png` });
      check('admin: hovering a day shows the tooltip with every series', /walk-bys/.test(tip) && /lacking PPE/.test(tip) && /not identified/.test(tip), tip.replace(/\n/g, ' '));
      // table view
      await page.getByRole('tablist', { name: 'Walk-bys per day: chart or table' }).getByRole('tab', { name: 'Table' }).click();
      const rows = await page.locator('table').first().locator('tbody tr').count();
      await page.screenshot({ path: `${out}/analytics-admin-table-dark.png` });
      check('admin: walk-bys Table view has one row per day (14)', rows === 14, `${rows} rows`);
      await page.getByRole('tablist', { name: 'Walk-bys per day: chart or table' }).getByRole('tab', { name: 'Chart' }).click();
      // class filter by clicking the attendance bar
      const [[cls]] = await db.query("SELECT DISTINCT class_name FROM schedules WHERE class_name LIKE '[FX] Machine Shop%'");
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/analytics') && r.url().includes('class=')),
        page.getByRole('button', { name: /^MET 211.*Show only this class/ }).click(),
      ]);
      await settle(page);
      const filtered = Number((await tile(page, 'Walk-bys')).replace(/,/g, ''));
      const wantCls = await sqlWalkbys(13, 'teacher@safewatch.local', cls.class_name);
      const sel = await page.locator('select').inputValue();
      await page.screenshot({ path: `${out}/analytics-admin-filtered-dark.png`, fullPage: true });
      check('admin: clicking a class filters the page (tile = SQL for that class, select follows)', filtered === wantCls && sel.includes('Machine Shop'), `${filtered} vs ${wantCls}`);
      // range 7 days (filter kept)
      await page.getByRole('button', { name: /^MET 211.*Show all classes/ }).click();
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/analytics') && r.url().includes(`from=${day(6)}`) && !r.url().includes('class=')),
        page.getByRole('tab', { name: '7 days' }).click(),
      ]);
      await settle(page);
      const w7 = Number((await tile(page, 'Walk-bys')).replace(/,/g, ''));
      check('admin: 7-day range → tile = SQL for 7 days', w7 === await sqlWalkbys(6), `${w7}`);
    }
    await ctx.close();
  }

  // 2) teacher: own classes only, 1440 + 390, both themes
  for (const [tag, vp] of [['1440', { width: 1440, height: 900 }], ['390', { width: 390, height: 844 }]]) {
    for (const theme of ['dark', 'light']) {
      const { page, ctx, errors } = await open('teacher', theme, { vp });
      await ready(page); await settle(page);
      const t = await main(page);
      const shown = Number((await tile(page, 'Walk-bys')).replace(/,/g, ''));
      const want = await sqlWalkbys(13, 'teacher@safewatch.local');
      await page.screenshot({ path: `${out}/analytics-teacher-${tag}-${theme}.png`, fullPage: true });
      check(`teacher ${tag} ${theme}: tile = SQL for own classes, no other instructor's class (S-3), no console errors`,
        shown === want && !t.includes('MARE 241') && !t.includes('Rivera') && errors.length === 0, `${shown} vs ${want} ${errors.join(' | ')}`);
      if (tag === '390') {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        check(`teacher 390 ${theme}: no horizontal page scroll`, overflow <= 0, `${overflow}px`);
      }
      await ctx.close();
    }
  }

  // 3) empty: an instructor with no classes
  {
    const { page, ctx, errors } = await open('teacher', 'dark', { email: 'santos@fixture.safewatch.local' });
    await ready(page); await settle(page);
    const t = await main(page);
    await page.screenshot({ path: `${out}/analytics-teacher-empty-dark.png` });
    check('empty: "No classes in the last 14 days", Walk-bys 0, compliance "—", no errors', t.includes('No classes in the last 14 days') && (await tile(page, 'Walk-bys')) === '0' && (await tile(page, 'PPE compliance')) === '—' && errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 4) API down: alert, no numbers (no false all-clear)
  {
    const { page, ctx } = await open('admin', 'dark', { block: '**/api/analytics**' });
    await ready(page); await page.waitForTimeout(400);
    const t = await main(page);
    await page.screenshot({ path: `${out}/analytics-admin-apidown-dark.png` });
    check('API down: alert with Retry, every tile "—", no "No classes" claim', (await page.getByRole('alert').filter({ hasText: 'Analytics can' }).getByRole('button', { name: 'Retry' }).count()) === 1 && (await tile(page, 'Walk-bys')) === '—' && (await tile(page, 'Attendance')) === '—' && !t.includes('No classes in the last'));
    await ctx.close();
  }
} finally {
  await browser.close(); await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
