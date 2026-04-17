const router = require('express').Router();
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');

router.get('/', requireAuth(['admin', 'teacher']), async (_req, res) => {
  try {
    res.json(await query('SELECT * FROM cameras ORDER BY name'));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/', requireAuth(['admin']), async (req, res) => {
  try {
    const { name, location, stream_url } = req.body;
    const result = await query(
      'INSERT INTO cameras (name, location, stream_url) VALUES (?, ?, ?)',
      [name, location, stream_url || null]
    );
    res.status(201).json({ id: result.insertId });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.put('/:id/status', requireAuth(['admin']), async (req, res) => {
  try {
    await query('UPDATE cameras SET status = ? WHERE id = ?', [req.body.status, req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.delete('/:id', requireAuth(['admin']), async (req, res) => {
  try {
    await query('DELETE FROM cameras WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
