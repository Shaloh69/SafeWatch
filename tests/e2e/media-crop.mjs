// S2 R-25 / R-4: worker crops (relative paths under CLIPS_DIR) served through signed /api/media/crop URLs.
// Live API + fixture DB (P1: the crop is the synthetic fixture silhouette). Points one pending Unknown at a copied
// crop file, checks the API matrix and that both dashboards actually render it; restores the row and file after.
// Usage: node tests/e2e/media-crop.mjs <outdir>     (env: API, ADMIN, TEACHER, DB_*, CLIPS_DIR as the API's)
import { chromium } from 'playwright';
import { createRequire } from 'module';
import fs from 'fs';
import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const apiDir = path.join(root, 'server/APIserver');
const req = createRequire(path.join(apiDir, 'package.json'));
req('dotenv').config({ path: path.join(apiDir, '.env') });
const mysql = req('mysql2/promise');
const API = process.env.API || 'http://localhost:3001';
const ADMIN = process.env.ADMIN || 'http://localhost:3100';
const TEACHER = process.env.TEACHER || 'http://localhost:3102';
const CLIPS_DIR = path.resolve(process.env.CLIPS_DIR || path.join(root, 'server/data/clips'));
const out = process.argv[2] || 'tests/e2e/out';
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const login = async (role) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json());
const get = async (url, token) => fetch(`${API}${url}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

const REL = 'events/media-fixture/2026-11-10/seg_0001000_x0500_face.png';
const SRC = path.join(root, 'client/adminConsole/public/fixtures/face-1.png');
const ABS = path.join(CLIPS_DIR, REL);
// Dev hosts (R-30): the runner is not the API's machine, so the fixture is placed and removed ON the API host through a
// whitelisted command (MEDIA_FIXTURE_CMD, a shell template with {op}; deploy/dev-hosts/vf-remote.ps1 "media-fixture").
const REMOTE = process.env.MEDIA_FIXTURE_CMD || '';
function remote(op) {
  // file handles, not pipes: Windows ssh.exe with piped output never exits (see run-all.mjs runRemote)
  const f = path.join(root, 'design/screenshots', `media-fixture-${process.pid}.out`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const fd = fs.openSync(f, 'w');
  const r = spawnSync(REMOTE.replace('{op}', op), { shell: true, timeout: 60_000, stdio: ['ignore', fd, fd] });
  fs.closeSync(fd);
  const out = fs.readFileSync(f, 'utf8'); fs.rmSync(f, { force: true });
  if (r.status !== 0) throw new Error(`MEDIA_FIXTURE_CMD ${op} failed (${r.status ?? r.signal}): ${out.trim()}`);
}
const admin = await login('admin'), teacher = await login('teacher');
// a pending Unknown in one of teacher@'s classes (so both apps list it)
const [[u]] = await db.query(`SELECT ud.id, ud.face_crop_url FROM unknown_detections ud JOIN schedules sc ON sc.id = ud.schedule_id
  JOIN teachers t ON t.id = sc.teacher_id WHERE ud.status = 'pending' AND t.email = 'teacher@safewatch.local' ORDER BY ud.detected_at DESC LIMIT 1`);
const browser = await chromium.launch({ channel: 'chrome' });
try {
  if (REMOTE) remote('media-fixture put');
  else { fs.mkdirSync(path.dirname(ABS), { recursive: true }); fs.copyFileSync(SRC, ABS); }
  await db.query('UPDATE unknown_detections SET face_crop_url = ? WHERE id = ?', [REL, u.id]);

  const list = await (await get('/api/unknowns', admin.token)).json();
  const row = list.find((r) => r.id === u.id);
  check('GET /api/unknowns rewrites the relative crop to a signed /api/media/crop URL', /^\/api\/media\/crop\/[\w-]+\.[\w-]+\.[\w-]+$/.test(row?.face_crop_url || ''), row?.face_crop_url?.slice(0, 40));
  check('fixture /fixtures/... crops pass through unchanged', list.filter((r) => r.id !== u.id).every((r) => !r.face_crop_url || r.face_crop_url.startsWith('/fixtures/')));
  const img = await get(row.face_crop_url);
  const body = Buffer.from(await img.arrayBuffer());
  check('crop URL → 200 image/png, private cache, byte-identical to the file', img.status === 200 && img.headers.get('content-type') === 'image/png' && /private/.test(img.headers.get('cache-control')) && body.equals(fs.readFileSync(REMOTE ? SRC : ABS)), `${img.status} ${img.headers.get('content-type')} ${body.length} B`);
  const tok = row.face_crop_url.split('/').pop();
  check('tampered token → 401', (await get(`/api/media/crop/${tok.slice(0, -3)}abc`)).status === 401);
  check('a login token is not a media token → 401', (await get(`/api/media/crop/${admin.token}`)).status === 401);
  const tl = await (await get('/api/unknowns', teacher.token)).json();
  check('teacher (owns the class) also gets a working URL', (await get(tl.find((r) => r.id === u.id).face_crop_url)).status === 200);
  await db.query('UPDATE unknown_detections SET face_crop_url = ? WHERE id = ?', ['events/media-fixture/missing_face.png', u.id]);
  const miss = (await (await get('/api/unknowns', admin.token)).json()).find((r) => r.id === u.id);
  check('missing file → 404 (UI falls back to its placeholder)', (await get(miss.face_crop_url)).status === 404);
  await db.query('UPDATE unknown_detections SET face_crop_url = ? WHERE id = ?', [REL, u.id]);

  // the dashboards render it (Database page in admin, Unknowns page in teacher)
  for (const [name, app, auth, route] of [['admin', ADMIN, admin, '/attendance'], ['teacher', TEACHER, teacher, '/unknowns']]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addCookies([{ name: 'token', value: auth.token, url: app }, { name: 'user', value: encodeURIComponent(JSON.stringify(auth.user)), url: app }]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 120)));
    await page.goto(`${app}${route}`, { waitUntil: 'networkidle' });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    const sel = 'img[src*="/api/media/crop/"]';
    const found = await page.waitForSelector(sel, { timeout: 20000 }).then(() => true).catch(() => false);
    if (!found) {   // admin Database lists Unknowns under a tab/filter; try it
      const tab = page.getByRole('button', { name: /^Unknown/ }).first();
      if (await tab.count()) { await tab.click(); await page.waitForSelector(sel, { timeout: 10000 }).catch(() => {}); }
    }
    const loaded = await page.evaluate((s) => [...document.querySelectorAll(s)].map((i) => ({ w: i.naturalWidth, src: i.src.slice(0, 60) })), sel);
    check(`[${name}] crop <img> points at the API origin and loads (naturalWidth > 0)`, loaded.length > 0 && loaded.every((l) => l.w > 0 && l.src.startsWith(API)), JSON.stringify(loaded.slice(0, 2)));
    check(`[${name}] no page errors`, errors.length === 0, errors.join(' ; '));
    const el = page.locator(sel).first();
    if (await el.count()) await el.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, `${name}-media-crop.png`) });
    await ctx.close();
  }
} finally {
  await db.query('UPDATE unknown_detections SET face_crop_url = ? WHERE id = ?', [u.face_crop_url, u.id]);
  if (REMOTE) remote('media-fixture clear');
  else fs.rmSync(path.join(CLIPS_DIR, 'events/media-fixture'), { recursive: true, force: true });
  await browser.close();
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${failed ? 'FAILED' : 'ALL PASS'} (${results.length - failed}/${results.length})`);
process.exit(failed ? 1 : 0);
