// R-22 (2026-11-09): departments and subjects with EDP codes (Figma Schedules / Settings).
// Teachers propose subjects through admin requests (R-20); only admins create them directly.
const router = require('express').Router();
const { body } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

// GET /api/subjects/departments
router.get('/departments', requireAuth(['admin', 'teacher']), async (_req, res, next) => {
  try {
    res.json(await query('SELECT id, name FROM departments ORDER BY name'));
  } catch (e) { next(e); }
});

// GET /api/subjects
router.get('/', requireAuth(['admin', 'teacher']), async (_req, res, next) => {
  try {
    res.json(await query(
      `SELECT su.id, su.code, su.title, su.edp_code, su.department_id, d.name AS department_name
       FROM subjects su JOIN departments d ON d.id = su.department_id
       ORDER BY d.name, su.code, su.edp_code`
    ));
  } catch (e) { next(e); }
});

// POST /api/subjects — admin only
router.post(
  '/',
  requireAuth(['admin']),
  body('department_id').isInt({ min: 1 }).withMessage('department_id must be a positive integer'),
  body('code').trim().notEmpty().isLength({ max: 30 }).withMessage('code is required (max 30)'),
  body('title').trim().notEmpty().isLength({ max: 150 }).withMessage('title is required (max 150)'),
  body('edp_code').trim().matches(/^[0-9A-Za-z-]{1,20}$/).withMessage('edp_code must be 1-20 letters/digits'),
  validate,
  async (req, res, next) => {
    try {
      const { department_id, code, title, edp_code } = req.body;
      const [dept] = await query('SELECT id FROM departments WHERE id = ?', [department_id]);
      if (!dept) return res.status(400).json({ error: 'Unknown department' });
      const [dup] = await query('SELECT id FROM subjects WHERE edp_code = ?', [edp_code]);
      if (dup) return res.status(409).json({ error: `EDP code ${edp_code} is already used` });
      const r = await query(
        'INSERT INTO subjects (department_id, code, title, edp_code) VALUES (?, ?, ?, ?)',
        [department_id, code.toUpperCase(), title, edp_code]
      );
      res.status(201).json({ id: r.insertId });
    } catch (e) { next(e); }
  }
);

module.exports = router;
