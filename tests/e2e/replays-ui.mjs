// Replays gate: screenshots (1440x900 both themes, teacher 390x844) + live behaviour probes.
// Prints probes (video readyState/currentTime, canvas pixels drawn, alerts); the screenshots must still be
// READ by Claude/a human before a PASS (TRACK-RULES §3). Uses installed Chrome (H.264), fixture data only.
// Usage: node tests/e2e/replays-ui.mjs tests/e2e/out <mode>   mode = shots | unknown | offline | single <label>
import { chromium } from 'playwright';
import fs from 'fs';

const API = process.env.API || 'http://localhost:3001';
const APPS = { admin: process.env.ADMIN || 'http://localhost:3100', teacher: process.env.TEACHER || 'http://localhost:3102' };
const [, , out = 'shots', mode = 'shots', extra = ''] = process.argv;
fs.mkdirSync(out, { recursive: true });

async function token(role) {
  const r = await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) });
  return r.json();
}
const browser = await chromium.launch({ channel: 'chrome' }); // real Chrome: H.264 support, as users have

async function open(role, theme, vp = { width: 1440, height: 900 }, { offline = false } = {}) {
  const { token: t, user } = await token(role);
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: t, url: APPS[role] }, { name: 'user', value: encodeURIComponent(JSON.stringify(user)), url: APPS[role] }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); }); page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));   // prod React reports hydration errors here (D-30)
  if (offline) await page.route(`${API}/**`, (r) => r.abort());
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }).catch(() => {});
  await page.goto(`${APPS[role]}/replays`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  return { page, ctx, errors, token: t };
}

async function probe(page) {
  return page.evaluate(() => {
    const v = document.querySelector('video'); const c = document.querySelector('canvas');
    let drawn = 0;
    if (c) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 16) if (d[i]) drawn++; }
    const hdr = document.querySelector('section .border-b p')?.textContent;
    return { readyState: v?.readyState ?? null, t: v ? +v.currentTime.toFixed(2) : null, w: v?.videoWidth, drawn, header: hdr, alert: document.querySelector('[role=alert]')?.textContent ?? null };
  });
}
const waitVideo = (page) => page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.readyState >= 2 && v.currentTime > 0.5 && !v.seeking; }, null, { timeout: 15000 });

if (mode === 'shots') {
  for (const [role, vp, tag] of [['admin', null, '1440'], ['teacher', null, '1440'], ['teacher', { width: 390, height: 844 }, '390']]) {
    for (const theme of ['dark', 'light']) {
      const { page, ctx, errors } = await open(role, theme, vp ?? undefined);
      await waitVideo(page); await page.waitForTimeout(400);
      const p = await probe(page);
      await page.screenshot({ path: `${out}/replays-${role}-${tag}-${theme}.png`, fullPage: tag === '390' });
      console.log(role, tag, theme, JSON.stringify(p), errors.length ? 'CONSOLE ' + errors.join(' | ') : '');
      if (role === 'admin' && theme === 'dark') {
        // playback: currentTime advances and the overlay follows
        await page.getByRole('button', { name: 'Play', exact: true }).click(); await page.waitForTimeout(1000);
        const p2 = await probe(page); console.log('  after play 1s', JSON.stringify(p2));
        await page.getByRole('button', { name: 'Pause', exact: true }).click();
        await page.getByRole('button', { name: 'Back to the walk-by start' }).click(); await page.waitForTimeout(300);
        console.log('  back to start', JSON.stringify(await probe(page)));
        // violation filter + pick one
        // the empty filter state on a class without violations, then a class that has them
        await page.getByRole('button', { name: 'Lacking PPE', exact: true }).click(); await page.waitForTimeout(300);
        console.log('  empty filter text:', await page.locator('section ul li').first().innerText());
        await page.screenshot({ path: `${out}/replays-admin-1440-dark-emptyfilter.png` });
        // fixtures hold 14 days of sessions: the list is newest first, so take the newest MET 211
        await page.getByRole('button', { name: /^MET 211/ }).first().click(); await page.waitForTimeout(800);
        await page.getByRole('button', { name: 'Lacking PPE', exact: true }).click();
        await page.locator('section ul li button').first().click();
        await waitVideo(page); await page.waitForTimeout(400);
        console.log('  violation', JSON.stringify(await probe(page)));
        await page.screenshot({ path: `${out}/replays-admin-1440-dark-violation.png` });
        // toggle PPE boxes off
        await page.getByLabel('PPE boxes').uncheck(); await page.waitForTimeout(200);
        console.log('  ppe off', JSON.stringify(await probe(page)));
        await page.screenshot({ path: `${out}/replays-admin-1440-dark-ppeoff.png` });
      }
      await ctx.close();
    }
  }
}

if (mode === 'unknown') {
  // teacher opens the in-progress class's pending Unknown, then it gets named via the API: label must change live.
  const { page, ctx, errors, token: t } = await open('teacher', 'dark');
  await waitVideo(page);
  await page.getByRole('button', { name: /^MET 225/ }).first().click();
  await page.getByRole('button', { name: 'Unknown', exact: true }).click(); await page.waitForTimeout(300);
  const card = page.locator('section ul li button').first();
  await card.click(); await waitVideo(page); await page.waitForTimeout(400);
  const before = await probe(page);
  await page.screenshot({ path: `${out}/replays-teacher-1440-dark-unknown.png` });
  const evs = await (await fetch(`${API}/api/events`, { headers: { Authorization: `Bearer ${t}` } })).json();
  const target = evs.filter((e) => e.kind === 'unknown' && e.unknown_status === 'pending').sort((a, b) => a.started_at.localeCompare(b.started_at))[0];
  const name = 'Test Student Mendoza (Fixture)';
  const r = await fetch(`${API}/api/unknowns/${target.unknown_detection_id}/enroll`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }, body: JSON.stringify({ name, student_number: 'FX-LIVE-0001' }) });
  console.log('enroll', r.status, 'event', target.id);
  await page.waitForFunction((n) => document.body.innerText.includes(n), name, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(500);
  const after = await probe(page);
  console.log('class card after:', (await page.getByRole('button', { name: /^MET 225/ }).first().innerText()).split('\n').join(' | '));
  await page.screenshot({ path: `${out}/replays-teacher-1440-dark-named.png` });
  console.log('before', JSON.stringify(before)); console.log('after ', JSON.stringify(after), errors.join(' | '));
  await ctx.close();
}

if (mode === 'offline') {
  const { page, ctx } = await open('admin', 'dark', undefined, { offline: true });
  await page.waitForTimeout(1500);
  console.log('offline', JSON.stringify(await probe(page)));
  await page.screenshot({ path: `${out}/replays-admin-1440-dark-offline.png` });
  await ctx.close();
}

if (mode === 'single') {
  // current DB state, admin dark, selecting the class whose button matches <extra>
  const { page, ctx, errors } = await open('admin', 'dark');
  await page.waitForTimeout(800);
  if (extra) await page.getByRole('button', { name: new RegExp(extra) }).first().click();
  await page.waitForTimeout(1500);
  console.log('single', extra, JSON.stringify(await probe(page)), errors.join(' | '));
  await page.screenshot({ path: `${out}/replays-admin-1440-dark-${extra.replace(/\W+/g, '') || 'x'}.png` });
  await ctx.close();
}
await browser.close();
