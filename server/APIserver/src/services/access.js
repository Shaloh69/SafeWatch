// S-3 / S-4: the one place that answers "may this user act on this row". Server-side only (CLAUDE.md: hiding a button
// is UX, never access control). Admins may act on everything. A teacher may act on:
//   - a schedule they teach;
//   - an Unknown from one of their classes, or with no class yet (same rule as GET /api/unknowns lists);
//   - a student they enrolled, or one the CAMERA saw in one of their classes. A manual mark grants nothing: a teacher
//     could mark any student into their own class and then rename them or add a face (identity poisoning, S-4).
const { query } = require('../db');

const isAdmin = (user) => user?.role === 'admin';

async function canSchedule(user, scheduleId) {
  if (isAdmin(user)) return true;
  const [row] = await query('SELECT 1 AS ok FROM schedules WHERE id = ? AND teacher_id = ?', [scheduleId, user.id]);
  return !!row;
}

// `unknown` is the unknown_detections row (needs schedule_id).
async function canUnknown(user, unknown) {
  if (isAdmin(user)) return true;
  if (unknown.schedule_id == null) return true;
  return canSchedule(user, unknown.schedule_id);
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

module.exports = { isAdmin, canSchedule, canUnknown, canStudent, MINE_SQL, mineParams };
