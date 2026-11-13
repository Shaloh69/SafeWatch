const router = require('express').Router();
const { withCropUrls } = require('../services/media');
const { Parser } = require('json2csv');
const { query } = require('../db');
const realtime = require('../services/realtime');   // S-1 scoped emits
const { body, param, query: queryValidator } = require('express-validator');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { canSchedule } = require('../services/access');   // S-3
const roster = require('../services/roster');              // R-1 / D-6

// GET /api/attendance?schedule_id=&camera_id=&student_id=
router.get(
  '/',
  requireAuth(['admin', 'teacher']),
  queryValidator('schedule_id').optional({ values: 'falsy' }).isInt({ min: 1 }).withMessage('schedule_id must be a positive integer'),
  queryValidator('camera_id').optional({ values: 'falsy' }).isInt({ min: 1 }).withMessage('camera_id must be a positive integer'),
  queryValidator('student_id').optional({ values: 'falsy' }).isInt({ min: 1 }).withMessage('student_id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const { schedule_id, camera_id, student_id } = req.query;

      let sql = `
      SELECT al.*,
             s.name  AS student_name,
             s.student_number,
             c.name  AS camera_name,
             sc.class_name,
             sc.session_date,
             -- S6.3b: replay clip(s) of this walk-by; same class as the row, so S-3 scoping holds
             (SELECT GROUP_CONCAT(e.id ORDER BY e.started_at) FROM events e
               WHERE e.attendance_log_id = al.id AND e.schedule_id = al.schedule_id) AS event_ids
      FROM attendance_logs al
      JOIN students  s  ON s.id  = al.student_id
      -- LEFT, not JOIN: a manual mark (source='manual') has camera_id IS
      -- NULL by design -- an inner join here would silently drop every
      -- manually-marked row from this list entirely.
      LEFT JOIN cameras c  ON c.id  = al.camera_id
      JOIN schedules sc ON sc.id = al.schedule_id
      WHERE 1=1`;
      const params = [];

      // S-3: a teacher only sees detections from their own classes.
      if (req.user.role === 'teacher') { sql += ' AND sc.teacher_id = ?'; params.push(req.user.id); }
      if (schedule_id) { sql += ' AND al.schedule_id = ?'; params.push(schedule_id); }
      if (camera_id)   { sql += ' AND al.camera_id = ?';   params.push(camera_id); }
      if (student_id)  { sql += ' AND al.student_id = ?';  params.push(student_id); }

      sql += ' ORDER BY al.detected_at DESC';

      const rows = await query(sql, params);
      res.json(withCropUrls(rows).map((r) => ({ ...r, event_ids: r.event_ids ? String(r.event_ids).split(',').map(Number) : [] })));
    } catch (e) {
      next(e);
    }
  }
);

// GET /api/attendance/export?schedule_id= — CSV download
router.get(
  '/export',
  requireAuth(['admin', 'teacher']),
  queryValidator('schedule_id').notEmpty().isInt({ min: 1 }).withMessage('schedule_id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const { schedule_id } = req.query;
      // S-3: a teacher may only export their own class.
      if (!(await canSchedule(req.user, schedule_id))) return res.status(403).json({ error: 'That class is not yours' });

      const present = await query(
        `SELECT s.student_number,
              s.name              AS student_name,
              sc.class_name,
              sc.session_date,
              'PRESENT'           AS attendance,
              c.name              AS camera,
              al.source,
              al.entry_type,
              al.ppe_status,
              al.violations,
              al.detected_at
       FROM attendance_logs al
       JOIN students  s  ON s.id  = al.student_id
       LEFT JOIN cameras c  ON c.id  = al.camera_id
       JOIN schedules sc ON sc.id = al.schedule_id
       WHERE al.schedule_id = ?
       ORDER BY al.detected_at`,
        [schedule_id]
      );
      // R-1: the class list's absentees (nobody is absent from a class without a list).
      const absent = await query(
        `SELECT s.student_number, s.name AS student_name, sc.class_name, sc.session_date, 'ABSENT' AS attendance
           FROM schedule_students ss
           JOIN students  s  ON s.id  = ss.student_id
           JOIN schedules sc ON sc.id = ss.schedule_id
          WHERE ss.schedule_id = ?
            AND NOT EXISTS (SELECT 1 FROM attendance_logs al WHERE al.student_id = ss.student_id AND al.schedule_id = ss.schedule_id)
          ORDER BY s.name`,
        [schedule_id]
      );

      const parser = new Parser({ fields: ['student_number', 'student_name', 'class_name', 'session_date', 'attendance', 'camera',
        'source', 'entry_type', 'ppe_status', 'violations', 'detected_at'] });
      const csv = parser.parse([...present, ...absent]);
      res.header('Content-Type', 'text/csv');
      res.header('Content-Disposition', `attachment; filename="attendance_schedule_${schedule_id}.csv"`);
      res.send(csv);
    } catch (e) {
      next(e);
    }
  }
);

// GET /api/attendance/summary/:schedule_id — the roll: present / absent / not on the class list (R-1)
router.get(
  '/summary/:schedule_id',
  requireAuth(['admin', 'teacher']),
  param('schedule_id').isInt({ min: 1 }).withMessage('schedule_id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      // S-3: a teacher reads only their own classes' roll (names + face crops).
      if (!(await canSchedule(req.user, req.params.schedule_id))) return res.status(403).json({ error: 'Not one of your classes' });
      const [sc] = await query('SELECT id FROM schedules WHERE id = ?', [req.params.schedule_id]);
      if (!sc) return res.status(404).json({ error: 'Schedule not found' });
      // R-1 / D-6: against the class list (present / absent / not on the list); no list = nobody absent.
      const roll = await roster.summary(req.params.schedule_id);
      res.json({ ...roll, students: withCropUrls(roll.students, ['last_face_crop_url']) });
    } catch (e) {
      next(e);
    }
  }
);

// POST /api/attendance/manual — SAFEWATCH_MODEL_TRAINING.md C1a: "a quick
// manual 'mark present' option in the Teacher Portal" for a student the
// camera never got a clean frame of all session. No camera_id, no
// ppe_status (nothing was actually observed) -- deliberately NOT routed
// through AIserver, which owns embeddings/thumbnails/gap-dedup for real
// camera sightings, none of which apply here.
router.post(
  '/manual',
  requireAuth(['admin', 'teacher']),
  body('student_id').isInt({ min: 1 }).withMessage('student_id must be a positive integer'),
  body('schedule_id').isInt({ min: 1 }).withMessage('schedule_id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const { student_id, schedule_id } = req.body;

      // Enrolled, or on this class's list (R-1: an admin may list a pre-registered student who has no face yet).
      const [student] = await query(
        `SELECT s.id, s.name FROM students s WHERE s.id = ? AND (s.is_enrolled = 1
            OR EXISTS (SELECT 1 FROM schedule_students ss WHERE ss.student_id = s.id AND ss.schedule_id = ?))`,
        [student_id, schedule_id]);
      if (!student) return res.status(404).json({ error: 'Student not found or not enrolled' });

      const [schedule] = await query('SELECT id, teacher_id FROM schedules WHERE id = ?', [schedule_id]);
      if (!schedule) return res.status(404).json({ error: 'Schedule not found' });
      // S-3: a teacher may only mark attendance in their own class.
      if (!(await canSchedule(req.user, schedule_id))) return res.status(403).json({ error: 'That class is not yours' });

      // The manual path exists specifically for a student with NO clean
      // frame at all this session -- if any row already exists for this
      // student+schedule (camera-detected or an earlier manual mark),
      // they're not that case, and a second row would just be a duplicate.
      const [existing] = await query(
        'SELECT id FROM attendance_logs WHERE student_id = ? AND schedule_id = ? LIMIT 1',
        [student_id, schedule_id]
      );
      if (existing) {
        return res.status(409).json({ error: 'This student already has an attendance record for this schedule' });
      }

      const result = await query(
        `INSERT INTO attendance_logs (student_id, schedule_id, camera_id, source, marked_by, entry_type, ppe_status)
         VALUES (?, ?, NULL, 'manual', ?, 'entry', 'UNKNOWN')`,
        [student_id, schedule_id, req.user.id]
      );

      const payload = {
        attendance_log_id: result.insertId,
        student_id,
        student_name: student.name,
        schedule_id,
        source: 'manual',
        ppe_status: 'UNKNOWN',
        violations: [],
      };
      realtime.emit('attendance:marked', payload, { scheduleId: schedule_id });

      res.status(201).json({ success: true, ...payload });
    } catch (e) {
      next(e);
    }
  }
);

// DELETE /api/attendance/:id — ADMIN only (R-20: a teacher files POST /api/requests
// {type:'delete_attendance'}). Figma: Database detail "Delete".
router.delete(
  '/:id',
  requireAuth(['admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const r = await query('DELETE FROM attendance_logs WHERE id = ?', [req.params.id]);
      if (!r.affectedRows) return res.status(404).json({ error: 'Detection not found' });
      res.json({ success: true });
    } catch (e) {
      next(e);
    }
  }
);

module.exports = router;
