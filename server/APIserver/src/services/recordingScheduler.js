const { query } = require('../db');
const mediamtx = require('./mediamtx');

// Schedule-scoped recording (confirmed with the user over continuous 24/7
// recording, SAFEWATCH_CAMERA_AGENT.md §6.2): a camera records only while a
// schedule is actively covering it, matching the rest of the system's
// session-based design. Polls every CHECK_INTERVAL_MS and only calls
// MediaMTX's API when a camera's recording state actually needs to change,
// not on every tick.
const CHECK_INTERVAL_MS = 30_000;

// cameraId -> last-applied recording state, so a steady state doesn't spam
// MediaMTX's API every tick.
const lastRecordingState = new Map();

async function tick() {
  try {
    const cameras = await query('SELECT id FROM cameras');
    const activeRows = await query(
      `SELECT DISTINCT c.id
       FROM cameras c
       JOIN schedules sc ON JSON_CONTAINS(sc.camera_ids, CAST(c.id AS JSON))
       WHERE sc.session_date = CURDATE()
         AND sc.start_time <= CURTIME()
         AND sc.end_time   >= CURTIME()`
    );
    const activeCameraIds = new Set(activeRows.map(r => r.id));

    for (const cam of cameras) {
      const shouldRecord = activeCameraIds.has(cam.id);
      if (lastRecordingState.get(cam.id) !== shouldRecord) {
        await mediamtx.setRecording(cam.id, shouldRecord);
        lastRecordingState.set(cam.id, shouldRecord);
      }
    }
  } catch (e) {
    console.warn(`recordingScheduler.tick failed: ${e.message}`);
  }
}

function start() {
  tick(); // apply current state immediately on startup, don't wait a full interval
  return setInterval(tick, CHECK_INTERVAL_MS);
}

module.exports = { start, tick };
