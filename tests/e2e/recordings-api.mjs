// Raw footage of a class (owner 2026-11-18: "where are the vids of today"), against the live APIserver + fixture DB.
// A processing_jobs row is inserted for teacher A's class (removed after). With REC_FIXTURE=camera_<id>/<file>.mp4 (a
// SYNTHETIC test-pattern recording in the dev recorder's folder) the video itself is fetched with a Range header.
// Usage: node tests/e2e/recordings-api.mjs        (env: API, DB_* from server/APIserver/.env, optional REC_FIXTURE)
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '../../server/APIserver');
const req = createRequire(path.join(apiDir, 'package.json'));
req('dotenv').config({ path: path.join(apiDir, '.env') });
const mysql = req('mysql2/promise');
const API = process.env.API || 'http://localhost:3001';
if (process.env.DB_NAME !== 'safewatch_dev') { console.error('refusing: DB_NAME must be safewatch_dev'); process.exit(2); }
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, dateStrings: true });
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const login = async (role, email) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'password123' }) })).json()).token;
const get = async (url, token, headers = {}) => { const r = await fetch(`${API}${url}`, { headers: { ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) } }); const ct = r.headers.get('content-type') || ''; return { s: r.status, ct, b: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) }; };

const admin = await login('admin', 'admin@safewatch.local');
const tA = await login('teacher', 'teacher@safewatch.local');
const tB = await login('teacher', 'rivera@fixture.safewatch.local');
const sched = async (email) => (await db.query(
  `SELECT s.id, s.camera_ids, s.session_date FROM schedules s JOIN teachers t ON t.id = s.teacher_id WHERE t.email = ?
    ORDER BY s.session_date DESC, s.id LIMIT 1`, [email]))[0][0];
const sA = await sched('teacher@safewatch.local');
const camIds = typeof sA.camera_ids === 'string' ? JSON.parse(sA.camera_ids) : sA.camera_ids;   // mysql2 parses JSON columns
const cam = Number(camIds[0]);
const fixture = process.env.REC_FIXTURE || `camera_${cam}/2000-01-01_00-00-00-000000.mp4`;   // absent file unless given
const [ins] = await db.query(
  `INSERT INTO processing_jobs (segment_path, camera_id, schedule_id, segment_start, segment_end, state, enqueued_at)
   VALUES (?, ?, ?, ?, ?, 'done', NOW())`, [fixture, cam, sA.id, `${sA.session_date} 07:30:00`, `${sA.session_date} 07:35:00`]
).catch(async (e) => { if (e.code === 'ER_DUP_ENTRY') return [{ insertId: (await db.query('SELECT id FROM processing_jobs WHERE segment_path = ?', [fixture]))[0][0].id, reused: true }]; throw e; });
const jobId = ins.insertId; const reused = Boolean(ins.reused);
try {
  check('no token -> 401', (await get(`/api/recordings?schedule_id=${sA.id}`)).s === 401);
  check('missing schedule_id -> 400', (await get('/api/recordings', admin)).s === 400);
  check('bad schedule_id -> 400', (await get('/api/recordings?schedule_id=abc', tA)).s === 400);
  check('unknown class -> 404', (await get('/api/recordings?schedule_id=99999999', admin)).s === 404);
  check("teacher B on teacher A's class -> 403", (await get(`/api/recordings?schedule_id=${sA.id}`, tB)).s === 403);
  const la = await get(`/api/recordings?schedule_id=${sA.id}`, tA);
  const seg = la.b?.segments?.find((x) => x.id === jobId);
  check('owning teacher -> 200 and the list holds the SQL row', la.s === 200 && la.b.configured === true && Boolean(seg), `${la.s} configured=${la.b?.configured} n=${la.b?.segments?.length}`);
  const ad = await get(`/api/recordings?schedule_id=${sA.id}`, admin);
  check('admin -> 200, same row', ad.s === 200 && ad.b.segments.some((x) => x.id === jobId));
  check('forged video token -> 401', (await get(`/api/recordings/${jobId}/video?token=forged.token.value`)).s === 401);
  if (seg && seg.available) {
    const other = (await db.query('SELECT id FROM processing_jobs WHERE id <> ? ORDER BY id DESC LIMIT 1', [jobId]))[0][0];
    if (other) check('token of this recording on another id -> 403', (await get(seg.video_url.replace(`/${jobId}/`, `/${other.id}/`))).s === 403);
    const v = await get(seg.video_url, null, { Range: 'bytes=0-65535' });
    check('video with Range -> 206, video/mp4, bytes', v.s === 206 && v.ct.startsWith('video/mp4') && v.b.length === 65536, `${v.s} ${v.ct} ${v.b.length} B`);
    const ftyp = v.b.slice(4, 8).toString('latin1');
    check('it is an MP4 (ftyp box first)', ftyp === 'ftyp', ftyp);
  } else {
    check('no file on this server -> available:false, no URL (retention)', seg && seg.available === false && seg.video_url === null, `available=${seg?.available}`);
  }
} finally {
  if (!reused) await db.query('DELETE FROM processing_jobs WHERE id = ?', [jobId]);
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
