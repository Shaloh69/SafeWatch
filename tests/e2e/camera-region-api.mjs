// D-18 (S3.7) entrance region API matrix: live APIserver + fixture DB (P1), every write checked in SQL.
// Restores CAM 1's region in finally. Usage: node tests/e2e/camera-region-api.mjs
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
const call = async (method, url, token, body) => { const r = await fetch(`${API}${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined }); return { s: r.status, b: await r.json().catch(() => null) }; };
const stored = async (id) => (await db.query('SELECT entrance_region r FROM cameras WHERE id = ?', [id]))[0][0].r;

const FLOOR = [[0.05, 0.7], [0.95, 0.7], [1, 1], [0, 1]];
const admin = await login('admin'), teacher = await login('teacher');
const [[cam1]] = await db.query("SELECT id, entrance_region FROM cameras WHERE name = 'CAM 1 - Workshop Entrance'");
try {
  check('no token → 401', (await call('PUT', `/api/cameras/${cam1.id}/region`, null, { region: FLOOR })).s === 401);
  check('teacher → 403 (admin only)', (await call('PUT', `/api/cameras/${cam1.id}/region`, teacher, { region: FLOOR })).s === 403);
  check('teacher write left the row alone', (await stored(cam1.id)) === cam1.entrance_region);

  const ok = await call('PUT', `/api/cameras/${cam1.id}/region`, admin, { region: FLOOR });
  check('admin PUT → 200 + the polygon back', ok.s === 200 && JSON.stringify(ok.b.entrance_region) === JSON.stringify(FLOOR), JSON.stringify(ok.b));
  check('DB row = the polygon (JSON)', JSON.stringify(JSON.parse(await stored(cam1.id))) === JSON.stringify(FLOOR), await stored(cam1.id));
  const list = await call('GET', '/api/cameras', admin);
  check('GET /api/cameras (admin) returns it parsed', JSON.stringify(list.b.find((c) => c.id === cam1.id).entrance_region) === JSON.stringify(FLOOR));
  const tl = await call('GET', '/api/cameras', teacher);
  check('GET /api/cameras (teacher) still has no stream_url (S-11)', tl.s === 200 && tl.b.every((c) => !('stream_url' in c)));

  for (const [label, body] of [['2 points', { region: [[0, 0], [1, 1]] }], ['out of 0..1', { region: [[0, 0], [1, 0], [1.2, 1]] }],
    ['string coords', { region: [[0, 0], [1, 0], ['1', 1]] }], ['not a list', { region: { x: 1 } }], ['65 points', { region: Array.from({ length: 65 }, (_, i) => [i / 65, 0.5]) }]]) {
    const r = await call('PUT', `/api/cameras/${cam1.id}/region`, admin, body);
    check(`400 on ${label}`, r.s === 400 && /entrance_region/.test(r.b?.error || ''), JSON.stringify(r.b));
  }
  check('400s left the row unchanged', JSON.stringify(JSON.parse(await stored(cam1.id))) === JSON.stringify(FLOOR));
  check('unknown camera → 404', (await call('PUT', '/api/cameras/999999/region', admin, { region: FLOOR })).s === 404);
  check('bad id → 400', (await call('PUT', '/api/cameras/abc/region', admin, { region: FLOOR })).s === 400);

  const clr = await call('PUT', `/api/cameras/${cam1.id}/region`, admin, { region: null });
  check('null clears → 200, DB NULL', clr.s === 200 && clr.b.entrance_region === null && (await stored(cam1.id)) === null);
} finally {
  await db.query('UPDATE cameras SET entrance_region = ? WHERE id = ?', [cam1.entrance_region, cam1.id]);
  await db.end();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
