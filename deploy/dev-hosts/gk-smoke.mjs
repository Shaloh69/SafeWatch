// Smoke test for the dev-hosts layout, run ON the UniThrift server (no DB needed): both dev dashboards answer on
// loopback, the dev API on the SafeWatch server answers from this box, and Chromium renders both login pages.
//   node deploy/dev-hosts/gk-smoke.mjs    (PLAYWRIGHT_BROWSERS_PATH=E:\SafeWatch\pw-browsers)
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium } = createRequire(path.join(root, 'tests/e2e/package.json'))('playwright');
const out = path.join(root, 'design/screenshots/e2e/devhosts-smoke');
const api = await fetch('http://100.73.32.85:3001/health').then((r) => `${r.status} ${r.statusText}`).catch((e) => `DOWN ${e.message}`);
console.log(`dev API from this box: ${api}`);
const browser = await chromium.launch();
let ok = api.startsWith('200');
for (const [name, url] of [['admin', 'http://127.0.0.1:32000/login'], ['teacher', 'http://127.0.0.1:32002/login']]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const r = await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  // The login page opens with the Figma brand splash, a full-screen `fixed inset-0 z-50` layer drawn OVER an already
  // rendered form (so "input visible" is true while the user still sees only the splash). Proof the form is on screen =
  // the splash layer is gone AND the email input is visible.
  const splashGone = await page.locator('div.fixed.inset-0.z-50[aria-hidden]').first()
    .waitFor({ state: 'detached', timeout: 20000 }).then(() => true).catch(() => false);
  const form = splashGone && await page.locator('input[type="email"], input[name="email"]').first()
    .waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false);
  await page.waitForTimeout(500);
  const file = path.join(out, `${name}-login.png`);
  await page.screenshot({ path: file });
  console.log(`${name}: HTTP ${r.status()} title="${await page.title()}" form=${form ? 'visible' : 'NOT visible'} errors=${errors.length ? errors.join(' | ') : 'none'} -> ${file}`);
  ok &&= r.status() === 200 && errors.length === 0 && form;
  await page.close();
}
await browser.close();
console.log(ok ? 'SMOKE PASS' : 'SMOKE FAIL');
process.exit(ok ? 0 : 1);
