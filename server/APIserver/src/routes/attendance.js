const router = require('express').Router();
const { Parser } = require('json2csv');
const { query } = require('../db');
const { param, query: queryValidator } = require('express-validator');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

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
             sc.session_date
      FROM attendance_logs al
      JOIN students  s  ON s.id  = al.student_id
      JOIN cameras   c  ON c.id  = al.camera_id
      JOIN schedules sc ON sc.id = al.schedule_id
      WHERE 1=1`;
      const params = [];

      if (schedule_id) { sql += ' AND al.schedule_id = ?'; params.push(schedule_id); }
      if (camera_id)   { sql += ' AND al.camera_id = ?';   params.push(camera_id); }
      if (student_id)  { sql += ' AND al.student_id = ?';  params.push(student_id); }

      sql += ' ORDER BY al.detected_at DESC';

      const rows = await query(sql, params);
      res.json(rows);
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

      const rows = await query(
        `SELECT s.student_number,
              s.name              AS student_name,
              sc.class_name,
              sc.session_date,
              c.name              AS camera,
              al.entry_type,
              al.ppe_status,
              al.violations,
              al.detected_at
       FROM attendance_logs al
       JOIN students  s  ON s.id  = al.student_id
       JOIN cameras   c  ON c.id  = al.camera_id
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
      const rows = await query(
        `SELECT s.id, s.name, s.student_number,
              COUNT(al.id)        AS total_entries,
              MAX(al.ppe_status)  AS last_ppe_status,
              MIN(al.detected_at) AS first_seen
       FROM students s
       LEFT JOIN attendance_logs al
         ON al.student_id = s.id AND al.schedule_id = ?
       WHERE s.is_enrolled = 1
       GROUP BY s.id`,
        [req.params.schedule_id]
      );
      res.json(rows);
    } catch (e) {
      next(e);
    }
  }
);

module.exports = router;
