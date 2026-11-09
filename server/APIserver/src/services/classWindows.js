// Class detection windows (R-9, R-10, R-11; S3.0a). Pure functions: no DB, no clock of their own.
//
// R-10: a class's window opens DETECTION_LEAD_MINUTES (default 30) before its start and closes at its end
//       (e.g. 7:00 → 9:00 for a 7:30–9:00 class). End is exclusive: recording stops AT 9:00.
// R-11: on one camera, a class's lead window is clipped at the previous class's end, so back-to-back
//       classes never overlap and every second belongs to at most one class.
// "Now" comes from ONE configured zone (APP_TZ, default Asia/Manila), never from MySQL CURDATE()/CURTIME()
// (D-2: the DB session zone and the server's zone are not a reliable source).

const APP_TZ = process.env.APP_TZ || 'Asia/Manila';
const leadMinutes = () => {
  const n = Number(process.env.DETECTION_LEAD_MINUTES ?? 30);
  return Number.isFinite(n) && n >= 0 ? n : 30;
};

/** Wall-clock date and second-of-day in APP_TZ. */
function localNow(at = new Date(), tz = APP_TZ) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(at).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, sec: +parts.hour * 3600 + +parts.minute * 60 + +parts.second };
}

/** 'HH:MM[:SS]' → seconds since midnight. */
const toSec = (t) => { const [h, m, s = 0] = String(t).split(':').map(Number); return h * 3600 + m * 60 + s; };

const cameraIdsOf = (s) => {
  const v = typeof s.camera_ids === 'string' ? JSON.parse(s.camera_ids || '[]') : s.camera_ids;
  return Array.isArray(v) ? v.map(Number) : [];
};

/**
 * One day's schedules → one window per (class, camera):
 * { scheduleId, cameraId, from, to } in seconds of the day, from = max(start − lead, previous class end on that camera, 0).
 */
function windowsFor(schedules, lead = leadMinutes()) {
  const out = [];
  const byCamera = new Map();
  for (const s of schedules) for (const cam of cameraIdsOf(s)) {
    if (!byCamera.has(cam)) byCamera.set(cam, []);
    byCamera.get(cam).push({ id: s.id, start: toSec(s.start_time), end: toSec(s.end_time) });
  }
  for (const [cameraId, list] of byCamera) {
    list.sort((a, b) => a.start - b.start);
    for (const c of list) {
      const prevEnd = Math.max(0, ...list.filter((p) => p !== c && p.end <= c.start).map((p) => p.end));
      out.push({ scheduleId: c.id, cameraId, from: Math.max(c.start - lead * 60, prevEnd, 0), to: c.end });
    }
  }
  return out;
}

/** The window (if any) covering second-of-day `sec` on `cameraId`: from ≤ sec < to. */
const windowAt = (windows, cameraId, sec) => windows.find((w) => w.cameraId === cameraId && w.from <= sec && sec < w.to) ?? null;

/** Cameras that should be recording at `sec`. */
const recordingCameras = (windows, sec) => new Set(windows.filter((w) => w.from <= sec && sec < w.to).map((w) => w.cameraId));

module.exports = { APP_TZ, leadMinutes, localNow, toSec, windowsFor, windowAt, recordingCameras };
