// R-1 / D-6: the class roster (`schedule_students`), a per-SESSION snapshot (schedules are one-off rows; R-2 recurrence
// was never built). "The same class" = same teacher + class name + subject. Only named students go on a list.
// Every query here compares sessions in SQL (no JS dates: the pool runs in UTC and DATE columns would shift).
const { query, getPool } = require('../db');

// Sessions of the same class that come AFTER schedule `id` (date, then start time).
async function laterSessions(id) {
  return (await query(
    `SELECT l.id FROM schedules l JOIN schedules t ON t.id = ?
      WHERE l.id <> t.id AND l.teacher_id = t.teacher_id AND l.class_name = t.class_name AND l.subject_id <=> t.subject_id
        AND (l.session_date > t.session_date OR (l.session_date = t.session_date AND l.start_time > t.start_time))
      ORDER BY l.session_date, l.start_time`, [id])).map((r) => r.id);
}

// Ids in `ids` that are not a named student (missing, or an 'Unknown' placeholder).
async function notRosterable(ids) {
  if (!ids.length) return [];
  const ok = new Set((await query(
    `SELECT id FROM students WHERE id IN (${ids.map(() => '?').join(',')}) AND name <> 'Unknown'`, ids)).map((r) => r.id));
  return ids.filter((id) => !ok.has(id));
}

// Replace the list of every session in `scheduleIds` with `ids`, in one transaction.
async function replace(scheduleIds, ids, adminId) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    for (const sid of scheduleIds) {
      await conn.execute('DELETE FROM schedule_students WHERE schedule_id = ?', [sid]);
      if (ids.length) {
        await conn.query('INSERT INTO schedule_students (schedule_id, student_id, added_by) VALUES ?', [ids.map((st) => [sid, st, adminId])]);
      }
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally {
    conn.release();
  }
}

// A new session copies the list of the latest EARLIER session of the same class that has one. Returns that id or null.
async function copyFromEarlier(newId) {
  const [src] = await query(
    `SELECT e.id FROM schedules e JOIN schedules n ON n.id = ?
      WHERE e.id <> n.id AND e.teacher_id = n.teacher_id AND e.class_name = n.class_name AND e.subject_id <=> n.subject_id
        AND (e.session_date < n.session_date OR (e.session_date = n.session_date AND e.start_time < n.start_time))
        AND EXISTS (SELECT 1 FROM schedule_students ss WHERE ss.schedule_id = e.id)
      ORDER BY e.session_date DESC, e.start_time DESC LIMIT 1`, [newId]);
  if (!src) return null;
  await query(
    `INSERT IGNORE INTO schedule_students (schedule_id, student_id, added_by)
     SELECT ?, student_id, NULL FROM schedule_students WHERE schedule_id = ?`, [newId, src.id]);
  return src.id;
}

async function list(scheduleId) {
  return query(
    `SELECT s.id, s.name, s.student_number, s.is_enrolled
       FROM schedule_students ss JOIN students s ON s.id = ss.student_id
      WHERE ss.schedule_id = ? ORDER BY s.name`, [scheduleId]);
}

// The roll of one session. With a list: present / absent / not_on_roster (seen or marked but not on it). Without one:
// only who was seen or marked (present); nobody is "absent" (D-6: never the whole school).
async function summary(scheduleId) {
  const [{ n }] = await query('SELECT COUNT(*) AS n FROM schedule_students WHERE schedule_id = ?', [scheduleId]);
  const hasRoster = n > 0;
  const rows = await query(
    `SELECT s.id, s.name, s.student_number,
            (ss.student_id IS NOT NULL) AS on_roster,
            COUNT(al.id)        AS total_entries,
            MAX(al.ppe_status)  AS last_ppe_status,
            MIN(al.detected_at) AS first_seen,
            MAX(al.source = 'camera') AS seen_by_camera,
            -- "last seen" crop: a correlated subquery, since MAX(url) need not be the latest row
            (SELECT al2.face_crop_url FROM attendance_logs al2
              WHERE al2.student_id = s.id AND al2.schedule_id = ?
              ORDER BY al2.detected_at DESC LIMIT 1) AS last_face_crop_url
       FROM students s
       LEFT JOIN schedule_students ss ON ss.student_id = s.id AND ss.schedule_id = ?
       LEFT JOIN attendance_logs  al ON al.student_id = s.id AND al.schedule_id = ?
      WHERE ss.student_id IS NOT NULL OR al.id IS NOT NULL
      GROUP BY s.id, ss.student_id
      ORDER BY s.name`, [scheduleId, scheduleId, scheduleId]);
  const students = rows.map((r) => {
    const present = r.total_entries > 0;
    const status = present ? (hasRoster && !r.on_roster ? 'not_on_roster' : 'present') : 'absent';
    return { ...r, on_roster: !!r.on_roster, seen_by_camera: !!r.seen_by_camera, status };
  });
  const count = (st) => students.filter((r) => r.status === st).length;
  return {
    schedule_id: Number(scheduleId),
    has_roster: hasRoster,
    counts: { roster: n, present: count('present'), absent: count('absent'), not_on_roster: count('not_on_roster') },
    students,
  };
}

module.exports = { laterSessions, notRosterable, replace, copyFromEarlier, list, summary };
