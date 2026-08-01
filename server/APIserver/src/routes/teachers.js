const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { param } = require('express-validator');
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
router.post('/', requireAuth(['admin']), async (req, res, next) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password)
      return res.status(400).json({ error: 'name, email and password are required' });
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
      await query('DELETE FROM teachers WHERE id = ?', [req.params.id]);
      res.json({ success: true });
    } catch (e) {
      next(e);
    }
  }
);

module.exports = router;
