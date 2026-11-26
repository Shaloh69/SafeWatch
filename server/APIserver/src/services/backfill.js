// R-12 (S3.8, ruled 2026-11-09): naming an Unknown turns its in-class walk-bys into attendance for that student.
// Same rules as the offline worker (server/AIserver/app/worker/store.py), applied after the fact:
//  - each walk-by event of the Unknown that has a class becomes a sighting at the event's own time (offline time,
//    never NOW()); an Unknown with no events (legacy frame path) contributes its own sighting
//  - a sighting within RE_ENTRY_GAP_SECONDS of the student's existing row in that class is the SAME sighting: the
//    event links that row, nothing new is logged. Backfill runs out of time order, so "within" means either side
//  - otherwise a new 'camera' row with the walk-by's PPE verdict + crops; 're-entry' if an earlier row exists
//  - no class (R-9: outside every window) -> nothing
// One transaction; re-running it adds nothing (every sighting then finds its own row).
const { getPool } = require('../db');
const { leadMinutes } = require('./classWindows');

const RE_ENTRY_GAP_SECONDS = 300;   // = store.py / app/main.py (TRACK-RULES §1: ruled, not a calibration knob)

// teacherId (owner 2026-11-26, shared entrance): when a TEACHER names the Unknown, a walk-by seen on a camera while one
// of their own classes was on there counts for THAT class (several classes can share the entrance at once), and the
// walk-by moves to it, so it replays under their class. An admin naming it keeps each walk-by's own class.
async function backfillAttendance(unknownId, studentId, teacherId = null) {
  const conn = await getPool().getConnection();
  const created = [];
  try {
    await conn.beginTransaction();
    const [[ud]] = await conn.execute(
      'SELECT id, camera_id, schedule_id, detected_at, face_crop_url, person_crop_url FROM unknown_detections WHERE id = ?',
      [unknownId]);
    if (!ud) { await conn.rollback(); return { created: 0, linked: 0, rows: [] }; }
    const [events] = await conn.execute(
      `SELECT id, camera_id, schedule_id, started_at AS at, ppe_status, violations, face_crop_url, person_crop_url
         FROM events WHERE unknown_detection_id = ? AND schedule_id IS NOT NULL ORDER BY started_at, id`, [unknownId]);
    const sightings = events.length ? events
      : ud.schedule_id ? [{ id: null, camera_id: ud.camera_id, schedule_id: ud.schedule_id, at: ud.detected_at,
          ppe_status: 'UNKNOWN', violations: null, face_crop_url: ud.face_crop_url, person_crop_url: ud.person_crop_url }]
      : [];
    let linked = 0;
    for (const s of sightings) {
      if (teacherId) {
        const [[mine]] = await conn.execute(
          `SELECT id FROM schedules WHERE teacher_id = ? AND session_date = DATE(?) AND JSON_CONTAINS(camera_ids, CAST(? AS JSON))
              AND TIME(?) >= SUBTIME(start_time, SEC_TO_TIME(? * 60)) AND TIME(?) < end_time
            ORDER BY start_time DESC LIMIT 1`, [teacherId, s.at, String(s.camera_id), s.at, leadMinutes(), s.at]);
        if (mine && mine.id !== s.schedule_id) {
          s.schedule_id = mine.id;
          if (s.id) await conn.execute('UPDATE events SET schedule_id = ? WHERE id = ?', [mine.id, s.id]);
        }
      }
      const [[same]] = await conn.execute(
        `SELECT id FROM attendance_logs WHERE student_id = ? AND schedule_id = ?
            AND ABS(TIMESTAMPDIFF(SECOND, detected_at, ?)) < ?
          ORDER BY ABS(TIMESTAMPDIFF(SECOND, detected_at, ?)) LIMIT 1 FOR UPDATE`,
        [studentId, s.schedule_id, s.at, RE_ENTRY_GAP_SECONDS, s.at]);
      let rowId;
      if (same) {
        rowId = same.id; linked += 1;
      } else {
        const [[earlier]] = await conn.execute(
          'SELECT 1 AS x FROM attendance_logs WHERE student_id = ? AND schedule_id = ? AND detected_at < ? LIMIT 1',
          [studentId, s.schedule_id, s.at]);
        const violations = s.violations == null ? null : (typeof s.violations === 'string' ? s.violations : JSON.stringify(s.violations));
        const [r] = await conn.execute(
          `INSERT INTO attendance_logs (student_id, schedule_id, camera_id, source, entry_type, ppe_status, violations,
             thumbnail_url, face_crop_url, person_crop_url, detected_at)
           VALUES (?, ?, ?, 'camera', ?, ?, ?, ?, ?, ?, ?)`,
          [studentId, s.schedule_id, s.camera_id, earlier ? 're-entry' : 'entry', s.ppe_status, violations,
            s.face_crop_url, s.face_crop_url, s.person_crop_url, s.at]);
        rowId = r.insertId;
        created.push({ id: rowId, schedule_id: s.schedule_id, camera_id: s.camera_id, ppe_status: s.ppe_status });
      }
      if (s.id) await conn.execute('UPDATE events SET student_id = ?, attendance_log_id = ? WHERE id = ?', [studentId, rowId, s.id]);
    }
    await conn.commit();
    return { created: created.length, linked, rows: created };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

module.exports = { backfillAttendance, RE_ENTRY_GAP_SECONDS };
