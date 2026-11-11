// S2.3 undo path in the UI: admin "Saved faces" + Remove in the student sheet; teachers get no list (and a 403).
// Live API + dev DB; three SYNTHETIC face_embeddings rows (random unit vectors, the fixture silhouette image) on a
// fixture student, removed again at the end (P1: no real face anywhere). Screenshots: admin sheet dark + light, the
// inline confirm, teacher sheet. Read them (TRACK-RULES §3).
// Usage: node tests/e2e/saved-faces-ui.mjs <outdir>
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
const APPS = { admin: process.env.ADMIN || 'http://localhost:3100', teacher: process.env.TEACHER || 'http://localhost:3102' };
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const browser = await chromium.launch({ channel: 'chrome' });
const login = async (role) => (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json();
const tokens = { admin: (await login('admin')).token, teacher: (await login('teacher')).token };
const get = async (role, url) => { const r = await fetch(`${API}${url}`, { headers: { Authorization: `Bearer ${tokens[role]}` } }); return { status: r.status, body: await r.json().catch(() => null) }; };

async function open(role, theme) {
  const { token, user } = await login(role);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: token, url: APPS[role] }, { name: 'user', value: encodeURIComponent(JSON.stringify(user)), url: APPS[role] }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text().slice(0, 160)} @ ${m.location()?.url ?? ''}`); });
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));
  await page.goto(`${APPS[role]}/students`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  return { page, ctx, errors };
}
// The angle grid asks AIserver through the API; where AIserver isn't running (vf dev) that one 503 is expected.
const realErrors = (errors) => errors.filter((e) => !/503|enrollment-status/.test(e));

// A fixture student the fixture teacher can see (seen in one of their classes), so the teacher sheet opens too.
const [[stu]] = await db.query(`SELECT s.id, s.name FROM students s JOIN attendance_logs al ON al.student_id = s.id JOIN schedules sc ON sc.id = al.schedule_id
  WHERE s.student_number LIKE 'FX-%' AND sc.teacher_id = (SELECT id FROM teachers WHERE email = 'teacher@safewatch.local') ORDER BY s.id LIMIT 1`);
const vec = () => { const v = Array.from({ length: 512 }, () => Math.random() - 0.5); const n = Math.hypot(...v); return JSON.stringify(v.map((x) => x / n)); };
const ids = [];
const countFaces = async () => (await db.query('SELECT COUNT(*) c FROM face_embeddings WHERE student_id = ?', [stu.id]))[0][0].c;
try {
  const before = await countFaces();
  for (const [src, angle] of [['/fixtures/face-2.png', null], [null, 'front'], ['events/camera_9/2026-11-11/fixture_clip.mp4', null]]) {
    const [r] = await db.query('INSERT INTO face_embeddings (student_id, embedding, source_url, angle) VALUES (?, ?, ?, ?)', [stu.id, vec(), src, angle]);
    ids.push(r.insertId);
  }
  const total = before + 3;
  let expected = total;   // the dark pass removes one

  // API: admin list (no vectors), thumbnails only for images; teacher refused
  {
    const a = await get('admin', `/api/students/${stu.id}/embeddings`);
    const mine = (a.body || []).filter((f) => ids.includes(f.id));
    check('API admin: lists the student\'s faces, no vectors', a.status === 200 && a.body.length === total && !a.body.some((f) => 'embedding' in f), `status ${a.status}, n ${a.body?.length} vs SQL ${total}`);
    check('API: image source → thumbnail URL, clip/none → null', mine[0]?.source_url === '/fixtures/face-2.png' && mine[1]?.source_url === null && mine[2]?.source_url === null, JSON.stringify(mine.map((f) => f.source_url)));
    const t = await get('teacher', `/api/students/${stu.id}/embeddings`);
    check('API teacher: 403', t.status === 403, `status ${t.status}`);
  }

  // UI admin: list = SQL, both themes; cancel deletes nothing; remove deletes one
  for (const theme of ['dark', 'light']) {
    const { page, ctx, errors } = await open('admin', theme);
    await page.getByRole('row').filter({ hasText: stu.name }).first().click();
    const sec = page.getByRole('region', { name: 'Saved faces' });
    await sec.getByRole('listitem').first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(400);
    const n = await sec.getByRole('listitem').count();
    await sec.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/saved-faces-admin-${theme}.png` });
    check(`admin ${theme}: sheet lists ${expected} saved faces (= SQL)`, n === expected && n === (await countFaces()) && (await sec.innerText()).includes(`· ${expected}`), `listed ${n}`);
    const thumb = await sec.locator('img').first().evaluate((i) => i.complete && i.naturalWidth > 0).catch(() => false);
    check(`admin ${theme}: the image-sourced face shows its thumbnail`, thumb);
    if (theme === 'dark') {
      const row = sec.getByRole('listitem').nth(n - 2);   // the 2nd fixture face (upload); the image one stays for the light pass
      await row.getByRole('button', { name: /Remove face/ }).click();
      await row.getByText('Remove this face?').waitFor();
      await page.screenshot({ path: `${out}/saved-faces-admin-confirm-dark.png` });
      await row.getByRole('button', { name: 'Cancel' }).click();
      check('cancel: nothing deleted (SQL)', (await countFaces()) === total);
      await row.getByRole('button', { name: /Remove face/ }).click();
      await row.getByRole('button', { name: 'Remove', exact: true }).click();
      await page.getByText('Face removed').first().waitFor({ timeout: 10000 });
      await page.waitForTimeout(300);
      const [[gone]] = await db.query('SELECT COUNT(*) c FROM face_embeddings WHERE id = ?', [ids[1]]);
      const n2 = await sec.getByRole('listitem').count();
      check('remove: that row gone from face_embeddings, list shows one fewer', gone.c === 0 && (await countFaces()) === total - 1 && n2 === total - 1, `row ${gone.c}, SQL ${await countFaces()}, listed ${n2}`);
      await page.screenshot({ path: `${out}/saved-faces-admin-removed-dark.png` });
      expected = total - 1;
    }
    check(`admin ${theme}: no console/page errors`, realErrors(errors).length === 0, realErrors(errors).join(' | '));
    await ctx.close();
  }

  // UI teacher: same sheet, no Saved faces section
  {
    const { page, ctx, errors } = await open('teacher', 'dark');
    await page.getByRole('row').filter({ hasText: stu.name }).first().click();
    await page.getByText('Face photos for recognition').waitFor({ timeout: 10000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}/saved-faces-teacher-dark.png` });
    check('teacher: sheet has no Saved faces list', (await page.getByRole('region', { name: 'Saved faces' }).count()) === 0);
    check('teacher: no console/page errors (no 403 call made)', realErrors(errors).length === 0, realErrors(errors).join(' | '));
    await ctx.close();
  }
} finally {
  if (ids.length) await db.query(`DELETE FROM face_embeddings WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
  await db.end(); await browser.close();
}
const failed = results.filter((r) => !r).length;
console.log(failed ? `${failed} FAILED of ${results.length}` : `ALL PASS (${results.length})`);
process.exitCode = failed ? 1 : 0;
