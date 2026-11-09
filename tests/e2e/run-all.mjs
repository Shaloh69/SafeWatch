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
import { spawn, spawnSync } from 'child_process';
import path from 'path';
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
  ['auth-ratelimit', 'auth-ratelimit.mjs', ['@out'], true, false],
  ['unknown-clip-ui', 'unknown-clip-ui.mjs', ['@out'], true, false],
  ['student-profile-ui', 'student-profile-ui.mjs', ['@out'], true, false],
  ['request-access-ui', 'request-access-ui.mjs', ['@out'], true, true],
  ['replays-ui', 'replays-ui.mjs', ['@out', 'shots'], true, false, true],
];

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
if (process.env.DB_HOST !== '127.0.0.1' || process.env.DB_PORT !== '33062') {
  console.error('Refusing to run: server/APIserver/.env is not the local dev DB (127.0.0.1:33062). P2.');
  process.exit(2);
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
    const out = path.join(root, 'design/screenshots/e2e', name);
    const argv = extra.map((a) => (a === '@out' ? out : a));
    const env = { ...process.env, API, ADMIN, TEACHER, ...(noUi ? { NO_UI: '1' } : {}) };
    console.log(`\n=== ${name} ===`);
    const t = Date.now();
    const r = spawnSync(process.execPath, [path.join(here, file), ...argv], { cwd: root, env, encoding: 'utf8', timeout: 15 * 60_000 });
    const lines = (r.stdout || '').split('\n');
    process.stdout.write((probesOnly ? lines.slice(0, 12) : lines.filter((l) => /^(PASS|FAIL|ALL PASS|\d+ FAILED)/.test(l) || /FAIL/.test(l))).join('\n') + '\n');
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
