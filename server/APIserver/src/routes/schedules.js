const router = require('express').Router();
const { body, param } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { isAdmin } = require('../services/access');   // S-3

// GET /api/schedules — admin sees all, teacher sees only their own
router.get('/', requireAuth(['admin', 'teacher']), async (req, res, next) => {
  try {
    let sql = `
      SELECT sc.*, t.name AS teacher_name,
             su.code AS subject_code, su.title AS subject_title, su.edp_code,
             d.id AS department_id, d.name AS department_name
      FROM schedules sc
      JOIN teachers t ON t.id = sc.teacher_id
      LEFT JOIN subjects su   ON su.id = sc.subject_id       -- R-22
      LEFT JOIN departments d ON d.id  = su.department_id
      WHERE 1=1`;
    const params = [];

    if (req.user.role === 'teacher') {
      sql += ' AND sc.teacher_id = ?';
      params.push(req.user.id);
    }
    sql += ' ORDER BY sc.session_date DESC, sc.start_time';

    res.json(await query(sql, params));
  } catch (e) {
    next(e);
  }
});

// GET /api/schedules/:id
router.get(
  '/:id',
  requireAuth(['admin', 'teacher']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const [row] = await query('SELECT * FROM schedules WHERE id = ?', [req.params.id]);
      if (!row) return res.status(404).json({ error: 'Schedule not found' });
      // S-3: a teacher reads only the classes they teach (the list is scoped the same way).
      if (!isAdmin(req.user) && row.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not one of your classes' });
      res.json(row);
    } catch (e) {
      next(e);
    }
  }
);

// POST /api/schedules — admin only
router.post(
  '/',
  requireAuth(['admin']),
  body('teacher_id').isInt({ min: 1 }).withMessage('teacher_id must be a positive integer'),
  body('class_name').trim().notEmpty().withMessage('class_name is required'),
  body('session_date').isISO8601().withMessage('session_date must be a valid date (YYYY-MM-DD)'),
  body('start_time').matches(/^\d{2}:\d{2}(:\d{2})?$/).withMessage('start_time must be HH:MM(:SS)'),
  body('end_time').matches(/^\d{2}:\d{2}(:\d{2})?$/).withMessage('end_time must be HH:MM(:SS)'),
  body('camera_ids').isArray({ min: 1 }).withMessage('camera_ids must be a non-empty array'),
  body('camera_ids.*').isInt({ min: 1 }).withMessage('camera_ids must contain only positive integers'),
  body('subject_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('subject_id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const { teacher_id, class_name, session_date, start_time, end_time, camera_ids } = req.body;
      const subject_id = req.body.subject_id ?? null;
      if (subject_id) {
        const [su] = await query('SELECT id FROM subjects WHERE id = ?', [subject_id]);
        if (!su) return res.status(400).json({ error: 'Unknown subject' });
      }

      // Reject two schedules that share a camera with overlapping time windows —
      // without this, AIserver's get_active_schedule has no reliable way to know
      // which schedule a frame belongs to (SAFEWATCH_FUNCTIONALITY_REVAMP.md §2.4).
      const overlapping = await query(
        `SELECT id, class_name FROM schedules
         WHERE session_date = ?
           AND start_time < ?
           AND end_time   > ?
           AND JSON_OVERLAPS(camera_ids, CAST(? AS JSON))
         LIMIT 1`,
        [session_date, end_time, start_time, JSON.stringify(camera_ids)]
      );
      if (overlapping.length) {
        return res.status(409).json({
          error: `Overlaps with existing schedule "${overlapping[0].class_name}" (id ${overlapping[0].id}) on a shared camera`,
        });
      }

      const result = await query(
        `INSERT INTO schedules (teacher_id, subject_id, class_name, session_date, start_time, end_time, camera_ids, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [teacher_id, subject_id, class_name, session_date, start_time, end_time, JSON.stringify(camera_ids), req.user.id]
      );
      res.status(201).json({ id: result.insertId });
    } catch (e) {
      next(e);
    }
  }
);

// DELETE /api/schedules/:id — admin only
router.delete(
  '/:id',
  requireAuth(['admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      await query('DELETE FROM schedules WHERE id = ?', [req.params.id]);
      res.json({ success: true });
    } catch (e) {
      next(e);
    }
  }
);

module.exports = router;
