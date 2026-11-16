// Live view (R-14 amended by the owner, 2026-11-17): plain video, no detection. Who may watch which camera NOW.
//   admin   -> every camera
//   teacher -> only the cameras of their OWN class whose window (start - lead .. end, R-10/R-11, the recorder's own
//              rule) covers this moment. Outside it they see nothing, exactly as the recorder records nothing.
// Pure decisions + one DB read per call; no clock of its own (localNow from classWindows).
const { query } = require('../db');
const { localNow, windowsFor } = require('./classWindows');

/** HLS file names MediaMTX serves: index.m3u8, <x>_stream.m3u8, <hash>_seg12.ts, init.mp4, ... (no paths). */
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
const fileOk = (name) => typeof name === 'string' && FILE_RE.test(name) && !name.includes('..');

async function loadDay(date) {
  return query('SELECT id, teacher_id, camera_ids, start_time, end_time FROM schedules WHERE session_date = ?', [date]);
}

/**
 * Camera ids `user` may watch live at `at` (a Set), or 'all' for an admin.
 * `load` is injectable for tests.
 */
async function liveCameraIds(user, { at = new Date(), load = loadDay } = {}) {
  if (user?.role === 'admin') return 'all';
  if (user?.role !== 'teacher') return new Set();
  const now = localNow(at);
  const day = await load(now.date);
  const mine = new Set(day.filter((s) => Number(s.teacher_id) === Number(user.id)).map((s) => s.id));
  return new Set(windowsFor(day)
    .filter((w) => mine.has(w.scheduleId) && w.from <= now.sec && now.sec < w.to)
    .map((w) => w.cameraId));
}

async function canLive(user, cameraId, opts) {
  const ids = await liveCameraIds(user, opts);
  return ids === 'all' || ids.has(Number(cameraId));
}

module.exports = { fileOk, liveCameraIds, canLive };
