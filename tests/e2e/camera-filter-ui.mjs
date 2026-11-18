// Replays camera filter (owner 2026-11-19: "add a filter to filter both perspectives in replays"), in Chrome against
// the LIVE dev API: a fixture class with walk-bys on two cameras (deploy/dev-hosts/vf-dev-twocam.ps1 apply; fixture
// data only). Proves: the camera chips are the class's cameras; picking one leaves exactly that camera's cards (count =
// the API's), it combines with the kind filter, 'All cameras' brings every card back; both themes + 390 px; no errors.
// Usage: node tests/e2e/camera-filter-ui.mjs <outdir>   (env: API, ADMIN, TEACHER, SCHEDULE = the fixture class id)
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const API = process.env.API || 'http://localhost:3001';
const ADMIN = process.env.ADMIN || 'http://localhost:3100';
const TEACHER = process.env.TEACHER || 'http://localhost:3102';
const SCHEDULE = Number(process.env.SCHEDULE);
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
if (!SCHEDULE) { console.log('FAIL  SCHEDULE env (the two-camera fixture class) is required'); process.exit(1); }
const login = async (role) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json());
const admin = await login('admin');
const teacher = await login('teacher');
const evRes = await (await fetch(`${API}/api/events?schedule_id=${SCHEDULE}`, { headers: { Authorization: `Bearer ${admin.token}` } })).json();
const events = Array.isArray(evRes) ? evRes : evRes.events;
const byCam = new Map();
for (const e of events) byCam.set(e.camera_id, { name: e.camera_name, n: (byCam.get(e.camera_id)?.n || 0) + 1 });
check('API: the fixture class has walk-bys on 2+ cameras', byCam.size >= 2, [...byCam].map(([id, c]) => `${id}:${c.n}`).join(' '));
const clean = (n) => n.replace(/^\[FX\]\s*/, '');

const browser = await chromium.launch({ channel: 'chrome' });
async function open(app, auth, theme, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: auth.token, url: app }, { name: 'user', value: encodeURIComponent(JSON.stringify(auth.user)), url: app }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));
  await page.goto(`${app}/replays?schedule=${SCHEDULE}`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  await page.waitForSelector('ul[aria-label="Walk-bys"] > li > button', { timeout: 20000 }).catch(() => {});
  return { page, ctx, errors };
}
const cards = (page) => page.locator('ul[aria-label="Walk-bys"] > li > button').count();

for (const [app, auth, who] of [[ADMIN, admin, 'admin'], [TEACHER, teacher, 'teacher']]) {
  const allowed = (await fetch(`${API}/api/events?schedule_id=${SCHEDULE}`, { headers: { Authorization: `Bearer ${auth.token}` } })).status === 200;
  if (!allowed) { console.log(`SKIP  ${who}: not their class (API ${who} 403)`); continue; }
  const runs = who === 'admin' ? [['dark', undefined], ['light', undefined]] : [['dark', undefined], ['light', { width: 390, height: 844 }]];
  for (const [theme, vp] of runs) {
    const tag = `[${who} ${theme}${vp ? ' ' + vp.width : ''}]`;
    const o = await open(app, auth, theme, vp);
    const group = o.page.getByRole('group', { name: 'Filter by camera' });
    const chips = (await group.getByRole('button').allInnerTexts()).map((t) => t.trim());
    const want = ['All cameras', ...[...byCam].sort((a, b) => a[0] - b[0]).map(([, c]) => clean(c.name))];
    check(`${tag} camera chips = All + the class's cameras`, chips.join('|') === want.join('|'), chips.join('|'));
    check(`${tag} All cameras: every walk-by`, (await cards(o.page)) === events.length, `${await cards(o.page)} / ${events.length}`);
    for (const [id, c] of byCam) {
      await group.getByRole('button', { name: clean(c.name), exact: true }).click();
      const n = await cards(o.page);
      const names = (await o.page.locator('ul[aria-label="Walk-bys"] > li > button span.text-xs').allInnerTexts()).filter((t) => t.includes(" · "));
      check(`${tag} camera ${id} -> ${c.n} cards, all from that camera`, n === c.n && names.length === c.n && names.every((t) => t.includes(c.name)), `${n} cards`);
    }
    // combines with the kind filter
    const [cid, c0] = [...byCam][0];
    await group.getByRole('button', { name: clean(c0.name), exact: true }).click();
    await o.page.getByRole('group', { name: 'Filter walk-bys' }).getByRole('button', { name: 'Unknown', exact: true }).click();
    const wantU = events.filter((e) => e.camera_id === cid && e.kind === 'unknown').length;
    const gotU = await cards(o.page);
    check(`${tag} Unknown + camera ${cid} -> ${wantU} (combined filter)`, wantU === 0 ? gotU === 0 && await o.page.getByText('No walk-bys match this filter.').isVisible() : gotU === wantU, `${gotU}`);
    await o.page.getByRole('button', { name: 'All', exact: true }).click();
    await group.getByRole('button', { name: 'All cameras' }).click();
    check(`${tag} back to All: every walk-by`, (await cards(o.page)) === events.length);
    // a camera picked, then the shot
    await group.getByRole('button', { name: clean([...byCam][1][1].name), exact: true }).click();
    const sideways = await o.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(`${tag} no sideways scroll`, !sideways);
    await o.page.screenshot({ path: path.join(out, `camera-filter-${who}-${theme}${vp ? '-' + vp.width : ''}.png`), fullPage: false });
    check(`${tag} no console errors`, o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }
}
await browser.close();
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
