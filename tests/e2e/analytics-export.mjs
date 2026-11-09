// S6.4 / spec §3.10: Analytics filters persisted in the URL + CSV export (both apps). Live API + fixture DB (P1).
// CSV numbers are checked against GET /api/analytics for the same filters. Usage: node tests/e2e/analytics-export.mjs <outdir>
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const API = process.env.API || 'http://localhost:3001';
const ADMIN = process.env.ADMIN || 'http://localhost:3100';
const TEACHER = process.env.TEACHER || 'http://localhost:3102';
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const login = async (role) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json());
const pad = (n) => String(n).padStart(2, '0');
const ld = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const apiFor = async (token, days, cls) => {
  const now = new Date(), from = new Date(); from.setDate(from.getDate() - (days - 1));
  const q = new URLSearchParams({ from: ld(from), to: ld(now), at: `${pad(now.getHours())}:${pad(now.getMinutes())}` });
  if (cls) q.set('class', cls);
  return (await fetch(`${API}/api/analytics?${q}`, { headers: { Authorization: `Bearer ${token}` } })).json();
};
const parseCsv = (text) => text.replace(/^﻿/, '').trim().split(/\r\n/).map((l) => l.split(','));   // fixture names have no commas/quotes

const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const [name, app, role] of [['admin', ADMIN, 'admin'], ['teacher', TEACHER, 'teacher']]) {
    const auth = await login(role);
    const base = await apiFor(auth.token, 7);
    const cls = base.classes[0];
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    await ctx.addCookies([{ name: 'token', value: auth.token, url: app }, { name: 'user', value: encodeURIComponent(JSON.stringify(auth.user)), url: app }]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 120)));
    await page.goto(`${app}/analytics?days=7&class=${encodeURIComponent(cls.key)}`, { waitUntil: 'networkidle' });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    await page.getByRole('tab', { name: '7 days' }).waitFor();
    await page.waitForFunction((k) => document.querySelector('select')?.value === k, cls.key, { timeout: 15000 }).catch(() => {});
    check(`[${name}] URL ?days=7 selects the 7-day range`, (await page.getByRole('tab', { name: '7 days' }).getAttribute('aria-selected')) === 'true');
    check(`[${name}] URL ?class= selects that class`, (await page.locator('select').first().inputValue()) === cls.key, cls.key);

    // export with the class filter
    await page.getByRole('button', { name: 'Export CSV' }).waitFor();
    await page.waitForTimeout(800);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
    const file = path.join(out, `${name}-${dl.suggestedFilename()}`);
    await dl.saveAs(file);
    const raw = fs.readFileSync(file, 'utf8');
    const rows = parseCsv(raw);
    const want = await apiFor(auth.token, 7, cls.key);
    const sum = rows.find((r) => r[0] === 'this period');
    check(`[${name}] filename carries the range + class`, /^safewatch-analytics-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}-.+\.csv$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    check(`[${name}] UTF-8 BOM (Excel opens accents right)`, raw.charCodeAt(0) === 0xfeff);
    check(`[${name}] summary walk-bys / lacking PPE = API totals for the same filters`, sum && Number(sum[1]) === want.totals.walkbys && Number(sum[4]) === want.totals.violations, `${sum?.[1]}/${sum?.[4]} vs ${want.totals.walkbys}/${want.totals.violations}`);
    const dayHdr = rows.findIndex((r) => r[0] === 'Day' && r[1] === 'walk-bys');
    const dayRows = rows.slice(dayHdr + 1).filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r[0]));
    check(`[${name}] one daily row per day in range (7)`, rows.slice(dayHdr + 1, dayHdr + 8).every((r) => /^\d{4}-/.test(r[0])) && want.daily.length === 7, `${dayRows.length} dated rows total`);
    const clsHdr = rows.findIndex((r) => r[0] === 'Class');
    check(`[${name}] class section = the 1 selected class`, rows.length - clsHdr - 1 === 1);
    check(`[${name}] instructor column ${role === 'admin' ? 'present' : 'absent'}`, rows[clsHdr].includes('instructor') === (role === 'admin'));

    // change range → URL updates → reload keeps it
    await page.getByRole('tab', { name: '30 days' }).click();
    await page.waitForFunction(() => location.search.includes('days=30'));
    check(`[${name}] clicking 30 days writes ?days=30 (class kept)`, new URL(page.url()).searchParams.get('days') === '30' && new URL(page.url()).searchParams.get('class') === cls.key, page.url());
    await page.getByRole('button', { name: 'Clear' }).click();
    await page.waitForFunction(() => !location.search.includes('class='));
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    check(`[${name}] reload keeps 30 days, class cleared`, (await page.getByRole('tab', { name: '30 days' }).getAttribute('aria-selected')) === 'true' && (await page.locator('select').first().inputValue()) === '');
    await page.screenshot({ path: path.join(out, `${name}-analytics-export.png`) });
    check(`[${name}] no page errors`, errors.length === 0, errors.join(' ; '));
    await ctx.close();
  }
} finally {
  await browser.close();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${failed ? 'FAILED' : 'ALL PASS'} (${results.length - failed}/${results.length})`);
process.exit(failed ? 1 : 0);
