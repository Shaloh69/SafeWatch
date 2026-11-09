// D-29: dashboard "Walk-bys today" chart, both apps, live API + fixture DB (P1). The chart must use
// the EMPHASIS form (lacking PPE = violation red, everything else = one neutral ink): no bar may be
// filled with the status green (green-on-red fails deutan at ΔE 2.3 in light), the legend carries an
// icon, and the numbers equal SQL written here. Screens: admin 1440 both themes + hover; teacher 1440
// and 390 both themes; attendance API down. Read them (TRACK-RULES §3).
// Usage: node tests/e2e/dashboard-ui.mjs <outdir>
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
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
// camera walk-bys in today's classes (a manual mark is not a walk-by), as the dashboard counts them
async function sqlToday(teacherEmail = null) {
  const w = ['sc.session_date = ?', "a.source = 'camera'"]; const p = [today];
  if (teacherEmail) { w.push('sc.teacher_id = (SELECT id FROM teachers WHERE email = ?)'); p.push(teacherEmail); }
  const [rows] = await db.query(`SELECT a.ppe_status s, COUNT(*) n FROM attendance_logs a JOIN schedules sc ON sc.id = a.schedule_id WHERE ${w.join(' AND ')} GROUP BY a.ppe_status`, p);
  const by = Object.fromEntries(rows.map((r) => [r.s, Number(r.n)]));
  // + pending Unknowns sighted today (wall-clock date), each under its worst walk-by verdict (D-27);
  // teacher scope as S-3: own classes or no class yet, verdicts from own-class events only
  const tw = teacherEmail ? ' AND es.teacher_id = (SELECT id FROM teachers WHERE email = ?)' : '';
  const sw = teacherEmail ? ' AND (sc.teacher_id = (SELECT id FROM teachers WHERE email = ?) OR ud.schedule_id IS NULL)' : '';
  const [unk] = await db.query(`SELECT (SELECT e.ppe_status FROM events e JOIN schedules es ON es.id = e.schedule_id WHERE e.unknown_detection_id = ud.id${tw}
      ORDER BY FIELD(e.ppe_status, 'NON_COMPLIANT', 'COMPLIANT', 'UNKNOWN'), e.started_at LIMIT 1) s
    FROM unknown_detections ud LEFT JOIN schedules sc ON sc.id = ud.schedule_id
    WHERE ud.status = 'pending' AND DATE(ud.detected_at) = ?${sw}`, teacherEmail ? [teacherEmail, today, teacherEmail] : [today]);
  for (const u of unk) { const k = u.s === 'COMPLIANT' || u.s === 'NON_COMPLIANT' ? u.s : 'UNKNOWN'; by[k] = (by[k] ?? 0) + 1; }
  const total = rows.reduce((t, r) => t + Number(r.n), 0) + unk.length;
  return { total, violation: by.NON_COMPLIANT ?? 0, compliant: by.COMPLIANT ?? 0, unknown: by.UNKNOWN ?? 0, unidentified: unk.length };
}

async function open(role, theme, { vp = { width: 1440, height: 900 }, block } = {}) {
  const { token, user } = await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json();
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: token, url: APPS[role] }, { name: 'user', value: encodeURIComponent(JSON.stringify(user)), url: APPS[role] }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text().slice(0, 160)} @ ${m.location()?.url ?? ''}`); });
  // D-30: production React reports a hydration mismatch (#418) as a page error, not a console error
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));
  if (block) await page.route(block, (r) => r.abort());
  await page.goto(`${APPS[role]}/dashboard`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  return { page, ctx, errors };
}
const card = (page) => page.locator('section', { has: page.locator('h2:text-is("Walk-bys today")') });
const ready = async (page) => { await card(page).waitFor({ timeout: 20000 }); await page.waitForFunction(() => !document.querySelector('.animate-shimmer')).catch(() => {}); await page.waitForTimeout(500); };

// computed fills of every drawn bar segment vs the theme's status colours
async function fills(page) {
  return page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    // compare RGB channels only: a bar at 85% opacity is still that colour (the old chart drew green at 0.85)
    const rgb = (c) => `rgb(${(c.match(/[\d.]+/g) ?? []).slice(0, 3).join(', ')})`;
    const probe = (v) => rgb(`rgb(${root.getPropertyValue(v).trim().split(/\s+/).join(',')})`);
    const ref = { green: probe('--status-compliant-rgb'), red: probe('--status-violation-rgb'), ink: probe('--text-muted-rgb') };
    const card = [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent === 'Walk-bys today');
    const got = [...card.querySelectorAll('.recharts-bar path, .recharts-bar-rectangle path')].map((p) => rgb(getComputedStyle(p).fill));
    return { ref, got: [...new Set(got)], n: got.length };
  });
}
// numbers from the chart's own table twin (sr-only), summed over hours
async function tableSums(page) {
  return card(page).locator('table tbody tr').evaluateAll((rows) => rows.reduce((t, r) => {
    const c = [...r.querySelectorAll('td')].map((td) => Number(td.textContent));
    return { total: t.total + c[1], violation: t.violation + c[2], compliant: t.compliant + c[3], unknown: t.unknown + c[4], unidentified: t.unidentified + c[5] };
  }, { total: 0, violation: 0, compliant: 0, unknown: 0, unidentified: 0 }));
}

async function chartChecks(page, errors, label, want) {
  const theme = label.includes('light') ? 'light' : 'dark';
  const attr = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  check(`${label}: saved theme survives the page load (D-30)`, theme === 'light' ? attr === 'light' : attr !== 'light', `data-theme=${attr}`);
  const f = await fills(page);
  const legend = card(page).getByTestId('walkbys-legend');
  const legendOk = (await legend.count()) === 1 && (await legend.innerText()).includes('Lacking PPE')
    && (await legend.locator('span', { hasText: 'Lacking PPE' }).locator('svg').count()) >= 1;
  check(`${label}: no bar filled with status green (emphasis form, D-29)`, f.n > 0 && !f.got.includes(f.ref.green), `fills ${f.got.join(' ')} · green ${f.ref.green}`);
  check(`${label}: lacking PPE in violation red, the rest in neutral ink`, (want.violation === 0 || f.got.includes(f.ref.red)) && f.got.includes(f.ref.ink) && f.got.every((c) => c === f.ref.red || c === f.ref.ink), `red ${f.ref.red} ink ${f.ref.ink}`);
  check(`${label}: legend names "Lacking PPE" with an icon`, legendOk);
  const s = await tableSums(page).catch(() => null);
  check(`${label}: chart numbers = SQL (walk-bys ${want.total}, lacking ${want.violation}, full ${want.compliant}, not checked ${want.unknown}, not identified ${want.unidentified})`,
    !!s && s.total === want.total && s.violation === want.violation && s.compliant === want.compliant && s.unknown === want.unknown && s.unidentified === want.unidentified, JSON.stringify(s));
  check(`${label}: no console errors`, errors.length === 0, errors.join(' | '));
}

try {
  const wantAdmin = await sqlToday();
  check(`fixture has camera walk-bys today with both outcomes (${JSON.stringify(wantAdmin)})`, wantAdmin.total > 0 && wantAdmin.violation > 0 && wantAdmin.total > wantAdmin.violation);

  // 1) admin 1440, both themes (+ hover in dark)
  for (const theme of ['dark', 'light']) {
    const { page, ctx, errors } = await open('admin', theme);
    await ready(page);
    await page.screenshot({ path: `${out}/dashboard-admin-1440-${theme}.png`, fullPage: true });
    await chartChecks(page, errors, `admin ${theme}`, wantAdmin);
    if (theme === 'dark') {
      // hover the tallest column: tooltip lists every series and the parts add up to the total
      const boxes = await card(page).locator('.recharts-bar path, .recharts-bar-rectangle path').evaluateAll((ps) => ps.map((p) => { const b = p.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y, h: b.height }; }));
      const top = boxes.sort((a, b) => b.h - a.h)[0];
      await page.mouse.move(top.x, top.y + 2); await page.waitForTimeout(350);
      const tip = await card(page).locator('.recharts-tooltip-wrapper').innerText().catch(() => '');
      await card(page).screenshot({ path: `${out}/dashboard-admin-hover-dark.png` });
      const n = (k) => Number((tip.match(new RegExp(`(\\d+)\\s*\\n?\\s*${k}`)) ?? [])[1]);
      check('admin: hover tooltip lists walk-bys / lacking PPE / full PPE / not checked / not identified and the parts add up',
        /walk-bys/.test(tip) && /lacking PPE/.test(tip) && /full PPE/.test(tip) && /not checked/.test(tip) && /not identified/.test(tip) && n('walk-bys') === n('lacking PPE') + n('full PPE') + n('not checked') && n('walk-bys') > 0, tip.replace(/\n/g, ' '));
    }
    await ctx.close();
  }

  // 2) teacher: own classes only (S-3), 1440 + 390, both themes
  const wantTeacher = await sqlToday('teacher@safewatch.local');
  for (const [tag, vp] of [['1440', { width: 1440, height: 900 }], ['390', { width: 390, height: 844 }]]) {
    for (const theme of ['dark', 'light']) {
      const { page, ctx, errors } = await open('teacher', theme, { vp });
      await ready(page);
      await page.screenshot({ path: `${out}/dashboard-teacher-${tag}-${theme}.png`, fullPage: true });
      await chartChecks(page, errors, `teacher ${tag} ${theme}`, wantTeacher);
      if (tag === '390') {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        check(`teacher 390 ${theme}: no horizontal page scroll`, overflow <= 0, `${overflow}px`);
      }
      await ctx.close();
    }
  }

  // 3) attendance API down: no chart, no false all-clear
  {
    const { page, ctx } = await open('admin', 'dark', { block: '**/api/attendance**' });
    await card(page).waitFor({ timeout: 20000 }); await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/dashboard-admin-apidown-dark.png` });
    const t = await card(page).innerText();
    check('API down: "Chart unavailable", no bars drawn', t.includes('Chart unavailable') && (await card(page).locator('.recharts-bar path').count()) === 0);
    await ctx.close();
  }
} finally {
  await browser.close(); await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
