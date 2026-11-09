// S3.0a / S3.8 D-22: class windows (R-10 lead, R-11 back-to-back). Run: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const { windowsFor, windowAt, recordingCameras, localNow, toSec } = require('../src/services/classWindows');

const at = (hm) => toSec(hm);
const day = [
  { id: 1, camera_ids: '[1]', start_time: '07:30:00', end_time: '09:00:00' },       // the CLAUDE.md example
  { id: 2, camera_ids: [1], start_time: '09:10:00', end_time: '10:30:00' },          // back-to-back, 10 min gap
  { id: 3, camera_ids: '[1, 2]', start_time: '13:00:00', end_time: '14:00:00' },     // two cameras
];
const w = windowsFor(day, 30);

test('R-10: 7:30–9:00 class → window 7:00 → 9:00 (end exclusive)', () => {
  const one = windowsFor([day[0]], 30);   // alone on the camera (with class 2 after it, 9:00 belongs to class 2)
  assert.equal(windowAt(one, 1, at('06:59:59')), null);
  assert.equal(windowAt(one, 1, at('07:00:00')).scheduleId, 1);
  assert.equal(windowAt(one, 1, at('08:59:59')).scheduleId, 1);
  assert.equal(windowAt(one, 1, at('09:00:00')), null);
  assert.equal(windowAt(one, 1, at('09:01:00')), null);
});

test('R-11: the next class\'s lead is clipped at the previous end (9:00, not 8:40)', () => {
  const c2 = w.find((x) => x.scheduleId === 2);
  assert.equal(c2.from, at('09:00:00'));
  assert.equal(windowAt(w, 1, at('08:45:00')).scheduleId, 1, '8:45 still belongs to class 1');
  assert.equal(windowAt(w, 1, at('09:00:00')).scheduleId, 2, 'from 9:00 the second class owns the camera');
});

test('a class on two cameras opens a window on each; other cameras stay off', () => {
  assert.deepEqual([...recordingCameras(w, at('12:45:00'))].sort(), [1, 2]);
  assert.deepEqual([...recordingCameras(w, at('12:29:00'))], []);
});

test('lead never wraps before midnight', () => {
  const early = windowsFor([{ id: 9, camera_ids: [3], start_time: '00:10:00', end_time: '01:00:00' }], 30);
  assert.equal(early[0].from, 0);
});

test('localNow uses APP_TZ (Asia/Manila = UTC+8), not the host zone', () => {
  const n = localNow(new Date('2026-11-09T23:15:30Z'), 'Asia/Manila');
  assert.deepEqual(n, { date: '2026-11-10', sec: 7 * 3600 + 15 * 60 + 30 });
});

// S3.0b: the SAME cases the Python worker's port is tested on (server/shared/class-window-cases.json),
// so the recorder and the processor agree on which class owns each second.
test('shared cases (also run by AIserver tests/test_windows.py)', () => {
  const cases = require('../../shared/class-window-cases.json');
  for (const c of cases.windowAt) {
    const got = windowAt(windowsFor(cases.days[c.day], cases.lead), c.camera, toSec(c.at));
    assert.equal(got ? got.scheduleId : null, c.expect, c.why);
  }
  for (const c of cases.windowFrom) {
    const one = windowsFor(cases.days[c.day], cases.lead).find((x) => x.scheduleId === c.schedule && x.cameraId === c.camera);
    assert.equal(one.from, toSec(c.from), c.why);
  }
  for (const c of cases.recording) {
    assert.deepEqual([...recordingCameras(windowsFor(cases.days[c.day], cases.lead), toSec(c.at))].sort(), c.expect);
  }
  for (const c of cases.localNow) {
    assert.deepEqual(localNow(new Date(c.utc), c.tz), { date: c.date, sec: toSec(c.time) }, c.why);
  }
});

test('scheduler: a failed MediaMTX call is retried on the next tick, not cached as done', async () => {
  const db = require('../src/db');
  const realQuery = db.query;
  db.query = async () => [{ id: 1 }];   // cameras table: one camera (no DB in a unit test)
  delete require.cache[require.resolve('../src/services/recordingScheduler')];
  const sched = require('../src/services/recordingScheduler');
  try {
    const load = async () => [{ id: 1, camera_ids: [1], start_time: '07:30:00', end_time: '09:00:00' }];
    const at = (hms) => new Date(`2026-11-10T${hms}+08:00`);
    const sent = []; let down = true;
    const apply = async (cam, on) => { sent.push(`${cam}:${on}:${down ? 'fail' : 'ok'}`); return !down; };
    sched._reset();
    await sched.tick({ at: at('07:00:00'), load, apply });            // MediaMTX down
    down = false;
    await sched.tick({ at: at('07:00:30'), load, apply });            // must try again
    await sched.tick({ at: at('07:01:00'), load, apply });            // now confirmed: no call
    assert.deepEqual(sent, ['1:true:fail', '1:true:ok']);
  } finally { db.query = realQuery; }
});
