const router = require('express').Router();
const { withCropUrls } = require('../services/media');
const { Parser } = require('json2csv');
const { query } = require('../db');
const realtime = require('../services/realtime');   // S-1 scoped emits
const { body, param, query: queryValidator } = require('express-validator');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { canSchedule } = require('../services/access');   // S-3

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

      const rows = await query(
        `SELECT s.student_number,
              s.name              AS student_name,
              sc.class_name,
              sc.session_date,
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

      const parser = new Parser();
      const csv = parser.parse(rows);
      res.header('Content-Type', 'text/csv');
      res.header('Content-Disposition', `attachment; filename="attendance_schedule_${schedule_id}.csv"`);
      res.send(csv);
    } catch (e) {
      next(e);
    }
  }
);

// GET /api/attendance/summary/:schedule_id — present/absent counts
router.get(
  '/summary/:schedule_id',
  requireAuth(['admin', 'teacher']),
  param('schedule_id').isInt({ min: 1 }).withMessage('schedule_id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      // S-3: a teacher reads only their own classes' roll (names + face crops).
      if (!(await canSchedule(req.user, req.params.schedule_id))) return res.status(403).json({ error: 'Not one of your classes' });
      const rows = await query(
        `SELECT s.id, s.name, s.student_number,
              COUNT(al.id)        AS total_entries,
              MAX(al.ppe_status)  AS last_ppe_status,
              MIN(al.detected_at) AS first_seen,
              -- SAFEWATCH_MODEL_TRAINING.md C1b: "last seen" thumbnail for
              -- the roster view -- a correlated subquery rather than
              -- MAX(face_crop_url), since COUNT/MAX/MIN above are already
              -- aggregating across possibly-multiple rows and there's no
              -- guarantee the alphabetically/numerically "max" URL string
              -- corresponds to the most recent row.
              (SELECT al2.face_crop_url FROM attendance_logs al2
               WHERE al2.student_id = s.id AND al2.schedule_id = ?
               ORDER BY al2.detected_at DESC LIMIT 1) AS last_face_crop_url
       FROM students s
       LEFT JOIN attendance_logs al
         ON al.student_id = s.id AND al.schedule_id = ?
       WHERE s.is_enrolled = 1
       GROUP BY s.id`,
        [req.params.schedule_id, req.params.schedule_id]
      );
      res.json(withCropUrls(rows, ['face_crop_url', 'person_crop_url', 'last_face_crop_url']));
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

      const [student] = await query('SELECT id, name FROM students WHERE id = ? AND is_enrolled = 1', [student_id]);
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
