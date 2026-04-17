const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');

// GET /api/teachers
router.get('/', requireAuth(['admin']), async (_req, res) => {
  try {
    const rows = await query('SELECT id, name, email, created_at FROM teachers ORDER BY name');
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/teachers
router.post('/', requireAuth(['admin']), async (req, res) => {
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
    res.status(500).json({ error: e.message });
  }
});

// DELETE /api/teachers/:id
router.delete('/:id', requireAuth(['admin']), async (req, res) => {
  try {
    await query('DELETE FROM teachers WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
