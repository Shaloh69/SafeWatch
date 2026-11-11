// S6.4 Camera health API matrix: live APIserver + fixture DB (P1), numbers checked against SQL.
// Flips CAM 2 online and back through the real PUT (restored in finally). Usage: node tests/e2e/camera-health-api.mjs
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '../../server/APIserver');
const req = createRequire(path.join(apiDir, 'package.json'));
req('dotenv').config({ path: path.join(apiDir, '.env') });
const mysql = req('mysql2/promise');
const API = process.env.API || 'http://localhost:3001';
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const login = async (role) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json()).token;
const call = async (method, url, token, body) => { const r = await fetch(`${API}${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, b: await r.json().catch(() => null) }; };
const pad = (n) => String(n).padStart(2, '0');
const day = (back) => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const at = (() => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; })();
const qs = `from=${day(13)}&to=${day(0)}&at=${at}`;

const admin = await login('admin'), teacher = await login('teacher');
const [[cam1]] = await db.query("SELECT id, status FROM cameras WHERE name = 'CAM 1 - Workshop Entrance'");
const [[cam2]] = await db.query("SELECT id, status FROM cameras WHERE name = 'CAM 2 - Welding Bay'");
try {
  check('no token → 401', (await call('GET', `/api/cameras/health?${qs}`)).s === 401);
  check('teacher → 403 (admin page)', (await call('GET', `/api/cameras/health?${qs}`, teacher)).s === 403);
  for (const [label, q] of [['missing dates', ''], ['bad to', `from=${day(3)}&to=2026-02-30`], ['range > 31 days', `from=${day(40)}&to=${day(0)}`], ['bad at', `${qs.replace(/at=[^&]+/, 'at=7pm')}`]])
    check(`400 on ${label}`, (await call('GET', `/api/cameras/health?${q}`, admin)).s === 400);

  const h = await call('GET', `/api/cameras/health?${qs}`, admin);
  const c1 = h.b.cameras.find((c) => c.id === cam1.id), c2 = h.b.cameras.find((c) => c.id === cam2.id);
  check('200, every camera, 14 strip days each', h.s === 200 && h.b.cameras.length === (await db.query('SELECT COUNT(*) n FROM cameras'))[0][0].n && h.b.cameras.every((c) => c.days.length === 14));
  const [sqlDays] = await db.query(`SELECT DATE_FORMAT(sc.session_date, '%Y-%m-%d') d, COUNT(*) n FROM events e JOIN schedules sc ON sc.id = e.schedule_id
    WHERE e.camera_id = ? AND sc.session_date BETWEEN ? AND ? GROUP BY d`, [cam1.id, day(13), day(0)]);
  const want = Object.fromEntries(sqlDays.map((r) => [r.d, Number(r.n)]));
  check('CAM 1: walk-bys per day equal SQL', c1.days.every((d) => d.walkbys === (want[d.date] ?? 0)), c1.days.map((d) => d.walkbys).join(','));
  const [[l]] = await db.query("SELECT DATE_FORMAT(MAX(started_at), '%Y-%m-%d %H:%i:%s') w FROM events WHERE camera_id = ?", [cam1.id]);
  check('CAM 1: last walk-by = newest event', String(c1.last_walkby_at).replace('T', ' ').slice(0, 19) === l.w, `${c1.last_walkby_at} vs ${l.w}`);
  // Time of day: a fixture class on CAM 1 may be in session while the suite runs, and no Pi publishes in dev → the API
  // rightly says 'attention' with exactly that reason (seen 2026-11-11 14:xx). Anything else is still a failure.
  const liveOnly = c1.verdict === 'attention' && c1.reasons.length === 1 && /in session but the Pi is not publishing/.test(c1.reasons[0]);
  check('CAM 1: online, verdict ok (or only "class in session, Pi not publishing"), no silent classes',
    c1.status === 'online' && (c1.verdict === 'ok' || liveOnly) && c1.silent_sessions.length === 0, `${c1.verdict} ${c1.reasons.join('; ')}`);
  const [silentSql] = await db.query(`SELECT sc.id FROM schedules sc WHERE JSON_CONTAINS(sc.camera_ids, CAST(? AS JSON)) AND sc.session_date BETWEEN ? AND ? AND sc.session_date < ?
    AND NOT EXISTS (SELECT 1 FROM events e WHERE e.schedule_id = sc.id AND e.camera_id = ?)`, [String(cam2.id), day(13), day(0), day(0), cam2.id]);
  check('CAM 2: offline → verdict down, silent class windows = SQL', c2.verdict === 'down' && c2.silent_sessions.length === silentSql.length && silentSql.length >= 1 && c2.reasons[0] === 'Camera is offline',
    `${c2.silent_sessions.length} vs ${silentSql.length}: ${c2.reasons.join('; ')}`);
  // S3.0b+ (2026-11-10): processing_jobs exists, so the backlog is tracked (numbers: backlog-ui.mjs)
  check('backlog tracked, with a pending figure and an estimate that is a number or null (never a fake 0)', h.b.backlog.tracked === true && Number.isInteger(h.b.backlog.pending_video_s) && (h.b.backlog.estimate_s === null || Number.isInteger(h.b.backlog.estimate_s)));
  check('recorder state is a boolean per camera (reachable or not), never a crash', h.b.cameras.every((c) => typeof c.recorder.reachable === 'boolean'), `reachable: ${h.b.recorder_reachable}`);

  // action: bring CAM 2 back online → it still had a silent class → attention (not ok)
  check('PUT CAM 2 online → 200', (await call('PUT', `/api/cameras/${cam2.id}/status`, admin, { status: 'online' })).s === 200);
  const h2 = await call('GET', `/api/cameras/health?${qs}`, admin);
  const c2b = h2.b.cameras.find((c) => c.id === cam2.id);
  check('CAM 2 online with a silent class → verdict attention + reason', c2b.verdict === 'attention' && c2b.reasons.some((r) => /no walk-bys/.test(r)), c2b.reasons.join('; '));
} finally {
  await call('PUT', `/api/cameras/${cam2.id}/status`, admin, { status: cam2.status });
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
