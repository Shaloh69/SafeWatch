// 2026-11-12 (S3 session 10): the DEV API on the server PC drove the PRODUCTION MediaMTX (same host, the old
// `http://localhost:9997` default copied into the dev .env): its recording scheduler switched camera_1/camera_2
// record on and off from fixture schedules. services/mediamtx.js now drives a recorder only when it is this
// environment's: MEDIAMTX_RECORD_ROOT must contain the recorder's pathDefaults.recordPath, a dev DB must declare it,
// and an unset URL means no recorder at all. No network: axios is stubbed.
const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');

const PROD_RECORD_PATH = 'D:/SafeWatchData/media/recordings/%path/%Y-%m-%d_%H-%M-%S-%f';

function load(env, recordPath = PROD_RECORD_PATH) {
  const calls = [];
  const saved = { get: axios.get, post: axios.post, patch: axios.patch, delete: axios.delete };
  axios.get = async (url) => {
    calls.push(['GET', url]);
    if (url.endsWith('/v3/config/pathdefaults/get')) return { data: { recordPath, recordDeleteAfter: '7d' } };
    return { data: { ready: false, segments: [] } };
  };
  for (const m of ['post', 'patch', 'delete']) axios[m] = async (url) => { calls.push([m.toUpperCase(), url]); return { data: {} }; };
  const keys = ['MEDIAMTX_API_URL', 'MEDIAMTX_RECORD_ROOT', 'DB_NAME'];
  const old = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  delete require.cache[require.resolve('../src/services/mediamtx')];
  const m = require('../src/services/mediamtx');
  for (const k of keys) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; }
  const restore = () => Object.assign(axios, saved);
  const writes = () => calls.filter(([verb]) => verb !== 'GET');
  return { m, calls, writes, restore };
}

const quiet = async (fn) => { const e = console.error; const w = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; } };

test('the incident: a dev API whose root is the dev folder refuses the production recorder (no write, no state read)', async () => {
  const t = load({ MEDIAMTX_API_URL: 'http://localhost:9997', MEDIAMTX_RECORD_ROOT: 'D:\\SafeWatchData\\media\\dev\\recordings', DB_NAME: 'safewatch_dev' });
  try {
    assert.equal(await quiet(() => t.m.setRecording(1, true)), false);
    await quiet(() => t.m.addPath(2)); await quiet(() => t.m.removePath(2));
    assert.deepEqual(t.writes(), []);
    assert.equal((await t.m.pathHealth(1)).reachable, false);
    assert.equal((await t.m.recordingRetention()).reachable, false);
  } finally { t.restore(); }
});

test('a dev database without MEDIAMTX_RECORD_ROOT drives no recorder at all', async () => {
  const t = load({ MEDIAMTX_API_URL: 'http://localhost:9997', DB_NAME: 'safewatch_dev' });
  try {
    assert.equal(await quiet(() => t.m.setRecording(1, true)), false);
    assert.deepEqual(t.calls, []);
  } finally { t.restore(); }
});

test('no MEDIAMTX_API_URL = no recorder (the localhost:9997 default is gone)', async () => {
  const t = load({ DB_NAME: 'safewatch' });
  try {
    assert.equal(await quiet(() => t.m.setRecording(1, true)), false);
    assert.equal((await t.m.pathHealth(1)).reachable, false);
    assert.deepEqual(t.calls, []);
  } finally { t.restore(); }
});

test('the right recorder: root contains the recordPath (any slash style/case) -> it drives it', async () => {
  const t = load({ MEDIAMTX_API_URL: 'http://127.0.0.1:9997/', MEDIAMTX_RECORD_ROOT: 'd:\\safewatchdata\\media\\recordings\\', DB_NAME: 'safewatch' });
  try {
    assert.equal(await t.m.setRecording(1, true), true);
    assert.deepEqual(t.writes(), [['PATCH', 'http://127.0.0.1:9997/v3/config/paths/patch/camera_1']]);
  } finally { t.restore(); }
});

test('a sibling folder is not "under" the root (recordings-old vs recordings)', async () => {
  const t = load({ MEDIAMTX_API_URL: 'http://127.0.0.1:9997', MEDIAMTX_RECORD_ROOT: 'D:/SafeWatchData/media/recordings', DB_NAME: 'safewatch' },
    'D:/SafeWatchData/media/recordings-old/%path/%Y');
  try {
    assert.equal(await quiet(() => t.m.setRecording(1, true)), false);
    assert.deepEqual(t.writes(), []);
  } finally { t.restore(); }
});

test('production as configured today (URL set, no root, DB safewatch) keeps working unchanged', async () => {
  const t = load({ MEDIAMTX_API_URL: 'http://127.0.0.1:9997', DB_NAME: 'safewatch' });
  try {
    assert.equal(await t.m.setRecording(3, false), true);
    assert.deepEqual(t.writes(), [['PATCH', 'http://127.0.0.1:9997/v3/config/paths/patch/camera_3']]);
  } finally { t.restore(); }
});
