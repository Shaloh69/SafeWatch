// Live view through the API (owner 2026-11-17, R-14 amended). Live APIserver + fixture DB (+ a dev MediaMTX with a
// test pattern when LIVE_CAM is set). Usage: node tests/e2e/live-api.mjs   [LIVE_CAM=<camera id publishing in dev>]
// Proves: login required; a teacher gets 403 (and no list entry) for a camera that is not their class's right now; bad
// file names 400; admin gets the playlist (200 + #EXTM3U) when the dev recorder publishes, else a clean 503/404;
// a teacher whose class is on the camera NOW gets it (schedule created here, removed after).
const API = process.env.API || 'http://localhost:3001';
const LIVE_CAM = Number(process.env.LIVE_CAM || 0);
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const login = async (role, email) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email || `${role}@safewatch.local`, password: 'password123' }) })).json()).token;
const req = async (path, token, opts = {}) => {
  const r = await fetch(`${API}${path}`, { ...opts, headers: { ...(opts.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* playlist */ }
  return { s: r.status, text, json };
};

const admin = await login('admin');
const teacher = await login('teacher');
const me = (await req('/api/teachers', admin)).json.find((t) => t.email === 'teacher@safewatch.local');

check('no token -> 401 (list)', (await req('/api/live/cameras')).s === 401);
check('no token -> 401 (file)', (await req('/api/live/1/index.m3u8')).s === 401);
check('bad file name -> 400', (await req('/api/live/1/.hidden', admin)).s === 400);
check('bad camera id -> 400', (await req('/api/live/abc/index.m3u8', admin)).s === 400);

const aList = await req('/api/live/cameras', admin);
check('admin list -> 200 with configured flag', aList.s === 200 && typeof aList.json?.configured === 'boolean', `configured=${aList.json?.configured} cameras=${aList.json?.cameras?.length}`);

// a camera nobody teaches right now: make one, so the fixture schedules cannot make it the teacher's by the clock
const cam = (await req('/api/cameras', admin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '[FX] Live test cam', location: 'e2e' }) })).json?.id;
let sched = null;
try {
  const tList = await req('/api/live/cameras', teacher);
  check('teacher list does not include a camera with no class of theirs now', tList.s === 200 && !tList.json.cameras.some((c) => c.id === cam), `ids=${tList.json?.cameras?.map((c) => c.id)}`);
  check('teacher file on that camera -> 403', (await req(`/api/live/${cam}/index.m3u8`, teacher)).s === 403);

  // now give the teacher a class on it that covers this moment (Asia/Manila wall clock)
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const nowMin = +p.hour * 60 + +p.minute;
  const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const start = Math.max(0, nowMin - 5), end = Math.min(23 * 60 + 59, nowMin + 30);
  const r = await req('/api/schedules', admin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ teacher_id: me.id, class_name: '[FX] Live class', session_date: `${p.year}-${p.month}-${p.day}`, start_time: hhmm(start), end_time: hhmm(end), camera_ids: [cam] }) });
  sched = r.json?.id;
  check('fixture class on that camera created (now inside it)', r.s === 201, `${r.s} ${hhmm(start)}-${hhmm(end)}`);
  const tList2 = await req('/api/live/cameras', teacher);
  check('teacher list now includes it (when live is configured)', tList2.s === 200 && (!tList2.json.configured || tList2.json.cameras.some((c) => c.id === cam)));
  const tf = await req(`/api/live/${cam}/index.m3u8`, teacher);
  check('teacher file on their class camera -> not 403 (503 unconfigured / 404 not publishing / 200)', [200, 404, 503].includes(tf.s), `${tf.s}`);
} finally {
  if (sched) await req(`/api/schedules/${sched}`, admin, { method: 'DELETE' });
  if (cam) await req(`/api/cameras/${cam}`, admin, { method: 'DELETE' });
}

if (LIVE_CAM) {
  const pl = await req(`/api/live/${LIVE_CAM}/index.m3u8`, admin);
  check(`admin playlist of publishing camera ${LIVE_CAM} -> 200 #EXTM3U`, pl.s === 200 && pl.text.startsWith('#EXTM3U'), `${pl.s} ${pl.text.slice(0, 40).replace(/\n/g, ' ')}`);
  const child = pl.text.split('\n').find((l) => l && !l.startsWith('#'));
  if (child) {
    // keep the query (?session=...): MediaMTX ties child playlists and segments to it, exactly as hls.js sends them
    const ch = await req(`/api/live/${LIVE_CAM}/${child}`, admin);
    const seg = ch.text.split('\n').find((l) => l && !l.startsWith('#'));
    check('media playlist through the proxy -> 200 with segments', ch.s === 200 && Boolean(seg), `${ch.s} ${child} first=${seg}`);
    if (seg) { const sr = await fetch(`${API}/api/live/${LIVE_CAM}/${seg}`, { headers: { Authorization: `Bearer ${admin}` } }); const b = await sr.arrayBuffer(); check('a video segment through the proxy -> 200, bytes (TS or LL-HLS fMP4)', sr.status === 200 && b.byteLength > 1000 && /video\/(mp2t|mp4)/.test(sr.headers.get('content-type') || ''), `${sr.status} ${b.byteLength} B ${sr.headers.get('content-type')}`); }
  }
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
