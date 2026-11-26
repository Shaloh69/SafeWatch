// S-3 / S-4: the one place that answers "may this user act on this row". Server-side only (CLAUDE.md: hiding a button
// is UX, never access control). Admins may act on everything. A teacher may act on:
//   - a schedule they teach;
//   - an Unknown from one of their classes, or with no class yet (same rule as GET /api/unknowns lists);
//   - a student they enrolled, or one the CAMERA saw in one of their classes. A manual mark grants nothing: a teacher
//     could mark any student into their own class and then rename them or add a face (identity poisoning, S-4).
const { query } = require('../db');
const { leadMinutes } = require('./classWindows');

const isAdmin = (user) => user?.role === 'admin';

async function canSchedule(user, scheduleId) {
  if (isAdmin(user)) return true;
  const [row] = await query('SELECT 1 AS ok FROM schedules WHERE id = ? AND teacher_id = ?', [scheduleId, user.id]);
  return !!row;
}

// Owner 2026-11-26: the entrance camera is SHARED, so classes of different teachers can run on it at the same time.
// A walk-by there belongs to one class row, but every teacher whose class was on at that camera at that moment may see
// (and name) the Unknown: "camera `camExpr` at local time `atExpr` was inside one of this teacher's class windows"
// (window = start - lead .. end, the same window the recorder and the worker use). Params: concurrentParams(user).
const concurrentSql = (camExpr, atExpr) => `EXISTS (SELECT 1 FROM schedules ms WHERE ms.teacher_id = ?
    AND ms.session_date = DATE(${atExpr}) AND JSON_CONTAINS(ms.camera_ids, CAST(${camExpr} AS JSON))
    AND TIME(${atExpr}) >= SUBTIME(ms.start_time, SEC_TO_TIME(? * 60)) AND TIME(${atExpr}) < ms.end_time)`;
const concurrentParams = (user) => [user.id, leadMinutes()];

async function sharedSighting(user, cameraId, at) {
  if (cameraId == null || at == null) return false;
  // with '?' for both expressions the placeholders run in text order: teacher, date, camera, time, lead, time
  const [row] = await query(`SELECT ${concurrentSql('?', '?')} AS ok`, [user.id, at, cameraId, at, leadMinutes(), at]);
  return !!row?.ok;
}

// `unknown` is the unknown_detections row (schedule_id; camera_id + detected_at for the shared-entrance rule).
async function canUnknown(user, unknown) {
  if (isAdmin(user)) return true;
  if (unknown.schedule_id == null) return true;
  if (await canSchedule(user, unknown.schedule_id)) return true;
  let { camera_id: cam, detected_at: at } = unknown;
  if ((cam == null || at == null) && unknown.id != null) {
    [{ camera_id: cam, detected_at: at } = {}] = await query('SELECT camera_id, detected_at FROM unknown_detections WHERE id = ?', [unknown.id]);
  }
  return sharedSighting(user, cam, at);
}

// "Student s (alias `s`) is this teacher's": the SQL condition behind canStudent, also used to scope lists (S-12).
// Two `?` placeholders, both the teacher's id: mineParams(user).
const MINE_SQL = `(s.enrolled_by = ? OR EXISTS (
        SELECT 1 FROM attendance_logs al JOIN schedules sc ON sc.id = al.schedule_id
         WHERE al.student_id = s.id AND al.source = 'camera' AND sc.teacher_id = ?))`;
const mineParams = (user) => [user.id, user.id];

async function canStudent(user, studentId) {
  if (isAdmin(user)) return true;
  const [row] = await query(`SELECT 1 AS ok FROM students s WHERE s.id = ? AND ${MINE_SQL}`, [studentId, ...mineParams(user)]);
  return !!row;
}

module.exports = { isAdmin, canSchedule, canUnknown, canStudent, MINE_SQL, mineParams, concurrentSql, concurrentParams, sharedSighting };
