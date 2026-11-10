// Spec §3.10 + R-28: admin Settings → Detection (the worker's effective values + retention, read-only) and the Camera
// health worker line, against the LIVE API with the worker_status row driven through each state (fixture worker id,
// never a real host). Expected values come from the API response itself. The rows that were there before are put back.
// Usage: node tests/e2e/worker-status-ui.mjs <outdir>     (env: API, ADMIN, TEACHER, DB_*)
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
if (process.env.DB_NAME !== 'safewatch_dev') throw new Error(`refusing DB ${process.env.DB_NAME}`);
const login = async (role) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json());
const pad = (n) => String(n).padStart(2, '0');
const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const healthQs = (() => { const t = new Date(); const f = new Date(); f.setDate(f.getDate() - 13); return `from=${local(f)}&to=${local(t)}`; })();

const ID = 'e2e-fixture-worker';
let jobId = null;
const saved = (await db.query('SELECT * FROM worker_status'))[0];
const browser = await chromium.launch({ channel: 'chrome' });
const admin = await login('admin');
const teacher = await login('teacher');
const H = { headers: { Authorization: `Bearer ${admin.token}` } };

// A realistic config: the worker's own schema (status.effective_config) taken from a row a worker wrote, with the
// production backend named (the last writer may have been the fixture-truth regression run).
const base = saved.find((r) => r.config)?.config;
if (!base) throw new Error('no worker_status row with a config to copy: start the worker once first');
const cfg = typeof base === 'string' ? JSON.parse(base) : base;
for (const v of cfg.values) { if (v.key === 'PPE_BACKEND') v.value = 'openvino'; if (v.key === 'MODEL') v.value = 'ppe_openvino_model'; }

async function setRows(rows) {
  await db.query('DELETE FROM worker_status');
  for (const r of rows) {
    await db.query(`INSERT INTO worker_status (worker_id, pid, state, current_job_id, engines, config, started_at, heartbeat_at)
      VALUES (?, 4242, ?, ?, 'real', ?, NOW() - INTERVAL 2 HOUR, NOW() - INTERVAL ? SECOND)`, [r.id || ID, r.state, r.job ?? null,
      JSON.stringify(r.window ? { ...cfg, values: [...cfg.values.filter((v) => v.key !== 'WORKER_WINDOW'), { group: 'Processing', key: 'WORKER_WINDOW', label: 'Runs only between', value: r.window, unit: '', calibrated: null, note: '' }] } : cfg),
      r.age || 0]);
  }
}
async function open(app, auth, route, theme) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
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
async function detection(theme = 'dark') {
  const o = await open(ADMIN, admin, '/settings', theme);
  await o.page.getByRole('button', { name: /Detection/ }).click();
  await o.page.locator('[data-worker-state]').waitFor({ timeout: 15000 });
  return o;
}
async function health(theme = 'dark') {
  const o = await open(ADMIN, admin, '/camera-health', theme);
  await o.page.locator('[data-worker-state]').waitFor({ timeout: 20000 });
  return o;
}
const apiDetection = async () => (await (await fetch(`${API}/api/system/detection`, H)).json());

try {
  // ── never ──
  await setRows([]);
  let o = await health();
  check('never: health line says the worker has never run', (await o.page.locator('[data-worker-state="never"]').innerText()).includes('has never run'));
  await o.ctx.close();
  o = await detection();
  check('never: Detection shows no values, says why', await o.page.getByText('No values yet').isVisible());
  await o.ctx.close();

  // ── running (idle) ──
  await setRows([{ state: 'idle', age: 5 }]);
  const api = await apiDetection();
  const values = api.worker.config.values;
  check('running: API state', api.worker.state === 'running', api.worker.state);
  for (const theme of ['dark', 'light']) {
    o = await detection(theme);
    const p = o.page;
    if (theme === 'dark') {
      check('running: worker card title + host', (await p.locator('[data-worker-state="running"]').innerText()).includes(`AI worker running`) && (await p.locator('[data-worker-state]').innerText()).includes(ID));
      check('values table: one row per API value', (await p.locator('tr[data-key]').count()) === values.length, `${await p.locator('tr[data-key]').count()} vs ${values.length}`);
      const nc = values.filter((v) => v.calibrated === false).length;
      check('"Not calibrated" badges = API thresholds flagged uncalibrated', (await p.getByText('Not calibrated', { exact: true }).count()) === nc, `${nc}`);
      const sim = values.find((v) => v.key === 'SIMILARITY_THRESHOLD');
      check('SIMILARITY_THRESHOLD row shows the API value', (await p.locator('tr[data-key="SIMILARITY_THRESHOLD"] td').nth(1).innerText()).trim() === String(sim.value), String(sim.value));
      check('PPE_BACKEND row = openvino', (await p.locator('tr[data-key="PPE_BACKEND"] td').nth(1).innerText()).trim() === 'openvino');
      check('MIN_FACE_PX shows its unit', (await p.locator('tr[data-key="MIN_FACE_PX"] td').nth(1).innerText()).trim().endsWith('px'));
      check('no input or editable control in the values table', (await p.locator('table input, table select, table textarea').count()) === 0);
      const rec = api.retention.recordings;
      check('retention: 7 days policy', await p.getByText(`${rec.policy_days} days`, { exact: true }).isVisible());
      check('retention: recorder state honest', await p.getByText(rec.recorder_reachable ? /deletes them after/ : /Recorder unreachable/).isVisible());
      check('uptime line', (await p.getByText(/^Up \d/).innerText()).startsWith('Up 2 h'));
    }
    await p.screenshot({ path: path.join(out, `admin-settings-detection-${theme}.png`), fullPage: true });
    check(`no console/page errors (settings ${theme})`, o.errors.length === 0, o.errors.join(' | '));
    await o.ctx.close();
  }
  o = await health('light');
  check('running: health line quiet (no alert role)', (await o.page.locator('[data-worker-state="running"]').getAttribute('role')) === null);
  await o.page.screenshot({ path: path.join(out, 'admin-camera-health-worker-running-light.png') });
  await o.ctx.close();

  // ── processing ──
  await setRows([{ state: 'processing', job: 26, age: 3 }]);
  o = await detection();
  check('processing: title + segment number', (await o.page.locator('[data-worker-state]').innerText()).includes('processing footage') && await o.page.getByText(/processing segment #26/).isVisible());
  await o.ctx.close();

  // ── not responding (beat 10 min old, no clean stop), with 5 min of video queued ──
  await setRows([{ state: 'processing', job: 26, age: 600 }]);
  const [[cam]] = await db.query("SELECT id FROM cameras ORDER BY id LIMIT 1");
  const [jr] = await db.query(`INSERT INTO processing_jobs (segment_path, camera_id, schedule_id, segment_start, segment_end, state, enqueued_at)
    VALUES (?, ?, NULL, NOW() - INTERVAL 1 HOUR, NOW() - INTERVAL 55 MINUTE, 'queued', NOW())`, [`camera_${cam.id}/worker-status-fixture.mp4`, cam.id]);
  jobId = jr.insertId;
  o = await health();
  const tile = await o.page.locator('[data-tile="Processing backlog"]').innerText();
  check('worker down + video queued: tile promises no time, says why', /5 min queued/.test(tile) && /AI worker not running/.test(tile) && !/~/.test(tile), tile.replace(/\n/g, ' | '));
  check('  …in red', /text-violation/.test(await o.page.locator('[data-tile="Processing backlog"] span').nth(1).getAttribute('class')));
  const nr = o.page.locator('[data-worker-state="not_responding"]');
  const nrText = await nr.innerText();
  check('not responding: red alert line', (await nr.getAttribute('role')) === 'alert' && (await nr.getAttribute('class')).includes('border-violation'), nrText.slice(0, 90));
  check('not responding: says when it was last heard', nrText.includes('last heard 10 min ago'));
  check('not responding: claims no current job', !nrText.includes('#26'));
  await o.page.screenshot({ path: path.join(out, 'admin-camera-health-worker-down-dark.png') });
  check('no console/page errors (health)', o.errors.length === 0, o.errors.join(' | '));
  await o.ctx.close();

  // ── stopped ──
  await setRows([{ state: 'stopped', age: 900 }]);
  o = await health();
  const st = await o.page.locator('[data-worker-state="stopped"]').innerText();
  check('stopped: amber line, exited cleanly', st.includes('AI worker stopped') && st.includes('exited cleanly'));
  await o.ctx.close();

  // ── R-28: night-only worker, stopped OUTSIDE its window = off on schedule (video still queued from above) ──
  const tz = process.env.APP_TZ || 'Asia/Manila';
  const hm = (addMin) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(Date.now() + addMin * 60000));
  const win = `${hm(120)}-${hm(180)}`;
  await setRows([{ state: 'stopped', age: 900, window: win }]);
  const offApi = (await apiDetection()).worker;
  check('off schedule: API state, window, opens in ~2 h', offApi.state === 'off_schedule' && offApi.schedule?.window === win
    && Math.abs(offApi.schedule.opens_in_min - 120) <= 1, JSON.stringify(offApi.schedule));
  o = await health('light');
  const off = o.page.locator('[data-worker-state="off_schedule"]');
  const offText = await off.innerText();
  check('off schedule: quiet "off until <start>" line, no alert, not amber', offText.includes(`AI worker off until ${win.split('-')[0]}`)
    && (await off.getAttribute('role')) === null && !(await off.getAttribute('class')).includes('border-pending'), offText.slice(0, 140));
  const offTile = await o.page.locator('[data-tile="Processing backlog"]').innerText();
  check('off schedule: backlog says "processed from <start>", not "not running", not red', /processed from/.test(offTile)
    && !/not running/.test(offTile) && !/text-violation/.test(await o.page.locator('[data-tile="Processing backlog"] span').nth(1).getAttribute('class')),
    offTile.replace(/\n/g, ' | '));
  await o.page.screenshot({ path: path.join(out, 'admin-camera-health-worker-off-schedule-light.png') });
  await o.ctx.close();
  await setRows([{ state: 'stopped', age: 900, window: `${hm(-60)}-${hm(60)}` }]);
  o = await health();
  const inWin = await o.page.locator('[data-worker-state="stopped"]').innerText();
  check('stopped INSIDE its window: still amber, says it should be running now', inWin.includes('should be running now'), inWin.slice(0, 140));
  await o.ctx.close();

  // ── two workers (single-worker rule) ──
  await setRows([{ state: 'idle', age: 2 }, { id: 'e2e-second-worker', state: 'processing', job: 27, age: 4 }]);
  o = await health();
  check('two fresh workers: warned', (await o.page.locator('[data-worker-state="running"]').innerText()).includes('2 workers running'));
  await o.ctx.close();

  // ── teacher: no Detection section; API refuses ──
  o = await open(TEACHER, teacher, '/settings', 'light');
  await o.page.getByRole('button', { name: /Appearance/ }).waitFor();
  check('teacher: no Detection section', (await o.page.getByRole('button', { name: /Detection/ }).count()) === 0);
  await o.ctx.close();
  check('teacher: API 403', (await fetch(`${API}/api/system/detection`, { headers: { Authorization: `Bearer ${teacher.token}` } })).status === 403);
  check('health API carries no config (values stay on Settings)', !('config' in ((await (await fetch(`${API}/api/cameras/health?${healthQs}`, H)).json()).worker || { config: 1 })));
} finally {
  if (jobId) await db.query('DELETE FROM processing_jobs WHERE id = ?', [jobId]);
  await db.query('DELETE FROM worker_status');
  for (const r of saved) {
    await db.query('INSERT INTO worker_status (worker_id, pid, state, current_job_id, engines, config, started_at, heartbeat_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [r.worker_id, r.pid, r.state, r.current_job_id, r.engines, typeof r.config === 'string' ? r.config : JSON.stringify(r.config), r.started_at, r.heartbeat_at]);
  }
  const [[n]] = await db.query('SELECT COUNT(*) n FROM worker_status WHERE worker_id LIKE ?', ['e2e-%']);
  console.log(`cleanup: e2e worker rows left ${n.n}, original rows restored ${saved.length}`);
  await browser.close();
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(failed ? `${failed} FAILED` : `ALL ${results.length} PASS`);
process.exit(failed ? 1 : 0);
