// S1: the checked-in end-to-end suite. Live local stack, fixture data only (P1), never mocks (§2c).
//
//   cd tests/e2e && npm ci && node run-all.mjs [--own-api] [--only a,b] [--no-ui]
//
// Setup: refuses any DB but the local dev one, checks the stack, reseeds before EVERY suite (suites
// change fixtures, e.g. naming an Unknown). Teardown: reseeds again. Exit code 1 if any suite fails.
// --own-api   start APIserver here (needs :3001 free), restart it before suites that use up the
//             in-memory per-IP limiter budget, stop it at the end. Without it, a re-run of
//             request-access-ui within the hour needs a manual API restart.
// UI suites write screenshots to design/screenshots/e2e/<suite>/ (gitignored). A green run is NOT
// a screen PASS: the screenshots still have to be read (TRACK-RULES §3).
//
// Server-PC dev stack (2026-11-09): the stack runs on desktop-vf3d79q, the DB is reached through an
// SSH tunnel as sw_dev (which cannot see the production `safewatch` DB):
//   ssh -N -L 33063:127.0.0.1:3306 unkno@100.73.32.85     (keep open)
//   node --env-file=.env.server run-all.mjs                 (.env.server is gitignored; see CONTINUE)
// .env.server sets API/ADMIN/TEACHER to http://100.73.32.85:<port>, DB_* for the tunnel, and
// API_RESTART_CMD (run in a shell) to restart the remote API before suites that need a fresh limiter.
import { spawn, spawnSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const apiDir = path.join(root, 'server/APIserver');
const req = createRequire(path.join(apiDir, 'package.json'));
req('dotenv').config({ path: path.join(apiDir, '.env') });
const API = process.env.API || 'http://localhost:3001';
const ADMIN = process.env.ADMIN || 'http://localhost:3100';
const TEACHER = process.env.TEACHER || 'http://localhost:3102';
const args = process.argv.slice(2);
const ownApi = args.includes('--own-api');
const noUi = args.includes('--no-ui');
const only = (args[args.indexOf('--only') + 1] && args.includes('--only')) ? args[args.indexOf('--only') + 1].split(',') : null;

// name, file, extra args, ui?, needsFreshLimiter?, probesOnly? (no assertions: exit 0 = it ran, not passed)
const SUITES = [
  ['events-api', 'events-api.mjs', [], false, false],
  ['access-requests-api', 'access-requests-api.mjs', [], false, false],
  ['analytics-api', 'analytics-api.mjs', [], false, false],
  ['analytics-ui', 'analytics-ui.mjs', ['@out'], true, false],
  ['analytics-export', 'analytics-export.mjs', ['@out'], true, false],
  ['dashboard-ui', 'dashboard-ui.mjs', ['@out'], true, false],
  ['dashboard-violations', 'dashboard-violations.mjs', ['@out'], true, false],
  ['camera-health-api', 'camera-health-api.mjs', [], false, false],
  ['camera-health-ui', 'camera-health-ui.mjs', ['@out'], true, false],
  ['camera-region-api', 'camera-region-api.mjs', [], false, false],
  ['unknown-backfill-api', 'unknown-backfill-api.mjs', [], false, false],
  ['teacher-scope-api', 'teacher-scope-api.mjs', [], false, false],
  ['roster-api', 'roster-api.mjs', [], false, false],   // R-1 / D-6 class roster
  ['live-api', 'live-api.mjs', [], false, false],       // live view through the API (owner 2026-11-17, R-14 amended)
  ['recordings-api', 'recordings-api.mjs', [], false, false],   // raw footage of a class (owner 2026-11-18)
  ['schedule-repeat-api', 'schedule-repeat-api.mjs', [], false, false],   // R-2 repeating classes + semesters (2026-11-26)
  ['shared-entrance-api', 'shared-entrance-api.mjs', [], false, false],   // several classes on one camera (2026-11-26)
  ['schedule-repeat-ui', 'schedule-repeat-ui.mjs', ['@out'], true, false],
  ['student-delete-ui', 'student-delete-ui.mjs', ['@out'], true, false],   // delete a student (2026-11-26)
  ['replay-conf-ui', 'replay-conf-ui.mjs', ['@out'], true, false],         // confidence on every box (2026-11-26)
  ['ppe-items-ui', 'ppe-items-ui.mjs', ['@out'], true, false],             // sheet Worn / Missing / Not seen (2026-11-26)
  // not here: camera-filter-ui (needs SCHEDULE + deploy/dev-hosts/vf-dev-twocam.ps1) and student-delete-api (runs ON vf,
  // next to the dev API's CLIPS_DIR): run them by hand as their headers say
  ['cors-key-api', 'cors-key-api.mjs', [], false, false],
  ['route-matrix-api', 'route-matrix-api.mjs', [], false, true],   // S1.2; fresh: the access-request form counts every request per IP
  ['alerts-retired-api', 'alerts-retired-api.mjs', [], false, false],
  ['socket-auth', 'socket-auth.mjs', [], false, false],
  ['socket-live-ui', 'socket-live-ui.mjs', ['@out'], true, false],
  ['camera-region-ui', 'camera-region-ui.mjs', ['@out'], true, false],
  ['backlog-ui', 'backlog-ui.mjs', ['@out'], true, false],
  ['worker-status-ui', 'worker-status-ui.mjs', ['@out'], true, false],
  ['media-crop', 'media-crop.mjs', ['@out'], true, false],
  ['auth-ratelimit', 'auth-ratelimit.mjs', ['@out'], true, false],
  ['unknown-clip-ui', 'unknown-clip-ui.mjs', ['@out'], true, false],
  ['student-profile-ui', 'student-profile-ui.mjs', ['@out'], true, false],
  ['saved-faces-ui', 'saved-faces-ui.mjs', ['@out'], true, false],
  ['roster-ui', 'roster-ui.mjs', ['@out'], true, false],   // R-1 roll + class-list editor
  ['live-ui', 'live-ui.mjs', ['@out'], true, false],       // Replays Live | Recordings (needs a dev MediaMTX + test pattern)
  ['raw-footage-ui', 'raw-footage-ui.mjs', ['@out'], true, false],   // needs REC_FIXTURE (a synthetic dev recording)
  ['request-access-ui', 'request-access-ui.mjs', ['@out'], true, true],
  ['replays-ui', 'replays-ui.mjs', ['@out', 'shots'], true, false, true],
];
// --only with a name that is not a suite used to run NOTHING and still print "ALL ... PASS" (found 2026-11-17)
if (only) {
  const unknown = only.filter((n) => !SUITES.some(([name]) => name === n));
  if (unknown.length) { console.log(`FAIL  unknown suite name(s): ${unknown.join(', ')}`); process.exit(2); }
}

const up = async (url) => { try { const r = await fetch(url, { signal: AbortSignal.timeout(4000) }); return r.status < 500; } catch { return false; } };
const waitUp = async (url, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await up(url)) return true; await new Promise((r) => setTimeout(r, 300)); } return false; };

function reseed() {
  for (const s of ['seed-dev-data.js', 'seed-fixtures.js']) {
    const r = spawnSync(process.execPath, [path.join('scripts', s)], { cwd: apiDir, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${s} failed:\n${r.stderr || r.stdout}`);
  }
}

let apiProc = null;
async function startApi() {
  apiProc = spawn(process.execPath, ['src/index.js'], { cwd: apiDir, stdio: ['ignore', 'ignore', 'pipe'] });
  apiProc.stderr.on('data', () => {});
  if (!(await waitUp(`${API}/health`))) throw new Error('APIserver did not come up on ' + API);
}
async function stopApi() {
  if (!apiProc) return;
  const p = apiProc; apiProc = null;
  await new Promise((r) => { p.once('exit', r); p.kill(); setTimeout(r, 3000); });
  for (let i = 0; i < 30 && (await up(`${API}/health`)); i++) await new Promise((r) => setTimeout(r, 200));
}

// ---- setup ----
const localDocker = process.env.DB_HOST === '127.0.0.1' && process.env.DB_PORT === '33062';
const serverDevTunnel = process.env.DB_HOST === '127.0.0.1' && process.env.DB_NAME === 'safewatch_dev' && process.env.DB_USER === 'sw_dev';
// R-30 (2026-11-10): no dev servers or dev DB on the laptop. The suite runs ON the UniThrift server
// (`node tools/dev-hosts.mjs test`), against the server-PC safewatch_dev tunnel only.
if (localDocker || ownApi) {
  console.error('Refusing: --own-api / the laptop Docker DB (127.0.0.1:33062) are retired (R-30). Run `node tools/dev-hosts.mjs test` instead.');
  process.exit(2);
}
if (!localDocker && !serverDevTunnel) {
  console.error('Refusing to run: DB is neither the local dev DB (127.0.0.1:33062) nor the server-PC safewatch_dev tunnel (sw_dev). P2.');
  process.exit(2);
}
const remoteRestart = process.env.API_RESTART_CMD || '';
if (ownApi && remoteRestart) { console.error('--own-api starts a LOCAL API; with API_RESTART_CMD the API is remote. Drop --own-api.'); process.exit(2); }
// Remote commands (ssh) run with FILE handles for stdout/stderr, not pipes: on Windows, ssh.exe whose output is a pipe
// never exits after the remote command ends (measured on the UniThrift server 2026-11-11: pipes hit the 30 s timeout,
// file handles returned in 0.5 s with the same output). Returns a spawnSync-shaped result.
function runRemote(cmd, timeout) {
  const f = path.join(os.tmpdir(), `safewatch-remote-${process.pid}-${Date.now()}.out`);
  const fd = fs.openSync(f, 'w');
  const r = spawnSync(cmd, { shell: true, timeout, stdio: ['ignore', fd, fd] });
  fs.closeSync(fd);
  const out = fs.readFileSync(f, 'utf8'); fs.rmSync(f, { force: true });
  return { status: r.status, signal: r.signal, stdout: out, stderr: r.error ? r.error.message : '' };
}
async function restartRemoteApi() {
  const r = runRemote(remoteRestart, 120_000);
  if (r.status !== 0) throw new Error('API_RESTART_CMD failed:\n' + (r.stderr || r.stdout));
  if (!(await waitUp(`${API}/health`, 60000))) throw new Error('remote APIserver did not come back on ' + API);
}
if (ownApi) {
  if (await up(`${API}/health`)) { console.error(`--own-api: something already answers on ${API}. Stop it first.`); process.exit(2); }
  await startApi();
}
const missing = [];
if (!(await up(`${API}/health`))) missing.push(`APIserver ${API}`);
if (!noUi) for (const [n, u] of [['admin dashboard', ADMIN], ['teacher portal', TEACHER]]) if (!(await up(`${u}/login`))) missing.push(`${n} ${u}`);
if (missing.length) { console.error('Stack not up: ' + missing.join(', ') + '\nSee docs/track/CONTINUE-*.md "Stack".'); await stopApi(); process.exit(2); }

// ---- run ----
const summary = [];
try {
  for (const [name, file, extra, ui, fresh, probesOnly] of SUITES) {
    if (only && !only.includes(name)) continue;
    if (noUi && ui && name !== 'auth-ratelimit') { summary.push([name, 'SKIP (--no-ui)']); continue; }
    reseed();
    if (fresh && ownApi) { await stopApi(); await startApi(); }
    if (fresh && remoteRestart) await restartRemoteApi();
    const out = path.join(root, 'design/screenshots/e2e', name);
    const argv = extra.map((a) => (a === '@out' ? out : a));
    const env = { ...process.env, API, ADMIN, TEACHER, ...(noUi ? { NO_UI: '1' } : {}) };
    console.log(`\n=== ${name} ===`);
    const t = Date.now();
    // access-requests-api fakes client IPs with 127.x source addresses, so it must run on the API's
    // own machine: with E2E_REMOTE_RUN (a shell template, {file} = suite file) it runs there over SSH.
    const onApiHost = name === 'access-requests-api' && process.env.E2E_REMOTE_RUN;
    const r = onApiHost
      ? runRemote(process.env.E2E_REMOTE_RUN.replace('{file}', file), 15 * 60_000)
      : spawnSync(process.execPath, [path.join(here, file), ...argv], { cwd: root, env, encoding: 'utf8', timeout: 15 * 60_000 });
    const lines = (r.stdout || '').split('\n');
    process.stdout.write((probesOnly ? lines.slice(0, 12) : lines.filter((l) => /^(PASS|FAIL|SKIP|ALL PASS|\d+ FAILED)/.test(l) || /FAIL|SKIPPED/.test(l))).join('\n') + '\n');
    if (r.status !== 0 && r.stderr) process.stdout.write(r.stderr.split('\n').slice(0, 8).join('\n') + '\n');
    const verdict = r.status !== 0 ? `FAIL (exit ${r.status ?? r.signal})` : probesOnly ? 'RAN (probes only: read the screenshots)' : 'PASS';
    summary.push([name, verdict, `${((Date.now() - t) / 1000).toFixed(0)} s`]);
  }
} finally {
  // ---- teardown ----
  try { reseed(); } catch (e) { console.error('teardown reseed failed: ' + e.message); }
  await stopApi();
}
console.log('\n=== summary ===');
for (const row of summary) console.log(row.join('  '));
const failed = summary.filter(([, s]) => s.startsWith('FAIL')).length;
console.log(failed ? `${failed} suite(s) FAILED` : 'ALL ASSERTING SUITES PASS (probe-only suites still need their screenshots read)');
process.exit(failed ? 1 : 0);
