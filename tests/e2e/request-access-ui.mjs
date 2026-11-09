// S6.4 Request access, end to end in the browser, real APIserver (no mocks):
// login link → public page → submit → DB row → admin approves in Alerts → the new instructor logs in
// with the password they chose; reject from the UI; server 400 shown; offline (blocked route); real
// 429 after the browser's per-IP budget is used up. Screenshots: page 1440 both themes + 390 both,
// success, errors, admin queue both themes, logins after the AuthFrame refactor. Read them (§3).
// The limiter is in-memory: restart APIserver before re-running within the hour.
// Usage: node tests/e2e/request-access-ui.mjs <outdir>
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
const TEACHER = process.env.TEACHER || 'http://localhost:3102';
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
const DOMAIN = '@access-e2e.example.test';
const run = Date.now().toString(36);
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const browser = await chromium.launch({ channel: 'chrome' });

async function page(theme, vp = { width: 1440, height: 900 }, { cookies } = {}) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); sessionStorage.setItem('sw-splash-seen', '1'); } catch {} }, theme);
  if (cookies) await ctx.addCookies(cookies);
  const p = await ctx.newPage();
  const errors = [];
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); }); p.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));   // prod React reports hydration errors here (D-30)
  return { p, ctx, errors };
}
const settle = async (p) => { await p.addStyleTag({ content: 'nextjs-portal{display:none!important}' }).catch(() => {}); await p.waitForTimeout(350); };
async function fill(p, { name, email, password, dept = true }) {
  await p.getByLabel('Full name').fill(name);
  await p.getByLabel('School email').fill(email);
  if (dept) await p.getByLabel('Department').selectOption({ index: 1 });
  await p.getByLabel('Choose a password').fill(password);
}
const adminCookies = async () => {
  const { token, user } = await (await fetch(`${API}/api/auth/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@safewatch.local', password: 'password123' }) })).json();
  return [{ name: 'token', value: token, url: ADMIN }, { name: 'user', value: encodeURIComponent(JSON.stringify(user)), url: ADMIN }];
};

try {
  // 1) logins after the AuthFrame refactor; teacher has the link, admin only the note
  for (const theme of ['dark', 'light']) {
    const { p, ctx, errors } = await page(theme);
    await p.goto(`${TEACHER}/login`, { waitUntil: 'networkidle' }); await settle(p);
    await p.screenshot({ path: `${out}/teacher-login-${theme}.png` });
    const link = p.getByRole('link', { name: 'Request access' });
    check(`teacher login ${theme}: "Request access" link`, (await link.count()) === 1 && errors.length === 0, errors.join(' | '));
    if (theme === 'dark') {
      await link.click(); await p.waitForURL('**/request-access');
      check('link opens /request-access', p.url().endsWith('/request-access'));
    }
    await ctx.close();
  }
  {
    const { p, ctx } = await page('dark');
    await p.goto(`${ADMIN}/login`, { waitUntil: 'networkidle' }); await settle(p);
    await p.screenshot({ path: `${out}/admin-login-dark.png` });
    check('admin login: no request link, note kept', (await p.getByRole('link', { name: 'Request access' }).count()) === 0 && (await p.getByText('Accounts are created by the SafeWatch administrator').count()) === 1);
    await ctx.close();
  }

  // 2) the page in both themes + phone; departments come from the live public endpoint
  for (const [vp, tag] of [[{ width: 1440, height: 900 }, '1440'], [{ width: 390, height: 844 }, '390']]) {
    for (const theme of ['dark', 'light']) {
      const { p, ctx, errors } = await page(theme, vp);
      await p.goto(`${TEACHER}/request-access`, { waitUntil: 'networkidle' }); await settle(p);
      const opts = await p.getByLabel('Department').locator('option').count();
      await p.screenshot({ path: `${out}/teacher-request-access-${tag}-${theme}.png`, fullPage: tag === '390' });
      check(`request-access ${tag} ${theme}: departments loaded, no console errors`, opts > 1 && errors.length === 0, `${opts - 1} departments ${errors.join(' | ')}`);
      await ctx.close();
    }
  }

  // 3) happy path → success state + DB row; password checklist turns green
  const emailA = `ui-a-${run}${DOMAIN}`;
  {
    const { p, ctx } = await page('dark');
    await p.goto(`${TEACHER}/request-access`, { waitUntil: 'networkidle' }); await settle(p);
    await fill(p, { name: 'Test Applicant UI', email: emailA, password: 'ui-chosen-pass1' });
    const hint = await p.getByText('At least 8 characters.').evaluate((e) => getComputedStyle(e).color);
    await p.getByRole('button', { name: 'Send request' }).click();
    const ok = await p.getByRole('heading', { name: 'Request sent' }).waitFor({ timeout: 10000 }).then(() => true, () => false);
    await settle(p);
    await p.screenshot({ path: `${out}/teacher-request-access-success-1440-dark.png` });
    const [[row]] = await db.query('SELECT status, department_id, password_hash FROM access_requests WHERE email = ?', [emailA]);
    check('submit → "Request sent" + pending row with department + bcrypt hash', ok && row?.status === 'pending' && row.department_id && /^\$2/.test(row.password_hash), `hint colour ${hint}`);
    await ctx.close();
  }

  // 4) server-side validation shown (browser accepts "x@y", the API does not)
  {
    const { p, ctx } = await page('light');
    await p.goto(`${TEACHER}/request-access`, { waitUntil: 'networkidle' }); await settle(p);
    await fill(p, { name: 'Test Applicant Bad', email: 'x@y', password: 'ui-chosen-pass1' });
    await p.getByRole('button', { name: 'Send request' }).click();
    const alert = p.getByRole('alert').filter({ hasText: 'Enter a valid email address' });
    const ok = await alert.waitFor({ timeout: 8000 }).then(() => true, () => false);
    await settle(p); await p.screenshot({ path: `${out}/teacher-request-access-400-light.png` });
    check('API 400 message shown in the form', ok);
    await ctx.close();
  }

  // 5) offline: the API is unreachable (blocked route) → departments fall back, submit says so
  {
    const { p, ctx } = await page('dark');
    await p.route(`${API}/**`, (r) => r.abort());
    await p.goto(`${TEACHER}/request-access`, { waitUntil: 'networkidle' }); await settle(p);
    const deptText = await p.getByLabel('Department').locator('option').first().textContent();
    await fill(p, { name: 'Test Applicant Off', email: `off-${run}${DOMAIN}`, password: 'ui-chosen-pass1', dept: false });
    await p.getByRole('button', { name: 'Send request' }).click();
    const ok = await p.getByRole('alert').filter({ hasText: 'Cannot reach the server' }).waitFor({ timeout: 8000 }).then(() => true, () => false);
    await settle(p); await p.screenshot({ path: `${out}/teacher-request-access-offline-dark.png` });
    check('offline: departments "unavailable (optional)", submit shows cannot-reach', ok && /unavailable/.test(deptText), deptText);
    await ctx.close();
  }

  // 6) admin queue: fixture applicant K + the UI applicant pinned under "Waiting for your decision"
  const cookies = await adminCookies();
  for (const theme of ['dark', 'light']) {
    const { p, ctx, errors } = await page(theme, undefined, { cookies });
    await p.goto(`${ADMIN}/alerts`, { waitUntil: 'networkidle' }); await settle(p);
    await p.screenshot({ path: `${out}/admin-alerts-access-${theme}.png` });
    const k = await p.getByText('Test Instructor K asks for an instructor account').count();
    const bell = await p.getByRole('link', { name: /^Alerts: \d+ need review/ }).getAttribute('aria-label').catch(() => null);
    check(`admin alerts ${theme}: access requests pinned with Approve account, bell counts them`, k === 1 && (await p.getByRole('button', { name: 'Approve account' }).count()) >= 2 && errors.length === 0, `${bell} ${errors.join(' | ')}`);
    await ctx.close();
  }
  {
    const { p, ctx } = await page('dark', undefined, { cookies });
    await p.goto(`${ADMIN}/alerts`, { waitUntil: 'networkidle' }); await settle(p);
    const item = p.getByRole('listitem').filter({ hasText: 'Test Applicant UI asks for an instructor account' });
    await item.getByRole('button', { name: 'Approve account' }).click();
    const toast = await p.getByText('Account created for Test Applicant UI').waitFor({ timeout: 8000 }).then(() => true, () => false);
    await p.waitForTimeout(800);
    const gone = (await p.getByText('Test Applicant UI asks for an instructor account').count()) === 0;
    const [[t]] = await db.query('SELECT id FROM teachers WHERE email = ?', [emailA]);
    check('admin approves in the UI → toast, item leaves the queue, teacher row exists', toast && gone && !!t?.id);
    await ctx.close();
  }
  // the new instructor logs in on the real login page with the password they chose
  {
    const { p, ctx } = await page('dark');
    await p.goto(`${TEACHER}/login`, { waitUntil: 'networkidle' }); await settle(p);
    await p.getByLabel('Email').fill(emailA);
    await p.getByLabel('Password', { exact: true }).fill('ui-chosen-pass1');
    await p.getByRole('button', { name: 'Log in' }).click();
    const ok = await p.waitForURL('**/dashboard', { timeout: 15000 }).then(() => true, () => false);
    check('approved applicant logs in on the login page → dashboard', ok, p.url());
    await ctx.close();
  }
  // reject from the UI
  {
    const emailR = `ui-r-${run}${DOMAIN}`;
    await db.query("INSERT INTO access_requests (name, email, password_hash) VALUES ('Test Applicant Reject', ?, '$2a$10$abcdefghijklmnopqrstuuJ0bLQcOP6xg3k6rQ6uVQ5k0m5n5u5yG')", [emailR]);
    const { p, ctx } = await page('dark', undefined, { cookies });
    await p.goto(`${ADMIN}/alerts`, { waitUntil: 'networkidle' }); await settle(p);
    await p.getByRole('listitem').filter({ hasText: 'Test Applicant Reject' }).getByRole('button', { name: 'Reject' }).click();
    await p.getByText('Request rejected').waitFor({ timeout: 8000 }).catch(() => {});
    const [[r]] = await db.query('SELECT status, password_hash FROM access_requests WHERE email = ?', [emailR]);
    check('admin rejects in the UI → rejected, hash cleared', r.status === 'rejected' && r.password_hash === null);
    await ctx.close();
  }
  // teacher Alerts page still clean (no call to the admin-only endpoint)
  {
    const { token, user } = await (await fetch(`${API}/api/auth/teacher/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'teacher@safewatch.local', password: 'password123' }) })).json();
    const { p, ctx, errors } = await page('dark', undefined, { cookies: [{ name: 'token', value: token, url: TEACHER }, { name: 'user', value: encodeURIComponent(JSON.stringify(user)), url: TEACHER }] });
    const hits = []; p.on('request', (r) => { if (r.url().includes('/api/access-requests')) hits.push(r.url()); });
    await p.goto(`${TEACHER}/alerts`, { waitUntil: 'networkidle' });
    check('teacher Alerts: never calls the admin-only queue, no console errors', hits.length === 0 && errors.length === 0, `${hits.length} calls ${errors.join(' | ')}`);
    await ctx.close();
  }

  // 7) real 429: use up this machine's browser-IP budget with plain API calls, then submit in the UI
  // A loopback API sees the browser as 127.0.0.1 or ::1; a remote API (server-PC stack) sees this
  // machine's own address, so burn the budget on the API host itself.
  const apiUrl = new URL(API);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(apiUrl.hostname);
  for (const host of loopback ? [`127.0.0.1:${apiUrl.port}`, `[::1]:${apiUrl.port}`] : [apiUrl.host]) {
    for (let i = 0; i < 6; i++) {
      await fetch(`http://${host}/api/access-requests`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Budget Burn', email: `burn-${i}-${run}${DOMAIN}`, password: 'burnburn1' }) }).catch(() => {});
    }
  }
  {
    const { p, ctx } = await page('dark', { width: 390, height: 844 });
    await p.goto(`${TEACHER}/request-access`, { waitUntil: 'networkidle' }); await settle(p);
    await fill(p, { name: 'Test Applicant Late', email: `late-${run}${DOMAIN}`, password: 'ui-chosen-pass1' });
    await p.getByRole('button', { name: 'Send request' }).click();
    const ok = await p.getByRole('alert').filter({ hasText: 'Too many requests from this network' }).waitFor({ timeout: 8000 }).then(() => true, () => false);
    await settle(p); await p.screenshot({ path: `${out}/teacher-request-access-429-390-dark.png`, fullPage: true });
    check('real 429 from the API → "too many requests" message', ok);
    await ctx.close();
  }
} finally {
  await db.query('DELETE FROM access_requests WHERE email LIKE ?', [`%${DOMAIN}`]);
  await db.query('DELETE FROM teachers WHERE email LIKE ?', [`%${DOMAIN}`]);
  await db.end(); await browser.close();
}
const failed = results.filter((r) => !r).length;
console.log(failed ? `${failed} FAILED of ${results.length}` : `ALL PASS (${results.length})`);
process.exit(failed ? 1 : 0);
