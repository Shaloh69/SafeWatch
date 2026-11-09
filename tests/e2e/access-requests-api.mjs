// S6.4 Request access: live API matrix (public POST + admin queue), checked in the DB.
// Each group sends from its own random 127.x.y.z source address, so the per-IP limiter is tested
// for real without weakening it and re-runs don't trip over each other. Fixture data only; every
// row this script creates uses @access-e2e.example.test and is deleted at the end.
// Usage: node tests/e2e/access-requests-api.mjs       (API=http://localhost:3001)
import http from 'http';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '../../server/APIserver');
const req = createRequire(path.join(apiDir, 'package.json'));
req('dotenv').config({ path: path.join(apiDir, '.env') });
const mysql = req('mysql2/promise');
const API = new URL(process.env.API || 'http://localhost:3001');
const DOMAIN = '@access-e2e.example.test';
const run = Date.now().toString(36);
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };

const randIp = () => `127.${1 + Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 255)}.${1 + Math.floor(Math.random() * 250)}`;
function call(method, p, { body, token, from = randIp() } = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({ host: '127.0.0.1', port: API.port, path: p, method, localAddress: from,
      headers: { ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } },
    (res) => { let s = ''; res.on('data', (c) => (s += c)); res.on('end', () => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ status: res.statusCode, body: j, headers: res.headers }); }); });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}
const db = await mysql.createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const rows = async (email) => (await db.query('SELECT * FROM access_requests WHERE email = ?', [email]))[0];
const login = async (role, email, password) => call('POST', `/api/auth/${role}/login`, { body: { email, password } });
const admin = (await login('admin', 'admin@safewatch.local', 'password123')).body.token;
const teacher = (await login('teacher', 'teacher@safewatch.local', 'password123')).body.token;

try {
  // public departments
  const dep = await call('GET', '/api/access-requests/departments');
  check('GET departments is public (200, id+name only)', dep.status === 200 && dep.body.length > 0 && Object.keys(dep.body[0]).sort().join() === 'id,name', `${dep.body?.length} departments`);
  const deptId = dep.body[0].id;

  // validation (one address for the group: 4 requests < limit 5)
  const v = randIp();
  const bad = [
    ['missing name', { email: `a-${run}${DOMAIN}`, password: 'longenough1' }],
    ['bad email', { name: 'Test Applicant', email: 'not-an-email', password: 'longenough1' }],
    ['short password', { name: 'Test Applicant', email: `a-${run}${DOMAIN}`, password: 'short' }],
    ['unknown department', { name: 'Test Applicant', email: `a-${run}${DOMAIN}`, password: 'longenough1', department_id: 999999 }],
  ];
  for (const [label, b] of bad) {
    const r = await call('POST', '/api/access-requests', { body: b, from: v });
    check(`400 on ${label}`, r.status === 400, `${r.status} ${r.body?.error}`);
  }
  check('nothing stored by the invalid posts', (await rows(`a-${run}${DOMAIN}`)).length === 0);

  // happy path + no-enumeration cases
  const emailA = `applicant-a-${run}${DOMAIN}`;
  const ok = await call('POST', '/api/access-requests', { body: { name: 'Test Applicant A', email: emailA, password: 'chosen-pass-A1', department_id: deptId } });
  const [rowA] = await rows(emailA);
  check('valid request → 202, one pending row with a bcrypt hash', ok.status === 202 && rowA?.status === 'pending' && /^\$2[aby]\$/.test(rowA.password_hash) && rowA.department_id === deptId, `${ok.status} hash ${rowA?.password_hash?.slice(0, 4)}…`);
  const again = await call('POST', '/api/access-requests', { body: { name: 'Test Applicant A', email: emailA, password: 'other-pass-99' } });
  check('same email again → same 202 body, still one row', again.status === 202 && JSON.stringify(again.body) === JSON.stringify(ok.body) && (await rows(emailA)).length === 1);
  const existing = await call('POST', '/api/access-requests', { body: { name: 'Someone', email: 'teacher@safewatch.local', password: 'whatever-123' } });
  check('email of an existing instructor → same 202, no row (no enumeration)', existing.status === 202 && JSON.stringify(existing.body) === JSON.stringify(ok.body) && (await rows('teacher@safewatch.local')).length === 0);
  const emailBot = `bot-${run}${DOMAIN}`;
  const bot = await call('POST', '/api/access-requests', { body: { name: 'Bot', email: emailBot, password: 'botbotbot1', website: 'http://spam' } });
  check('honeypot filled → 202, no row', bot.status === 202 && (await rows(emailBot)).length === 0);

  // per-IP limit: 5 per hour, the 6th is 429
  const lim = randIp(); const codes = []; let retry = null;
  for (let i = 0; i < 6; i++) {
    const r = await call('POST', '/api/access-requests', { body: { name: 'Rate Test', email: `rate-${i}-${run}${DOMAIN}`, password: 'ratelimit-1' }, from: lim });
    codes.push(r.status); if (r.status === 429) retry = r.headers['retry-after'];
  }
  check('per-IP limit: 5 accepted, 6th → 429 + Retry-After', codes.slice(0, 5).every((c) => c === 202) && codes[5] === 429 && Number(retry) > 0, `${codes.join(',')} retry ${retry}`);

  // admin queue: auth + no hash
  check('GET queue without token → 401', (await call('GET', '/api/access-requests')).status === 401);
  check('GET queue as teacher → 403', (await call('GET', '/api/access-requests', { token: teacher })).status === 403);
  const q = await call('GET', '/api/access-requests', { token: admin });
  const qa = q.body.find((r) => r.email === emailA);
  check('GET queue as admin lists it with the department, no password_hash anywhere', q.status === 200 && qa?.department_name === dep.body[0].name && q.body.every((r) => !('password_hash' in r)));
  check('POST approve as teacher → 403', (await call('POST', `/api/access-requests/${rowA.id}/approve`, { token: teacher })).status === 403);

  // before approve: cannot log in
  check('applicant cannot log in before approval (401)', (await login('teacher', emailA, 'chosen-pass-A1')).status === 401);

  // approve → account from the stored hash; hash cleared; 409 twice
  const ap = await call('POST', `/api/access-requests/${rowA.id}/approve`, { token: admin, body: { note: 'welcome' } });
  const [rowA2] = await rows(emailA);
  const [[tA]] = await db.query('SELECT id, name FROM teachers WHERE email = ?', [emailA]);
  check('approve → 200, teacher created, request approved, hash cleared', ap.status === 200 && tA?.id === ap.body.teacher_id && rowA2.status === 'approved' && rowA2.password_hash === null && rowA2.teacher_id === tA.id && rowA2.reviewed_by !== null, `teacher ${tA?.id} "${tA?.name}"`);
  check('approved applicant logs in with the password they chose', (await login('teacher', emailA, 'chosen-pass-A1')).status === 200);
  check('approve again → 409', (await call('POST', `/api/access-requests/${rowA.id}/approve`, { token: admin })).status === 409);
  check('approve unknown id → 404', (await call('POST', '/api/access-requests/99999999/approve', { token: admin })).status === 404);

  // reject → hash cleared, no account
  const emailB = `applicant-b-${run}${DOMAIN}`;
  await call('POST', '/api/access-requests', { body: { name: 'Test Applicant B', email: emailB, password: 'chosen-pass-B1' } });
  const [rowB] = await rows(emailB);
  const rj = await call('POST', `/api/access-requests/${rowB.id}/reject`, { token: admin, body: { note: 'not staff' } });
  const [rowB2] = await rows(emailB);
  check('reject → 200, hash cleared, no account', rj.status === 200 && rowB2.status === 'rejected' && rowB2.password_hash === null && (await db.query('SELECT id FROM teachers WHERE email = ?', [emailB]))[0].length === 0);
  check('rejected applicant cannot log in (401)', (await login('teacher', emailB, 'chosen-pass-B1')).status === 401);
  check('reject again → 409', (await call('POST', `/api/access-requests/${rowB.id}/reject`, { token: admin })).status === 409);

  // race: the email became an instructor after the request was filed → approve refuses (409)
  const emailC = `applicant-c-${run}${DOMAIN}`;
  await call('POST', '/api/access-requests', { body: { name: 'Test Applicant C', email: emailC, password: 'chosen-pass-C1' } });
  const [rowC] = await rows(emailC);
  await call('POST', '/api/teachers', { token: admin, body: { name: 'Provisioned C', email: emailC, password: 'admin-made-C1' } });
  const apC = await call('POST', `/api/access-requests/${rowC.id}/approve`, { token: admin });
  check('approve when the email is already an instructor → 409, nothing changed', apC.status === 409 && (await rows(emailC))[0].status === 'pending', apC.body?.error);
} finally {
  await db.query(`DELETE FROM access_requests WHERE email LIKE ?`, [`%${DOMAIN}`]);
  await db.query(`DELETE FROM teachers WHERE email LIKE ?`, [`%${DOMAIN}`]);
  await db.end();
}
const failed = results.filter((r) => !r).length;
console.log(failed ? `${failed} FAILED of ${results.length}` : `ALL PASS (${results.length})`);
process.exit(failed ? 1 : 0);
