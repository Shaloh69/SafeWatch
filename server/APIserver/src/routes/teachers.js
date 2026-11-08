const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { body, param } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

// GET /api/teachers
router.get('/', requireAuth(['admin']), async (_req, res, next) => {
  try {
    const rows = await query('SELECT id, name, email, created_at FROM teachers ORDER BY name');
    res.json(rows);
  } catch (e) {
    next(e);
  }
});

// POST /api/teachers
router.post('/', requireAuth(['admin']),
  body('name').trim().notEmpty().isLength({ max: 150 }).withMessage('name is required'),
  body('email').trim().isEmail().withMessage('email must be a valid address').normalizeEmail({ gmail_remove_dots: false }),
  body('password').isString().isLength({ min: 8, max: 128 }).withMessage('password must be at least 8 characters'),
  validate,
  async (req, res, next) => {
  try {
    const { name, email, password } = req.body;
    const hash = await bcrypt.hash(password, 10);
    const result = await query(
      'INSERT INTO teachers (name, email, password_hash) VALUES (?, ?, ?)',
      [name, email, hash]
    );
    res.status(201).json({ id: result.insertId, name, email });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ error: 'Email already exists' });
    next(e);
  }
});

// DELETE /api/teachers/:id
router.delete(
  '/:id',
  requireAuth(['admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      // D-25: schedules cascade on delete, and attendance cascades from schedules, so deleting an
      // instructor used to erase every attendance record of their classes. Refuse while they have classes.
      const [{ n }] = await query('SELECT COUNT(*) AS n FROM schedules WHERE teacher_id = ?', [req.params.id]);
      if (n > 0) {
        const [{ a }] = await query(
          'SELECT COUNT(*) AS a FROM attendance_logs al JOIN schedules sc ON sc.id = al.schedule_id WHERE sc.teacher_id = ?', [req.params.id]);
        return res.status(409).json({
          error: `This instructor still has ${n} class${n > 1 ? 'es' : ''} with ${a} attendance record${a === 1 ? '' : 's'}. Reassign or delete those classes first.`,
          schedules: n, attendance: a,
        });
      }
      const r = await query('DELETE FROM teachers WHERE id = ?', [req.params.id]);
      if (!r.affectedRows) return res.status(404).json({ error: 'Instructor not found' });
      res.json({ success: true });
    } catch (e) {
      next(e);
    }
  }
);

module.exports = router;
