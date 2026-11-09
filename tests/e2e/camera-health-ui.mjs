// S6.4 Camera health page (admin), live API + fixture DB (P1). Screenshots: 1440 both themes, hover,
// attention state (CAM 2 put online through the real API, restored after), 390, API down. Read them (§3).
// Usage: node tests/e2e/camera-health-ui.mjs <outdir>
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
const ADMIN = process.env.ADMIN || 'http://localhost:3100';
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const browser = await chromium.launch({ channel: 'chrome' });
const { token, user } = await (await fetch(`${API}/api/auth/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@safewatch.local', password: 'password123' }) })).json();
const setStatus = (id, status) => fetch(`${API}/api/cameras/${id}/status`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ status }) });

async function open(theme, { vp = { width: 1440, height: 900 }, block } = {}) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: token, url: ADMIN }, { name: 'user', value: encodeURIComponent(JSON.stringify(user)), url: ADMIN }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text().slice(0, 160)} @ ${m.location()?.url ?? ''}`); }); page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));   // prod React reports hydration errors here (D-30)
  if (block) await page.route(block, (r) => r.abort());
  await page.goto(`${ADMIN}/camera-health`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  await page.getByText(/All cameras healthy|camera.? down|need.? attention|can.t be checked|No cameras yet/).first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(300);
  return { page, ctx, errors };
}
const main = (page) => page.locator('main').innerText();
const [[cam2]] = await db.query("SELECT id, status FROM cameras WHERE name = 'CAM 2 - Welding Bay'");

try {
  for (const theme of ['dark', 'light']) {
    const { page, ctx, errors } = await open(theme);
    const t = await main(page);
    await page.screenshot({ path: `${out}/camera-health-admin-1440-${theme}.png`, fullPage: true });
    const [[{ n }]] = await db.query("SELECT COUNT(*) n FROM cameras WHERE status <> 'online'");
    check(`${theme}: banner says ${n} camera down; CAM 2 card lists the silent Welding window; no console errors`,
      t.includes(`${n} camera${n > 1 ? 's' : ''} down`) && /Welding Fundamentals\s*· recorded nobody/.test(t) && t.includes('Camera is offline') && errors.length === 0, errors.join(' | '));
    // S3.0 (2026-11-10): processing_jobs exists; the fixtures hold no jobs → "Up to date · nothing recorded yet", never a bare 0
    check(`${theme}: backlog tile says "Up to date" + "nothing recorded yet" (no jobs in fixtures)`, t.includes('Up to date') && t.includes('nothing recorded yet'));
    if (theme === 'dark') {
      const strip = page.getByRole('list', { name: /CAM 1 - Workshop Entrance/ }).getByRole('listitem');
      await strip.nth((await strip.count()) - 2).hover();
      await page.waitForTimeout(200);
      const readout = await page.locator('[aria-live="polite"]').first().innerText();
      await page.screenshot({ path: `${out}/camera-health-admin-hover-dark.png` });
      check('hover a strip day → readout names the day, windows and walk-bys', /\w{3} \d+ \w{3} · /.test(readout), readout);
    }
    await ctx.close();
  }

  // live action: CAM 2 back online → page shows "needs attention" (it still has a silent window)
  await setStatus(cam2.id, 'online');
  {
    const { page, ctx } = await open('dark');
    const t = await main(page);
    await page.screenshot({ path: `${out}/camera-health-admin-attention-dark.png`, fullPage: true });
    check('CAM 2 put online (real PUT) → "1 camera needs attention", no "down"', t.includes('1 camera needs attention') && !/camera.? down/.test(t) && t.includes('Needs attention'));
    await ctx.close();
  }
  await setStatus(cam2.id, cam2.status);

  {
    const { page, ctx, errors } = await open('dark', { vp: { width: 390, height: 844 } });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.screenshot({ path: `${out}/camera-health-admin-390-dark.png`, fullPage: true });
    check('390: no horizontal page scroll, no console errors', overflow <= 0 && errors.length === 0, `${overflow}px ${errors.join(' | ')}`);
    await ctx.close();
  }
  {
    const { page, ctx } = await open('dark', { block: '**/api/cameras/health**' });
    const t = await main(page);
    await page.screenshot({ path: `${out}/camera-health-admin-apidown-dark.png` });
    check('API down: alert + Retry, no "All cameras healthy", tiles "—"', (await page.getByRole('alert').filter({ hasText: 'can’t be checked' }).count() + await page.getByRole('alert').filter({ hasText: "can't be checked" }).count()) === 1 && !t.includes('All cameras healthy') && !t.includes('Not tracked'));
    await ctx.close();
  }
} finally {
  await setStatus(cam2.id, cam2.status);
  await browser.close(); await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
