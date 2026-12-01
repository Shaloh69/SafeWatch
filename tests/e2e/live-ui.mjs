// Replays -> Live | Recordings bar (owner 2026-11-17, R-14 amended), in Chrome against the LIVE dev API and a dev
// MediaMTX fed with a synthetic test pattern (never a person): deploy/dev-hosts/vf-dev-media.ps1 + a lavfi publisher.
// Proves the video PLAYS (currentTime advances), not just that a tile is drawn; the teacher sees exactly the cameras
// the API allows; Recordings still shows the class list; no console errors. Shots: both themes + teacher 390.
// Usage: node tests/e2e/live-ui.mjs <outdir>   (env: API, ADMIN, TEACHER, LIVE_CAM = the publishing dev camera id)
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const API = process.env.API || 'http://localhost:3001';
const ADMIN = process.env.ADMIN || 'http://localhost:3100';
const TEACHER = process.env.TEACHER || 'http://localhost:3102';
const LIVE_CAM = Number(process.env.LIVE_CAM || 1);
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const login = async (role) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json());
const browser = await chromium.launch({ channel: 'chrome' });
const admin = await login('admin');
const teacher = await login('teacher');

async function open(app, auth, route, theme, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: auth.token, url: app }, { name: 'user', value: encodeURIComponent(JSON.stringify(auth.user)), url: app }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));
  await page.goto(`${app}${route}`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  return { page, ctx, errors };
}
const playing = (page, id, secs = 2) => page.waitForFunction(([i, s]) => {
  const v = document.querySelector(`[data-testid="live-video-${i}"]`);
  return v && v.currentTime > s && !v.paused;
}, [id, secs], { timeout: 45000 }).then(() => true, () => false);
const currentTime = (page, id) => page.evaluate((i) => document.querySelector(`[data-testid="live-video-${i}"]`)?.currentTime ?? -1, id);

// ---- admin, both themes
for (const theme of ['dark', 'light']) {
  const o = await open(ADMIN, admin, '/replays', theme);
  const tabs = await o.page.getByRole('tab').allInnerTexts();
  check(`[${theme}] bar shows Live then Recordings`, tabs.map((t) => t.trim()).join('|') === 'Live|Recordings', tabs.join('|'));
  check(`[${theme}] Recordings is the default (class list shown)`, await o.page.getByText('Recorded classes').isVisible());
  await o.page.getByRole('tab', { name: 'Live' }).click();
  check(`[${theme}] Live tab puts ?tab=live in the URL`, o.page.url().includes('tab=live'));
  const ok = await playing(o.page, LIVE_CAM);
  const t1 = await currentTime(o.page, LIVE_CAM); await o.page.waitForTimeout(2500); const t2 = await currentTime(o.page, LIVE_CAM);
  check(`[${theme}] camera ${LIVE_CAM} video plays and advances`, ok && t2 > t1, `currentTime ${t1.toFixed(1)} -> ${t2.toFixed(1)}`);
  // realtime (owner 2026-11-17): low-latency HLS -> near the live edge, and a real frame rate >= 15 fps
  await o.page.waitForTimeout(3000);
  const lat = Number(await o.page.getAttribute(`[data-testid="live-video-${LIVE_CAM}"]`, 'data-latency'));
  check(`[${theme}] live latency < 3.5 s (low-latency HLS)`, Number.isFinite(lat) && lat > 0 && lat < 3.5, `${lat} s`);
  const f0 = await o.page.evaluate((i) => document.querySelector(`[data-testid="live-video-${i}"]`).getVideoPlaybackQuality().totalVideoFrames, LIVE_CAM);
  await o.page.waitForTimeout(4000);
  const f1 = await o.page.evaluate((i) => document.querySelector(`[data-testid="live-video-${i}"]`).getVideoPlaybackQuality().totalVideoFrames, LIVE_CAM);
  check(`[${theme}] decoded frame rate >= 15 fps`, (f1 - f0) / 4 >= 15, `${((f1 - f0) / 4).toFixed(1)} fps`);
  check(`[${theme}] LIVE pill + Streaming status on the tile`, await o.page.getByText('LIVE', { exact: true }).first().isVisible() && await o.page.getByText('Streaming').first().isVisible());
  await o.page.screenshot({ path: path.join(out, `admin-replays-live-${theme}.png`) });
  if (theme === 'dark') {
    await o.page.getByRole('tab', { name: 'Recordings' }).click();
    check('Recordings tab brings the class list back', await o.page.getByText('Recorded classes').isVisible() && !o.page.url().includes('tab=live'));
  }
  check(`[${theme}] no console errors`, o.errors.length === 0, o.errors.join(' | '));
  await o.ctx.close();
}

// ---- teacher: exactly what the API allows right now
const allowed = (await (await fetch(`${API}/api/live/cameras`, { headers: { Authorization: `Bearer ${teacher.token}` } })).json()).cameras.map((c) => c.id);
for (const [theme, vp, name] of [['dark', { width: 1440, height: 900 }, 'teacher-replays-live-dark.png'], ['light', { width: 390, height: 844 }, 'teacher-replays-live-390-light.png']]) {
  const o = await open(TEACHER, teacher, '/replays?tab=live', theme, vp);
  await o.page.waitForSelector('[aria-label="Live cameras"]');
  await o.page.waitForTimeout(1500);
  const tiles = await o.page.locator('[data-testid^="live-video-"]').count();
  check(`[teacher ${vp.width}] tiles = the API's allowed cameras (${allowed.join(',') || 'none'})`, tiles === allowed.length, `${tiles} tiles`);
  if (allowed.includes(LIVE_CAM)) check(`[teacher ${vp.width}] their class camera plays`, await playing(o.page, LIVE_CAM));
  else check(`[teacher ${vp.width}] empty state says no class is on`, await o.page.getByText('None of your classes is on right now').isVisible());
  const sideways = await o.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(`[teacher ${vp.width}] no sideways scroll`, !sideways);
  await o.page.screenshot({ path: path.join(out, name) });
  check(`[teacher ${vp.width}] no console errors`, o.errors.length === 0, o.errors.join(' | '));
  await o.ctx.close();
}

await browser.close();
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
