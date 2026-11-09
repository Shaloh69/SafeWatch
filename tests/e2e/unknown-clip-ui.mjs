// S6.3b gate: the Database / Unknowns detail sheet shows the walk-by replay clip (both apps).
// Screenshots (admin 1440 both themes; teacher 1440 both themes + 390x844) + live probes:
// video playing, overlay pixels drawn, "Open in Replays" lands on the same event, several walk-bys,
// a manual mark (no clip), and the events API down. Screenshots still need READING before a PASS (§3).
// Live stack + fixture data only (P1). Temporary DB changes are undone in `finally`.
// Usage: node tests/e2e/unknown-clip-ui.mjs <outdir>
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

async function login(role) {
  const r = await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) });
  return r.json();
}
async function open(role, theme, url, { vp = { width: 1440, height: 900 }, block } = {}) {
  const { token, user } = await login(role);
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: token, url: APPS[role] }, { name: 'user', value: encodeURIComponent(JSON.stringify(user)), url: APPS[role] }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = []; const detailReqs = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); }); page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));   // prod React reports hydration errors here (D-30)
  page.on('request', (r) => { const m = r.url().match(/\/api\/events\/(\d+)(\?|$)/); if (m) detailReqs.push(+m[1]); });
  if (block) await page.route(block, (r) => r.abort());
  await page.goto(`${APPS[role]}${url}`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  return { page, ctx, errors, detailReqs };
}
const sheet = (page) => page.getByRole('dialog');
async function probe(scope) {
  return scope.evaluate((root) => {
    const v = root.querySelector('video'); const c = root.querySelector('canvas');
    let drawn = 0;
    if (c && c.width) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 16) if (d[i]) drawn++; }
    return { video: !!v, readyState: v?.readyState ?? null, t: v ? +v.currentTime.toFixed(2) : null, drawn };
  });
}
const waitVideo = (page, sel = 'video') => page.waitForFunction((s) => { const v = document.querySelector(s); return v && v.readyState >= 2 && !v.seeking; }, sel, { timeout: 15000 });
async function openFirstUnknown(page) {
  await page.getByRole('row').filter({ hasText: 'Unknown student' }).first().click();
  await sheet(page).waitFor();
}

let extraEvent = null; let d27 = null;
try {
  // 1) Admin: Identify sheet shows the clip; screenshots both themes
  for (const theme of ['dark', 'light']) {
    const { page, ctx, errors } = await open('admin', theme, '/attendance');
    await page.getByRole('button', { name: /^Unknown/ }).first().click();
    await openFirstUnknown(page);
    await waitVideo(page); await page.waitForTimeout(500);
    const p = await probe(await sheet(page).elementHandle());
    await page.screenshot({ path: `${out}/unknown-clip-admin-1440-${theme}.png` });
    check(`admin ${theme}: sheet has a playable clip with boxes drawn`, p.video && p.readyState >= 2 && p.drawn > 0, JSON.stringify(p));
    check(`admin ${theme}: no console errors`, errors.length === 0, errors.join(' | '));

    if (theme === 'dark') {
      // play inside the sheet: time advances
      await sheet(page).getByRole('button', { name: 'Play', exact: true }).click(); await page.waitForTimeout(1000);
      const p2 = await probe(await sheet(page).elementHandle());
      check('admin: playback advances in the sheet', p2.t > p.t, `t ${p.t} → ${p2.t}`);
      // deep link → Replays on the same event
      const href = await sheet(page).getByRole('link', { name: 'Open in Replays' }).getAttribute('href');
      const evId = +new URL(href, APPS.admin).searchParams.get('event');
      await ctx.close();
      const r = await open('admin', theme, href);
      await waitVideo(r.page); await r.page.waitForTimeout(400);
      const pressed = await r.page.locator('ul button[aria-pressed="true"]').filter({ hasText: 'Unknown student' }).count();
      check('admin: Open in Replays loads that event', r.detailReqs.at(-1) === evId && pressed === 1, `href ${href}, last detail ${r.detailReqs.at(-1)}, selected unknown card ${pressed}`);
      await r.page.screenshot({ path: `${out}/unknown-clip-admin-replays-deeplink-dark.png` });
      // and back: "Identify this student" opens that Unknown's own sheet with the same clip
      await r.page.getByRole('link', { name: 'Identify this student' }).click();
      await sheet(r.page).waitFor({ timeout: 15000 }); await waitVideo(r.page);
      const back = await sheet(r.page).getByRole('link', { name: 'Open in Replays' }).getAttribute('href');
      check('admin: Replays → Identify opens the same Unknown sheet', back === href && (await sheet(r.page).textContent()).includes('Who is this?'), `${r.page.url()} → sheet clip ${back}`);
      await r.ctx.close();
      continue;
    }
    await ctx.close();
  }

  // 2) Teacher Unknowns page: 1440 both themes + 390 phone
  for (const [vp, tag] of [[{ width: 1440, height: 900 }, '1440'], [{ width: 390, height: 844 }, '390']]) {
    for (const theme of ['dark', 'light']) {
      const { page, ctx, errors } = await open('teacher', theme, '/unknowns', { vp });
      if (tag === '390') await page.locator('ul button').filter({ hasText: 'Unknown student' }).first().click();
      else await openFirstUnknown(page);
      await sheet(page).waitFor();
      await waitVideo(page); await page.waitForTimeout(500);
      const p = await probe(await sheet(page).elementHandle());
      await page.screenshot({ path: `${out}/unknown-clip-teacher-${tag}-${theme}.png`, fullPage: false });
      check(`teacher ${tag} ${theme}: clip plays with boxes`, p.readyState >= 2 && p.drawn > 0, JSON.stringify(p));
      check(`teacher ${tag} ${theme}: no console errors`, errors.length === 0, errors.join(' | '));
      await ctx.close();
    }
  }

  // 2b) Teacher: Replays (Unknown filter) → Identify → own Unknowns page with that sheet open
  {
    // open the class + walk-by of a PENDING Unknown in this teacher's classes (a dismissed Unknown
    // rightly has no Identify link, and with 14 days of fixtures the default class may hold only those)
    const [[pu]] = await db.query(`SELECT e.id, e.schedule_id FROM events e JOIN unknown_detections ud ON ud.id = e.unknown_detection_id
      JOIN schedules sc ON sc.id = e.schedule_id JOIN teachers t ON t.id = sc.teacher_id
      WHERE ud.status = 'pending' AND t.email = 'teacher@safewatch.local' ORDER BY e.started_at DESC LIMIT 1`);
    const { page, ctx } = await open('teacher', 'dark', `/replays?schedule=${pu.schedule_id}&event=${pu.id}`);
    await page.getByRole('button', { name: 'Unknown', exact: true }).click();
    await page.locator('ul button').filter({ hasText: 'Unknown student' }).first().click();
    await waitVideo(page);
    await page.getByRole('link', { name: 'Identify this student' }).click();
    await sheet(page).waitFor({ timeout: 15000 }); await waitVideo(page);
    check('teacher: Replays → Identify lands on /unknowns with the sheet open', page.url().includes('/unknowns?') && page.url().includes('open=u'), page.url());
    await ctx.close();
  }

  // 3) Several walk-bys for one Unknown (temporary second event, removed in finally)
  const [[src]] = await db.query("SELECT e.* FROM events e JOIN unknown_detections ud ON ud.id = e.unknown_detection_id WHERE ud.status = 'pending' ORDER BY e.id LIMIT 1");
  const copy = { ...src }; delete copy.id;
  copy.event_key = `${src.event_key}-e2e-second`; copy.started_at = new Date(new Date(src.started_at).getTime() + 90_000); copy.ended_at = new Date(new Date(src.ended_at).getTime() + 90_000);
  const [ins] = await db.query('INSERT INTO events SET ?', [copy]); extraEvent = ins.insertId;
  {
    const { page, ctx } = await open('admin', 'dark', '/attendance');
    await page.getByRole('button', { name: /^Unknown/ }).first().click();
    // the row for unknown 109: open each Unknown until a sheet shows the walk-by switcher
    const rows = page.getByRole('row').filter({ hasText: 'Unknown student' });
    let found = false;
    for (let i = 0; i < await rows.count() && !found; i++) {
      await rows.nth(i).click(); await sheet(page).waitFor();
      if (await sheet(page).getByRole('group', { name: 'Walk-bys' }).count()) {
        found = true;
        await waitVideo(page);
        const before = await sheet(page).getByRole('link', { name: 'Open in Replays' }).getAttribute('href');
        await sheet(page).getByRole('button', { name: 'Walk-by 2' }).click();
        await page.waitForFunction((b) => document.querySelector('[role=dialog] a[href*="/replays"]')?.getAttribute('href') !== b, before);
        await waitVideo(page); await page.waitForTimeout(400);
        const after = await sheet(page).getByRole('link', { name: 'Open in Replays' }).getAttribute('href');
        await page.screenshot({ path: `${out}/unknown-clip-admin-two-walkbys-dark.png` });
        check('two walk-bys: switcher shown, Walk-by 2 loads the second event', after.endsWith(`event=${extraEvent}`), `${before} → ${after}`);
      } else { await page.keyboard.press('Escape'); }
    }
    if (!found) check('two walk-bys: switcher shown', false, 'no sheet had a Walk-bys group');
    await ctx.close();
  }

  // 4) Manual mark: no clip, says why
  {
    const { page, ctx } = await open('admin', 'dark', '/attendance');
    await page.getByRole('row').filter({ hasText: 'Test Student J' }).first().click(); await sheet(page).waitFor();
    await page.waitForTimeout(450); // sheet slide-in finished
    const txt = await sheet(page).textContent();
    await page.screenshot({ path: `${out}/unknown-clip-admin-manual-noclip-dark.png` });
    check('manual mark: "no replay clip" note, no video', txt.includes('Marked by hand, so there is no replay clip') && !(await sheet(page).locator('video').count()));
    await ctx.close();
  }

  // 5) Events API down: the sheet says so (no endless skeleton)
  {
    const { page, ctx } = await open('admin', 'dark', '/attendance', { block: `${API}/api/events/**` });
    await page.getByRole('button', { name: /^Unknown/ }).first().click();
    await openFirstUnknown(page);
    await sheet(page).getByText("Couldn't load this replay").waitFor({ timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(450);
    const ok = await sheet(page).getByText("Couldn't load this replay").count();
    await page.screenshot({ path: `${out}/unknown-clip-admin-api-down-dark.png` });
    check('events API down: error shown in the sheet', ok === 1);
    await ctx.close();
  }
  // 6) D-27: an Unknown's PPE is checked like anyone's (CLAUDE.md detection rules). Make one Unknown's
  //    walk-by lack the eye shield (temporary, restored below); its row and sheet must say so.
  {
    const [[ev]] = await db.query("SELECT e.id, e.ppe_status, e.violations, e.unknown_detection_id FROM events e JOIN unknown_detections ud ON ud.id = e.unknown_detection_id WHERE ud.status = 'pending' ORDER BY e.started_at DESC LIMIT 1");
    d27 = ev;
    await db.query("UPDATE events SET ppe_status = 'NON_COMPLIANT', violations = ? WHERE id = ?", [JSON.stringify(['eyeshield_missing']), ev.id]);
    const { page, ctx } = await open('admin', 'dark', `/attendance?open=u${ev.unknown_detection_id}`);
    await sheet(page).waitFor(); await page.waitForTimeout(450);
    const rowTitles = await page.getByRole('row').filter({ hasText: 'Unknown student' }).first().locator('[title]').evaluateAll((els) => els.map((e) => e.getAttribute('title')));
    const sheetTxt = await sheet(page).textContent();
    await page.screenshot({ path: `${out}/unknown-ppe-admin-violation-dark.png` });
    check('D-27: Unknown row shows its walk-by PPE (eye shield missing)', rowTitles.includes('Eye shield: missing') && rowTitles.includes('Coverall: worn'), JSON.stringify(rowTitles));
    check('D-27: Unknown sheet shows the PPE check', sheetTxt.includes('PPE check') && sheetTxt.includes('Missing'));
    await ctx.close();
  }
} finally {
  if (d27) await db.query('UPDATE events SET ppe_status = ?, violations = ? WHERE id = ?', [d27.ppe_status, d27.violations == null ? null : JSON.stringify(d27.violations), d27.id]);
  if (extraEvent) await db.query('DELETE FROM events WHERE id = ?', [extraEvent]);
  await db.end(); await browser.close();
}
const failed = results.filter((r) => !r).length;
console.log(failed ? `${failed} FAILED of ${results.length}` : `ALL PASS (${results.length})`);
process.exit(failed ? 1 : 0);
