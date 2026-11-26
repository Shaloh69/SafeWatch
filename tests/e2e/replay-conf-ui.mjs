// Replay box labels show the detector's confidence (owner 2026-11-26), in Chrome against the LIVE dev API.
// Records every canvas fillText the replay player draws (wrapped before the page loads), and checks the labels against
// the confidences in the API's own box JSON for that walk-by: the subject's tag, each PPE item tag and other people's
// boxes carry a percentage that is one of the real `conf` values (rounded). Shots: dark, light, 390 px.
// Usage: node tests/e2e/replay-conf-ui.mjs <outdir>   (env: API, ADMIN)
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const API = process.env.API || 'http://localhost:3001';
const ADMIN = process.env.ADMIN || 'http://localhost:3100';
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const auth = await (await fetch(`${API}/api/auth/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@safewatch.local', password: 'password123' }) })).json();
const get = async (p) => (await fetch(`${API}${p}`, { headers: { Authorization: `Bearer ${auth.token}` } })).json();

// a dev walk-by whose box JSON has the subject's PPE items AND another person (so every label kind is drawn)
let ev = null;
for (const sc of (await get('/api/schedules')).filter((s) => /\[FX\]/.test(s.class_name)).slice(-30)) {
  const list = await get(`/api/events?schedule_id=${sc.id}`);
  for (const e of (Array.isArray(list) ? list : list.events ?? []).slice(0, 6)) {
    const d = await get(`/api/events/${e.id}`);
    const boxes = (d.annotations?.frames ?? []).flatMap((f) => f.boxes);
    const subj = new Set(boxes.filter((b) => b.subject).map((b) => b.track));
    if (boxes.some((b) => b.cls !== 'person' && subj.has(b.track)) && boxes.some((b) => b.cls === 'person' && !subj.has(b.track))) { ev = { d, sc }; break; }
  }
  if (ev) break;
}
check('found a dev walk-by with PPE items and another person', !!ev, ev ? `event ${ev.d.id}` : '');
const boxes = (ev?.d.annotations?.frames ?? []).flatMap((f) => f.boxes);
const subjTracks = new Set(boxes.filter((b) => b.subject).map((b) => b.track));
const pcts = (pred) => new Set(boxes.filter(pred).map((b) => `${Math.round(b.conf * 100)}%`));
const subjPerson = pcts((b) => b.cls === 'person' && subjTracks.has(b.track));
const subjItem = pcts((b) => b.cls !== 'person' && subjTracks.has(b.track));
const otherAny = pcts((b) => !subjTracks.has(b.track));

const browser = await chromium.launch({ channel: 'chrome' });
for (const [theme, vp] of [['dark', { width: 1440, height: 900 }], ['light', { width: 1440, height: 900 }], ['dark', { width: 390, height: 844 }]]) {
  if (!ev) break;
  const tag = `[${theme} ${vp.width}]`;
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.addCookies([{ name: 'token', value: auth.token, url: ADMIN }, { name: 'user', value: encodeURIComponent(JSON.stringify(auth.user)), url: ADMIN }]);
  await ctx.addInitScript((th) => {
    try { localStorage.setItem('sw-theme', th); } catch {}
    window.__drawn = new Set();
    const orig = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { window.__drawn.add(String(t)); return orig.call(this, t, ...a); };
  }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
  await page.goto(`${ADMIN}/replays?schedule=${ev.sc.id}&event=${ev.d.id}`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  await page.getByRole('button', { name: 'Play' }).first().click().catch(() => {});
  await page.waitForTimeout(6000);   // let the clip play through its frames
  const drawn = await page.evaluate(() => [...window.__drawn]);
  if (process.env.DEBUG_DRAWN) console.log('DRAWN', JSON.stringify(drawn));
  const label = ev.d.kind === 'unknown' ? 'Unknown' : ev.d.label;
  const subjTag = drawn.filter((t) => t.startsWith(label) && /· \d+%$/.test(t));
  check(`${tag} subject tag ends with a real confidence`, subjTag.length > 0 && subjTag.every((t) => subjPerson.has(t.match(/(\d+%)$/)[1])), subjTag.slice(0, 2).join(' | '));
  if (vp.width >= 640) {
    const items = drawn.filter((t) => /(✓|✗) \d+%$/.test(t));
    check(`${tag} PPE item tags carry a real confidence`, items.length > 0 && items.every((t) => subjItem.has(t.match(/(\d+%)$/)[1])), items.slice(0, 3).join(' | '));
    const others = drawn.filter((t) => /^Other person · \d+%$/.test(t) || /^\d+%$/.test(t));
    check(`${tag} other people's boxes show their confidence`, others.length > 0 && others.every((t) => otherAny.has(t.match(/(\d+%)$/)[1])), others.slice(0, 3).join(' | '));
  } else {
    check(`${tag} phone width: no item tags (compact), subject tag still has the %`, !drawn.some((t) => /(✓|✗) \d+%$/.test(t)) && subjTag.length > 0);
  }
  await page.locator('video').first().evaluate((v) => v.pause()).catch(() => {});
  await page.locator('video').first().evaluate((v) => { v.currentTime = Math.min(v.duration || 2, 2.4); }).catch(() => {});
  await page.waitForTimeout(800);
  await page.locator('video').first().locator('xpath=..').screenshot({ path: path.join(out, `replay-conf-${theme}-${vp.width}.png`) }).catch(() => page.screenshot({ path: path.join(out, `replay-conf-${theme}-${vp.width}.png`) }));
  check(`${tag} no console errors`, errors.length === 0, errors.join(' | '));
  await ctx.close();
}
await browser.close();
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
