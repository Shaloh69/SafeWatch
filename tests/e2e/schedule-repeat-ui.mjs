// Repeating schedules + semesters in the admin console (R-2, owner 2026-11-26), in Chrome against the LIVE dev API.
// Fixture rows only (a [FX] camera, 2031 dates), removed at the end.
// Proves: Settings -> Semesters adds a semester and lists it; the new-schedule form's 'Repeat every week' with the MWF
// shortcut and an end date previews the right count and range, offers 'End of the semester' for a date inside one,
// and creating makes exactly those classes (read back from the API); toast names the range. Shots: both themes.
// Usage: node tests/e2e/schedule-repeat-ui.mjs <outdir>   (env: API, ADMIN)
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
const call = async (method, p, body) => {
  const r = await fetch(`${API}${p}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` }, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.json(); } catch { /* empty */ }
  return { s: r.status, json };
};
const camName = `[FX] Repeat UI cam ${process.pid}`;
const cam = (await call('POST', '/api/cameras', { name: camName, location: 'e2e' })).json?.id;
const browser = await chromium.launch({ channel: 'chrome' });
const SEM = `[FX] Sem UI ${process.pid}`;

async function open(route, theme) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: 'token', value: auth.token, url: ADMIN }, { name: 'user', value: encodeURIComponent(JSON.stringify(auth.user)), url: ADMIN }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
  await page.goto(`${ADMIN}${route}`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  return { page, ctx, errors };
}

try {
  // ---- Settings -> Semesters
  {
    const o = await open('/settings', 'dark');
    await o.page.getByRole('button', { name: /Semesters/ }).click();
    await o.page.getByLabel('Name').fill(SEM);
    await o.page.getByLabel('Starts').fill('2031-08-04');
    await o.page.getByLabel('Ends').fill('2031-12-19');
    await o.page.getByRole('button', { name: 'Add semester' }).click();
    const listed = await o.page.getByText(SEM).waitFor({ timeout: 10000 }).then(() => true, () => false);
    check('Settings: a semester added in the form appears in the list', listed);
    await o.page.screenshot({ path: path.join(out, 'semesters-dark.png') });
    check('Settings: no console errors', o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }

  // ---- the repeat in the new-schedule form, both themes (dark creates, light only previews)
  for (const theme of ['dark', 'light']) {
    const o = await open('/schedules', theme);
    await o.page.getByRole('button', { name: /New schedule|Add schedule|Add a class/i }).first().click();
    const sheet = o.page.getByRole('dialog');
    await sheet.waitFor();
    const selects = sheet.locator('select');
    await selects.nth(0).selectOption({ index: 1 });
    const teacherOpt = await selects.nth(1).locator('option', { hasText: 'Dev Teacher' }).first().getAttribute('value');
    await selects.nth(1).selectOption(teacherOpt);
    await sheet.locator('input[type="date"]').first().fill('2031-12-01');
    await sheet.getByRole('button', { name: camName }).click();
    await sheet.getByLabel('Repeat every week').check();
    await sheet.getByRole('button', { name: 'MWF', exact: true }).click();
    const sem = await sheet.getByText(new RegExp(`End of the semester.*${SEM.replace(/[[\]]/g, '\\$&')}`)).isVisible().catch(() => false);
    check(`[${theme}] 'End of the semester' offered with the semester that covers the date`, sem);
    await sheet.getByLabel('Repeat until').fill('2031-12-12');
    const preview = await sheet.getByText(/Creates 6 classes, 2031-12-01 to 2031-12-12/).isVisible().catch(() => false);
    check(`[${theme}] preview: MWF Dec 1-12 = 6 classes`, preview);
    const pressed = await sheet.getByRole('group', { name: 'Repeat on' }).locator('[aria-pressed="true"]').allInnerTexts();
    check(`[${theme}] MWF shortcut ticks Mon, Wed, Fri`, pressed.join(',') === 'Mon,Wed,Fri', pressed.join(','));
    const btn = sheet.getByRole('button', { name: 'Create 6 classes' });
    check(`[${theme}] the button says how many it creates`, await btn.isVisible());
    await sheet.getByRole('group', { name: 'Repeat on' }).scrollIntoViewIfNeeded();
    await sheet.screenshot({ path: path.join(out, `repeat-form-${theme}.png`) });
    if (theme === 'dark') {
      await btn.click();
      const toast = await o.page.getByText(/6 classes created, 2031-12-01 to 2031-12-12/).waitFor({ timeout: 15000 }).then(() => true, () => false);
      check('creating shows the toast with the range', toast);
      const made = (await call('GET', '/api/schedules')).json.filter((x) => JSON.stringify(typeof x.camera_ids === 'string' ? JSON.parse(x.camera_ids) : x.camera_ids) === JSON.stringify([cam]));
      const dates = made.map((x) => String(x.session_date).slice(0, 10)).sort();
      check('the API holds exactly the 6 MWF classes', JSON.stringify(dates) === JSON.stringify(['2031-12-01', '2031-12-03', '2031-12-05', '2031-12-08', '2031-12-10', '2031-12-12']), dates.join(','));
    }
    check(`[${theme}] no console errors`, o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }
} finally {
  await browser.close();
  const all = (await call('GET', '/api/schedules')).json ?? [];
  for (const x of all.filter((x) => JSON.stringify(typeof x.camera_ids === 'string' ? JSON.parse(x.camera_ids) : x.camera_ids) === JSON.stringify([cam]))) await call('DELETE', `/api/schedules/${x.id}`);
  for (const s of ((await call('GET', '/api/semesters')).json ?? []).filter((s) => s.name === SEM)) await call('DELETE', `/api/semesters/${s.id}`);
  if (cam) await call('DELETE', `/api/cameras/${cam}`);
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
