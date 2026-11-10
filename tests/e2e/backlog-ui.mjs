// S3.0 backlog metric in the UI: admin Camera health "Processing backlog" tile + Replays class badges / placeholder
// (both apps). Live API + fixture DB (P1). Creates 3 temporary past classes for teacher@ on CAM 2 with
// processing_jobs rows (queued / gave up / done with no walk-bys) and removes them in finally.
// Expected numbers come from the API itself and from the fixture (300 s queued, speed 2.0 → ~10 min).
// Usage: node tests/e2e/backlog-ui.mjs <outdir>     (env: API, ADMIN, TEACHER, DB_*)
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
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const pad = (n) => String(n).padStart(2, '0');
const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const yday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return local(d).slice(0, 10); })();
const today = local(new Date()).slice(0, 10);
const healthQs = `from=${(() => { const d = new Date(); d.setDate(d.getDate() - 13); return local(d).slice(0, 10); })()}&to=${today}&at=${local(new Date()).slice(11, 16)}`;
const login = async (role) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json());

const [[cam2]] = await db.query("SELECT id FROM cameras WHERE name = 'CAM 2 - Welding Bay'");
const [[teacherRow]] = await db.query("SELECT id FROM teachers WHERE email = 'teacher@safewatch.local'");
const NAMES = { pending: 'Backlog Fixture Pending', failed: 'Backlog Fixture Failed', done: 'Backlog Fixture Empty' };
const sched = {};
const jobIds = [];
const browser = await chromium.launch({ channel: 'chrome' });
// R-28: the health tile only promises a time while an AI worker is running, so the tile checks run with a fresh
// fixture worker heartbeat (refreshed before each Camera health load); the rows that were there are put back after.
const workerSaved = await db.query('SELECT * FROM worker_status').then(([r]) => r).catch(() => null);   // null: table absent
const freshWorker = async () => {
  if (!workerSaved) return;
  await db.query('DELETE FROM worker_status');
  await db.query(`INSERT INTO worker_status (worker_id, pid, state, engines, config, started_at, heartbeat_at)
    VALUES ('e2e-backlog-worker', 4242, 'idle', 'real', '{"values":[]}', NOW(), NOW())`);
};

async function open(app, auth, route, theme, vp = { width: 1440, height: 900 }) {
  if (route === '/camera-health') await freshWorker();
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'token', value: auth.token, url: app }, { name: 'user', value: encodeURIComponent(JSON.stringify(auth.user)), url: app }]);
  await ctx.addInitScript((th) => { try { localStorage.setItem('sw-theme', th); } catch {} }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message.slice(0, 120)}`));
  await page.goto(`${app}${route}`, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  return { page, ctx, errors };
}
const badgeOf = async (page, name) => {
  const btn = page.locator('aside button', { hasText: name }).first();
  await btn.waitFor({ timeout: 20000 });
  return { btn, text: (await btn.locator('span.rounded-full').first().innerText()).trim(), cls: await btn.locator('span.rounded-full').first().getAttribute('class') };
};

try {
  // fixture: 3 past classes yesterday evening on CAM 2 + their jobs
  for (const [k, h] of [['pending', 20], ['failed', 21], ['done', 22]]) {
    const [r] = await db.query('INSERT INTO schedules (teacher_id, class_name, session_date, start_time, end_time, camera_ids) VALUES (?, ?, ?, ?, ?, ?)',
      [teacherRow.id, NAMES[k], yday, `${h}:00:00`, `${h}:30:00`, JSON.stringify([cam2.id])]);
    sched[k] = r.insertId;
  }
  const now = new Date(), hourAgo = new Date(Date.now() - 3600_000);
  const job = async (k, state, sec, extra = {}) => {
    const [r] = await db.query(`INSERT INTO processing_jobs (segment_path, camera_id, schedule_id, segment_start, segment_end, state, attempts,
      error, events_written, processing_ms, enqueued_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [`camera_${cam2.id}/backlog-fixture-${k}.mp4`, cam2.id, sched[k], `${yday} ${k === 'pending' ? 20 : k === 'failed' ? 21 : 22}:00:00`,
      `${yday} ${k === 'pending' ? 20 : k === 'failed' ? 21 : 22}:${pad(sec / 60)}:00`, state, extra.attempts ?? 0, extra.error ?? null,
      extra.events ?? null, extra.ms ?? null, local(hourAgo), extra.finished ? local(hourAgo) : null]);
    jobIds.push(r.insertId);
  };
  await job('pending', 'queued', 300);
  await job('failed', 'failed', 300, { attempts: 3, error: 'fixture: decoder error' });
  await job('done', 'done', 600, { events: 0, ms: 1_200_000, finished: true });
  void now;

  const admin = await login('admin'), teacher = await login('teacher');
  const h = await (await fetch(`${API}/api/cameras/health?${healthQs}`, { headers: { Authorization: `Bearer ${admin.token}` } })).json();
  const b = h.backlog;
  check('API backlog: 300 s pending (gave-up job not counted), speed 2.0, estimate 600 s', b.tracked && b.pending_video_s === 300 && b.speed_ratio === 2 && b.estimate_s === 600 && b.gave_up === 1,
    JSON.stringify({ p: b.pending_video_s, r: b.speed_ratio, e: b.estimate_s, g: b.gave_up, k: b.keeps_up, n: b.next_window_at }));

  // admin Camera health tile, both themes
  for (const theme of ['dark', 'light']) {
    const { page, ctx, errors } = await open(ADMIN, admin, '/camera-health', theme);
    const tile = page.locator('[data-tile="Processing backlog"]');
    await tile.getByText(/~|Up to date|queued|Not tracked/).first().waitFor({ timeout: 20000 });
    const t = await tile.innerText();
    const footOk = b.keeps_up === false ? /falls behind/.test(t) : b.keeps_up === true ? /done before the next class/.test(t) : /no class window coming/.test(t);
    check(`[${theme}] tile shows ~10 min + 5 min of video + keeps-up text from the API`, /~10 min/.test(t) && (/1 segment failed/.test(t) || /5 min of video/.test(t)) , t.replace(/\n/g, ' | '));
    check(`[${theme}] tile foot = gave-up note (failure outranks the keeps-up line), red`, /1 segment failed to process/.test(t) && /text-violation/.test(await tile.locator('span').nth(1).getAttribute('class')), String(footOk));
    check(`[${theme}] no page errors`, errors.length === 0, errors.join(' ; '));
    await page.screenshot({ path: path.join(out, `admin-camera-health-backlog-${theme}.png`), fullPage: false });
    await ctx.close();
  }

  // without the gave-up job: the keeps-up line itself
  await db.query("UPDATE processing_jobs SET state = 'skipped' WHERE id = ?", [jobIds[1]]);
  {
    const b2 = (await (await fetch(`${API}/api/cameras/health?${healthQs}`, { headers: { Authorization: `Bearer ${admin.token}` } })).json()).backlog;
    const { page, ctx } = await open(ADMIN, admin, '/camera-health', 'dark');
    const tile = page.locator('[data-tile="Processing backlog"]');
    await tile.getByText(/~/).first().waitFor({ timeout: 20000 });
    const t = await tile.innerText();
    const want = b2.keeps_up === false ? /falls behind: next class opens/ : b2.keeps_up === true ? /done before the next class/ : /no class window coming/;
    check('tile keeps-up line matches the API verdict', want.test(t) && /5 min of video/.test(t), `${b2.keeps_up} → ${t.replace(/\n/g, ' | ')}`);
    await page.screenshot({ path: path.join(out, 'admin-camera-health-backlog-keepsup-dark.png') });
    await ctx.close();
  }
  await db.query("UPDATE processing_jobs SET state = 'failed' WHERE id = ?", [jobIds[1]]);

  // Replays badges + placeholder, both apps
  for (const [appName, app, auth, shots] of [['admin', ADMIN, admin, [['dark', null], ['light', null]]], ['teacher', TEACHER, teacher, [['dark', null], ['light', { width: 390, height: 844 }]]]]) {
    for (const [theme, vp] of shots) {
      const { page, ctx, errors } = await open(app, auth, '/replays', theme, vp || undefined);
      const p = await badgeOf(page, NAMES.pending), f = await badgeOf(page, NAMES.failed), d = await badgeOf(page, NAMES.done);
      const tag = `[${appName} ${theme}${vp ? ' 390' : ''}]`;
      check(`${tag} queued class → "Processing · ~10 min" (pending tone)`, p.text === 'Processing · ~10 min' && /text-pending/.test(p.cls), p.text);
      check(`${tag} gave-up class → "Processing failed" (violation tone)`, f.text === 'Processing failed' && /text-violation/.test(f.cls), f.text);
      check(`${tag} processed, nobody → "No walk-bys"`, d.text === 'No walk-bys', d.text);
      await p.btn.click();
      await page.getByText('Processing', { exact: true }).first().waitFor({ timeout: 10000 });
      const main = await page.locator('main').innerText();
      check(`${tag} placeholder: 1 segment waiting, about 10 min left`, /1 recording segment is waiting for the offline processor, about 10 min left/.test(main));
      await page.screenshot({ path: path.join(out, `${appName}-replays-processing-${theme}${vp ? '-390' : ''}.png`) });
      await f.btn.click();
      await page.getByText('Processing failed', { exact: true }).nth(1).waitFor({ timeout: 10000 }).catch(() => {});
      check(`${tag} placeholder: processing failed`, /couldn.t be processed after several tries/.test(await page.locator('main').innerText()));
      await d.btn.click();
      check(`${tag} placeholder: no walk-bys recorded`, await page.getByText('No walk-bys recorded').first().isVisible().catch(() => false) || (await page.getByText('No walk-bys recorded').first().waitFor({ timeout: 5000 }).then(() => true).catch(() => false)));
      check(`${tag} no page errors`, errors.length === 0, errors.join(' ; '));
      if (vp) check(`${tag} no horizontal page scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await ctx.close();
    }
  }
} finally {
  if (workerSaved) {
    await db.query('DELETE FROM worker_status');
    for (const r of workerSaved) {
      await db.query('INSERT INTO worker_status (worker_id, pid, state, current_job_id, engines, config, started_at, heartbeat_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [r.worker_id, r.pid, r.state, r.current_job_id, r.engines, typeof r.config === 'string' ? r.config : JSON.stringify(r.config), r.started_at, r.heartbeat_at]);
    }
  }
  if (jobIds.length) await db.query(`DELETE FROM processing_jobs WHERE id IN (${jobIds.map(() => '?').join(',')})`, jobIds);
  const ids = Object.values(sched);
  if (ids.length) await db.query(`DELETE FROM schedules WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
  const [[left]] = await db.query("SELECT COUNT(*) n FROM processing_jobs WHERE segment_path LIKE '%backlog-fixture%'");
  console.log(`cleanup: fixture jobs left ${left.n}`);
  await browser.close();
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${failed ? 'FAILED' : 'ALL PASS'} (${results.length - failed}/${results.length})`);
process.exit(failed ? 1 : 0);
