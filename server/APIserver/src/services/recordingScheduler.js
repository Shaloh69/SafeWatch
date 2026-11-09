const { query } = require('../db');
const mediamtx = require('./mediamtx');
const { localNow, windowsFor, recordingCameras } = require('./classWindows');

// Schedule-scoped recording (R-6): a camera records only inside a class window, which since S3.0a is
// start − DETECTION_LEAD_MINUTES → end (R-10), clipped at the previous class's end on that camera (R-11),
// with "now" taken from APP_TZ (classWindows.js), not from MySQL's CURDATE()/CURTIME() (D-2).
// Polls every CHECK_INTERVAL_MS and only calls MediaMTX when a camera's state has to change.
const CHECK_INTERVAL_MS = 30_000;

// cameraId -> recording state MediaMTX CONFIRMED. A failed call is not cached, so the next tick retries
// (before S3.0a a failure was cached as success: MediaMTX down at 7:00 = that class never recorded).
const lastRecordingState = new Map();

async function loadDay(date) {
  return query('SELECT id, camera_ids, start_time, end_time FROM schedules WHERE session_date = ?', [date]);
}

/** One pass. `at`, `load` and `apply` are injectable for tests; production uses the real clock/DB/MediaMTX. */
async function tick({ at = new Date(), load = loadDay, apply = mediamtx.setRecording } = {}) {
  try {
    const now = localNow(at);
    const cameras = await query('SELECT id FROM cameras');
    const want = recordingCameras(windowsFor(await load(now.date)), now.sec);
    const changes = [];
    for (const cam of cameras) {
      const shouldRecord = want.has(cam.id);
      if (lastRecordingState.get(cam.id) !== shouldRecord) {
        if (await apply(cam.id, shouldRecord)) {
          lastRecordingState.set(cam.id, shouldRecord);
          changes.push(`camera ${cam.id} record=${shouldRecord}`);
        }
      }
    }
    if (changes.length) console.log(`recordingScheduler ${now.date} ${String(Math.floor(now.sec / 3600)).padStart(2, '0')}:${String(Math.floor(now.sec / 60) % 60).padStart(2, '0')}: ${changes.join(', ')}`);
    return { now, recording: [...want] };
  } catch (e) {
    console.warn(`recordingScheduler.tick failed: ${e.message}`);
    return null;
  }
}

function start() {
  tick(); // apply current state immediately on startup, don't wait a full interval
  return setInterval(tick, CHECK_INTERVAL_MS);
}

/** Test hook: forget confirmed states (a fresh process has none). */
const _reset = () => lastRecordingState.clear();

module.exports = { start, tick, _reset };
