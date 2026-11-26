// Detail sheet PPE items (2026-11-19 owner screenshot: an undetermined walk-by listed every item 'Not checked'), in
// Chrome against the LIVE dev API (fixture data). Finds walk-bys whose frames show an item proper, opens THAT walk-by in
// the Database sheet, and proves each item reads what its frames + stored verdict say: Missing = in the verdict's
// violations, Worn = seen proper on the subject's track, else 'Not seen'. Both apps; shots dark + light.
// Usage: node tests/e2e/ppe-items-ui.mjs <outdir>   (env: API, ADMIN, TEACHER)
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const API = process.env.API || 'http://localhost:3001';
const ADMIN = process.env.ADMIN || 'http://localhost:3100';
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const admin = await (await fetch(`${API}/api/auth/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@safewatch.local', password: 'password123' }) })).json();
const get = async (p) => (await fetch(`${API}${p}`, { headers: { Authorization: `Bearer ${admin.token}` } })).json();

// expected per item, computed independently from the API's own detail (same rule as the worker)
function expected(d) {
  const proper = {};
  for (const f of d.annotations?.frames ?? []) {
    const subj = new Set(f.boxes.filter((b) => b.cls === 'person' && b.subject).map((b) => b.track));
    const cats = {};
    for (const b of f.boxes) {
      const m = /^(eyeshield|upper_ppe|lower_ppe|steel_toe)_(proper|improper)$/.exec(b.cls);
      if (m && subj.has(b.track) && cats[m[1]] !== 'improper') cats[m[1]] = m[2];
    }
    for (const [c, st] of Object.entries(cats)) if (st === 'proper') proper[c] = true;
  }
  // a violation names its item by prefix in both the current (*_improper) and the older (*_missing) naming
  const v = d.violations ?? [];
  const named = (...pre) => v.some((x) => pre.some((p) => x.startsWith(p)));
  const st = (miss, worn) => (miss ? 'Missing' : worn ? 'Worn' : 'Not seen');
  return { Coverall: st(named('upper', 'lower', 'coverall'), proper.upper_ppe && proper.lower_ppe),
           'Eye shield': st(named('eyeshield', 'eye'), proper.eyeshield), 'Steel-toe': st(named('steel', 'boot', 'shoe'), proper.steel_toe) };
}

// candidates: dev events (fixture classes) whose stored verdict is UNKNOWN or NON_COMPLIANT and that saw an item proper
const schedules = await get('/api/schedules');
const picks = [];
for (const sc of schedules.filter((s) => /\[FX\]/.test(s.class_name)).slice(-40)) {
  const evs = await get(`/api/events?schedule_id=${sc.id}`);
  for (const e of (Array.isArray(evs) ? evs : evs.events ?? [])) {
    if (picks.length >= 2 || !(e.attendance_log_id || e.unknown_detection_id)) continue;
    const d = await get(`/api/events/${e.id}`);
    const x = expected(d);
    if (Object.values(x).includes('Worn') && d.ppe_status !== 'COMPLIANT' && !picks.some((p) => p.d.ppe_status === d.ppe_status)) picks.push({ d, x, sc });
  }
  if (picks.length >= 2) break;
}
check('found dev walk-bys that saw an item worn without a Full PPE verdict', picks.length >= 1, picks.map((p) => `event ${p.d.id} ${p.d.ppe_status}`).join(', '));

const browser = await chromium.launch({ channel: 'chrome' });
for (const [i, { d, x, sc }] of picks.entries()) {
  for (const theme of i === 0 ? ['dark', 'light'] : ['dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addCookies([{ name: 'token', value: admin.token, url: ADMIN }, { name: 'user', value: encodeURIComponent(JSON.stringify(admin.user)), url: ADMIN }]);
    await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
    const open = d.unknown_detection_id ? `u${d.unknown_detection_id}` : `a${d.attendance_log_id}`;
    await page.goto(`${ADMIN}/attendance?schedule=${sc.id}&open=${open}`, { waitUntil: 'networkidle' });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    const sheet = page.getByRole('dialog');
    await sheet.waitFor({ timeout: 20000 });
    // the walk-by tab whose 'Open in Replays' link points at this event
    const tabs = sheet.getByRole('group', { name: 'Walk-bys' }).getByRole('button');
    const nTabs = await tabs.count();
    for (let t = 0; t < Math.max(1, nTabs); t++) {
      if (nTabs) await tabs.nth(t).click();
      await page.waitForTimeout(800);
      if ((await sheet.getByRole('link', { name: 'Open in Replays' }).getAttribute('href'))?.includes(`event=${d.id}`)) break;
    }
    await page.waitForFunction(() => /Worn|Missing|Not seen/.test(document.querySelector('[role="dialog"]')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {});
    const got = {};
    for (const item of Object.keys(x)) {
      const li = sheet.locator('li', { hasText: item }).first();
      got[item] = (await li.innerText()).replace(item, '').trim();
    }
    const tag = `[${theme}] event ${d.id} (${d.ppe_status}, ${d.unknown_detection_id ? 'Unknown' : 'student'})`;
    check(`${tag} items = frames + stored verdict`, Object.keys(x).every((k) => got[k] === x[k]), JSON.stringify(got));
    check(`${tag} an item seen worn says Worn (not 'Not checked')`, Object.values(got).includes('Worn') && !Object.values(got).includes('Not checked'));
    if (d.ppe_status === 'NON_COMPLIANT') check(`${tag} a Lacking-PPE walk-by lists at least one item Missing`, Object.values(got).includes('Missing'), JSON.stringify(d.violations));
    await sheet.screenshot({ path: path.join(out, `ppe-items-${d.id}-${theme}.png`) });
    check(`${tag} no console errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
}
await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
