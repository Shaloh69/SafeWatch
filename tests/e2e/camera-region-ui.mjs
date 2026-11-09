// D-18 entrance region editor (admin Cameras), live API + fixture DB (P1). Draw → save → DB; reopen; drag; clear
// to the whole frame; camera without replays → blank outline. Restores both cameras' regions in finally.
// Usage: node tests/e2e/camera-region-ui.mjs <outdir>     (env: API, ADMIN, DB_*)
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
const { token, user } = await (await fetch(`${API}/api/auth/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@safewatch.local', password: 'password123' }) })).json();
const [[cam1]] = await db.query("SELECT id, entrance_region FROM cameras WHERE name = 'CAM 1 - Workshop Entrance'");
const [[cam2]] = await db.query("SELECT id, entrance_region FROM cameras WHERE name = 'CAM 2 - Welding Bay'");
const [[ev2]] = await db.query('SELECT COUNT(*) n FROM events WHERE camera_id = ?', [cam2.id]);
const stored = async (id) => { const [[r]] = await db.query('SELECT entrance_region r FROM cameras WHERE id = ?', [id]); return r.r ? JSON.parse(r.r) : null; };
const browser = await chromium.launch({ channel: 'chrome' });

async function open(theme) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: token, url: ADMIN }, { name: 'user', value: encodeURIComponent(JSON.stringify(user)), url: ADMIN }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));
  await page.goto(`${ADMIN}/cameras`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  await page.getByTestId(`region-state-${cam1.id}`).waitFor({ timeout: 20000 });
  return { page, ctx, errors };
}
const editBtn = (page, id) => page.getByTestId(`region-state-${id}`).locator('xpath=ancestor::div[1]').getByRole('button');

try {
  await db.query('UPDATE cameras SET entrance_region = NULL WHERE id IN (?, ?)', [cam1.id, cam2.id]);
  const CLICKS = [[0.2, 0.62], [0.8, 0.62], [0.98, 0.98], [0.02, 0.98]];
  for (const theme of ['dark', 'light']) {
    const { page, ctx, errors } = await open(theme);
    check(`[${theme}] card says "Whole frame" when no region`, (await page.getByTestId(`region-state-${cam1.id}`).innerText()) === 'Whole frame');
    await editBtn(page, cam1.id).click();
    const stage = page.getByTestId('region-stage');
    await stage.waitFor();
    await page.waitForTimeout(500);   // sheet slide-in
    await page.getByTestId('region-source').getByText(/newest replay|blank outline/).waitFor({ timeout: 15000 });
    await page.waitForTimeout(800);   // let the frame seek land
    const box = await stage.boundingBox();
    for (const [x, y] of CLICKS) await page.mouse.click(box.x + x * box.width, box.y + y * box.height);
    check(`[${theme}] 4 corners drawn`, (await page.getByTestId('region-count').innerText()) === '4 corners');
    check(`[${theme}] background = a frame of the newest replay (CAM 1 has events)`, /newest replay/.test(await page.getByTestId('region-source').innerText()));
    await page.screenshot({ path: path.join(out, `admin-cameras-region-editor-${theme}.png`) });
    await page.getByRole('button', { name: 'Save region' }).click();
    await page.getByTestId(`region-state-${cam1.id}`).getByText('4 corners').waitFor({ timeout: 10000 });
    const r = await stored(cam1.id);
    check(`[${theme}] DB = the 4 clicked points (±0.01)`, r && r.length === 4 && r.every(([x, y], i) => Math.abs(x - CLICKS[i][0]) < 0.01 && Math.abs(y - CLICKS[i][1]) < 0.01), JSON.stringify(r));
    check(`[${theme}] card shows "4 corners"`, (await page.getByTestId(`region-state-${cam1.id}`).innerText()) === '4 corners');
    if (theme === 'dark') {
      // reopen: 4 markers, drag corner 1 down, save → DB moved
      await editBtn(page, cam1.id).click();
      await stage.waitFor();
      await page.waitForTimeout(500);   // sheet slide-in (220 ms) must finish before measuring positions
      check('reopen shows the 4 saved corners', (await page.getByLabel(/^Corner \d$/).count()) === 4);
      const c1 = await page.getByLabel('Corner 1').boundingBox();
      const b2 = await stage.boundingBox();
      await page.mouse.move(c1.x + c1.width / 2, c1.y + c1.height / 2);
      await page.mouse.down();
      await page.mouse.move(b2.x + 0.3 * b2.width, b2.y + 0.7 * b2.height, { steps: 8 });
      await page.mouse.up();
      check('drag keeps 4 corners (no point added)', (await page.getByTestId('region-count').innerText()) === '4 corners');
      await page.getByRole('button', { name: 'Save region' }).click();
      await page.waitForTimeout(800);
      const r2 = await stored(cam1.id);
      check('DB corner 1 moved to the drop point (±0.01)', r2 && Math.abs(r2[0][0] - 0.3) < 0.01 && Math.abs(r2[0][1] - 0.7) < 0.01, JSON.stringify(r2?.[0]));
      // whole frame
      await editBtn(page, cam1.id).click();
      await page.getByRole('button', { name: 'Use the whole frame' }).click();
      await page.getByTestId(`region-state-${cam1.id}`).getByText('Whole frame').waitFor({ timeout: 10000 });
      check('"Use the whole frame" → DB NULL + card "Whole frame"', (await stored(cam1.id)) === null);
      // camera without replays
      await editBtn(page, cam2.id).click();
      await page.getByTestId('region-source').getByText(/blank outline|newest replay/).waitFor({ timeout: 15000 });
      const src = await page.getByTestId('region-source').innerText();
      check(`CAM 2 (${ev2.n} events) → ${ev2.n ? 'replay frame' : 'blank outline'}`, ev2.n ? /newest replay/.test(src) : /no replay yet/.test(src), src);
      check('Save disabled under 3 corners', await page.getByRole('button', { name: 'Save region' }).isDisabled());
      check('"Use the whole frame" disabled when there is no region to clear', await page.getByRole('button', { name: 'Use the whole frame' }).isDisabled());
      await page.waitForTimeout(4500);   // slide-in done, toasts gone
      await page.screenshot({ path: path.join(out, 'admin-cameras-region-blank-dark.png') });
      await page.keyboard.press('Escape');
      // reset for the light pass
      await db.query('UPDATE cameras SET entrance_region = NULL WHERE id = ?', [cam1.id]);
    }
    check(`[${theme}] no page errors`, errors.length === 0, errors.join(' ; '));
    await ctx.close();
  }
} finally {
  await db.query('UPDATE cameras SET entrance_region = ? WHERE id = ?', [cam1.entrance_region, cam1.id]);
  await db.query('UPDATE cameras SET entrance_region = ? WHERE id = ?', [cam2.entrance_region, cam2.id]);
  await browser.close();
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${failed ? 'FAILED' : 'ALL PASS'} (${results.length - failed}/${results.length})`);
process.exit(failed ? 1 : 0);
