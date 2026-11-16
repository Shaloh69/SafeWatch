// Live view access (owner 2026-11-17, R-14 amended): admin sees every camera; a teacher only their own class's
// cameras inside its window (start - lead .. end, the recorder's rule). No DB, no network: the day is injected.
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.APP_TZ = 'Asia/Manila';
process.env.DETECTION_LEAD_MINUTES = '30';
const live = require('../src/services/live');

const day = [
  { id: 10, teacher_id: 1, camera_ids: '[3]', start_time: '07:30:00', end_time: '09:00:00' },   // teacher 1, camera 3
  { id: 11, teacher_id: 2, camera_ids: '[4]', start_time: '07:30:00', end_time: '09:00:00' },   // teacher 2, camera 4
  { id: 12, teacher_id: 2, camera_ids: '[3]', start_time: '09:00:00', end_time: '10:00:00' },   // teacher 2 next on camera 3
];
const at = (hhmm) => new Date(`2026-11-17T${hhmm}:00+08:00`);
const load = async () => day;
const T1 = { id: 1, role: 'teacher' }; const T2 = { id: 2, role: 'teacher' };

test('admin sees every camera, any time', async () => {
  assert.equal(await live.liveCameraIds({ id: 1, role: 'admin' }, { at: at('03:00'), load }), 'all');
});

test('teacher: own class camera inside its window (lead counts, end exclusive)', async () => {
  assert.deepEqual([...await live.liveCameraIds(T1, { at: at('07:10'), load })], [3]);   // inside the 30-min lead
  assert.deepEqual([...await live.liveCameraIds(T1, { at: at('08:59'), load })], [3]);
  assert.deepEqual([...await live.liveCameraIds(T1, { at: at('06:59'), load })], []);    // before the lead
  assert.deepEqual([...await live.liveCameraIds(T1, { at: at('09:00'), load })], []);    // class over
});

test('teacher never gets another teacher\'s class camera', async () => {
  assert.equal(await live.canLive(T1, 4, { at: at('08:00'), load }), false);            // teacher 2's camera
  assert.equal(await live.canLive(T2, 4, { at: at('08:00'), load }), true);
  assert.equal(await live.canLive(T2, 3, { at: at('08:00'), load }), false);            // camera 3 is teacher 1's now
  assert.equal(await live.canLive(T2, 3, { at: at('09:30'), load }), true);             // and teacher 2's after 9:00
  assert.equal(await live.canLive({ id: 9, role: 'student' }, 3, { at: at('08:00'), load }), false);
});

test('only plain HLS file names pass', () => {
  for (const ok of ['index.m3u8', 'video1_stream.m3u8', '6f3a_seg12.ts', 'init.mp4']) assert.equal(live.fileOk(ok), true, ok);
  for (const bad of ['../x', '..', 'a/b', '.hidden', '', 'x..ts', 'a b.ts', 'a\\b']) assert.equal(live.fileOk(bad), false, bad);
});
