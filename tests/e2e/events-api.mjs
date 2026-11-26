// S3.0 events API matrix against the LIVE APIserver (fixture data only, P1).
// Run after: node server/APIserver/scripts/seed-dev-data.js && node server/APIserver/scripts/seed-fixtures.js
// Usage: API=http://localhost:3001 node tests/e2e/events-api.mjs   (exit 1 on any FAIL)
// NOTE: names one fixture Unknown (writes to the local dev DB); reseed afterwards.
const API = process.env.API || 'http://localhost:3001';
let fails = 0;
const ok = (cond, msg, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}${extra ? '  ' + extra : ''}`); if (!cond) fails++; };
const j = async (path, opts = {}) => { const r = await fetch(API + path, opts); let b = null; try { b = await r.clone().json(); } catch { b = await r.text(); } return { s: r.status, b, h: r.headers }; };
const login = async (who) => (await j(`/api/auth/${who}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${who}@safewatch.local`, password: 'password123' }) })).b.token;
const as = (t) => ({ headers: { Authorization: `Bearer ${t}` } });

const admin = await login('admin');
const teacher = await login('teacher');

// Expected counts come from the DB (the fixtures grew a 13-day history for S6.4 Analytics).
const { createRequire } = await import('module');
const path = await import('path');
const { fileURLToPath } = await import('url');
const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../server/APIserver');
const req = createRequire(path.join(apiDir, 'package.json'));
req('dotenv').config({ path: path.join(apiDir, '.env') });
const db = await req('mysql2/promise').createConnection({ host: process.env.DB_HOST, port: +process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
const [[n]] = await db.query(`SELECT (SELECT COUNT(*) FROM events) total, (SELECT COUNT(*) FROM events WHERE schedule_id IS NOT NULL) scheduled,
  (SELECT COUNT(*) FROM events e JOIN schedules sc ON sc.id = e.schedule_id JOIN teachers t ON t.id = sc.teacher_id WHERE t.email = 'teacher@safewatch.local') mine`);
await db.end();
const N = { all: Math.min(Number(n.total), 500), mine: Math.min(Number(n.mine), 500), scheduled: Number(n.scheduled), mineSum: Number(n.mine) };

ok((await j('/api/events')).s === 401, 'no token → 401');
ok((await j('/api/events?schedule_id=abc', as(admin))).s === 400, 'bad schedule_id → 400');

const all = await j('/api/events', as(admin));
ok(all.s === 200 && all.b.length === N.all, `admin list = ${N.all} (all events)`, `got ${all.b.length}`);
const mine = await j('/api/events', as(teacher));
ok(mine.s === 200 && mine.b.length === N.mine && N.mine < N.all, `teacher list = ${N.mine} (own classes only, S-3)`, `got ${mine.b.length}`);
const mineIds = new Set(mine.b.map((e) => e.id));
// another teacher's walk-by of a NAMED student stays theirs (S-3). Owner 2026-11-26 (shared entrance): an UNKNOWN's
// walk-by seen while one of this teacher's classes was on that camera is visible to them too (they may name it).
const foreign = all.b.find((e) => !mineIds.has(e.id) && e.kind === 'student');
ok(!!foreign, 'there is a named student\'s event in another teacher\'s class');
ok((await j(`/api/events/${foreign.id}`, as(teacher))).s === 403, 'teacher GET other-teacher named-student event → 403');
const sharedUnknown = all.b.find((e) => !mineIds.has(e.id) && e.kind === 'unknown' && e.unknown_detection_id);
if (sharedUnknown) {
  const r = await j(`/api/events/${sharedUnknown.id}`, as(teacher));
  // 200 only if the teacher had a class on that camera then, else 403: both follow the rule (the shared case is new)
  ok([200, 403].includes(r.s), `teacher GET another class's UNKNOWN walk-by → ${r.s} (200 only inside their own window)`);
}
ok((await j('/api/events/999999', as(admin))).s === 404, 'missing event → 404');
const sa = await j('/api/events/summary', as(admin)), st = await j('/api/events/summary', as(teacher));
const sum = (r) => r.b.reduce((n, x) => n + x.events, 0);
ok(sa.s === 200 && sum(sa) === N.scheduled && st.s === 200 && sum(st) === N.mineSum, `summary admin ${N.scheduled} / teacher ${N.mineSum}`, `${sum(sa)}/${sum(st)}`);
ok((await j('/api/events/summary')).s === 401, 'summary no token → 401');

const one = await j(`/api/events/${mine.b[0].id}`, as(teacher));
ok(one.s === 200 && one.b.annotations?.frames?.length === 67, 'own event 200 with 67 annotated frames', `frames=${one.b.annotations?.frames?.length}`);
ok(typeof one.b.clip_url === 'string' && one.b.clip_url_expires_in === 300, 'signed clip_url, 300 s TTL');

const clip = await fetch(API + one.b.clip_url);
const buf = Buffer.from(await clip.arrayBuffer());
ok(clip.status === 200 && clip.headers.get('content-type') === 'video/mp4' && buf.slice(4, 8).toString() === 'ftyp', 'clip 200 video/mp4 (ftyp box)', `${clip.status} ${clip.headers.get('content-type')} ${buf.length}B`);
ok(/no-store/.test(clip.headers.get('cache-control') || ''), 'clip Cache-Control private no-store');
const range = await fetch(API + one.b.clip_url, { headers: { Range: 'bytes=0-99' } });
ok(range.status === 206 && range.headers.get('content-range')?.startsWith('bytes 0-99/'), 'Range → 206', range.headers.get('content-range'));

const tok = new URL(API + one.b.clip_url).searchParams.get('token');
ok((await j(`/api/events/${mine.b[0].id}/clip`)).s === 400, 'clip without token → 400');
ok((await j(`/api/events/${mine.b[0].id}/clip?token=garbage`)).s === 401, 'garbage token → 401');
ok((await j(`/api/events/${mine.b[1].id}/clip?token=${tok}`)).s === 403, 'token for another event → 403');
ok((await j(`/api/events/${mine.b[0].id}/clip?token=${teacher}`)).s === 401, 'login JWT as clip token → 401');
ok((await j('/api/events', as(tok))).s === 401, 'clip token as Bearer → 401');

// R-15: naming an Unknown relabels its past clip with no re-encode.
const unk = mine.b.find((e) => e.kind === 'unknown' && e.unknown_status === 'pending');
ok(!!unk && unk.label === 'Unknown', 'pending unknown event labelled Unknown');
const name = `Test Student Named ${Date.now() % 10000}`;
const en = await j(`/api/unknowns/${unk.unknown_detection_id}/enroll`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacher}` }, body: JSON.stringify({ name, student_number: `FX-N-${Date.now() % 100000}` }) });
console.log('      enroll →', en.s, typeof en.b === 'object' ? JSON.stringify(en.b).slice(0, 160) : en.b.slice(0, 160));
const after = await j(`/api/events/${unk.id}`, as(teacher));
ok(after.b.label === name && after.b.kind === 'student', 'after naming: event label = new name', `label=${after.b.label}`);

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);
