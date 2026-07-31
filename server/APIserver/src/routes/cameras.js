const router = require('express').Router();
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const mediamtx = require('../services/mediamtx');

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
    // Registers this camera as a MediaMTX path (SAFEWATCH_CAMERA_AGENT.md §6)
    // so its live-view relay has somewhere to push to as soon as the Pi is
    // set up -- never blocks camera creation if MediaMTX is unreachable.
    await mediamtx.addPath(result.insertId);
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
    await mediamtx.removePath(req.params.id);
    res.json({ success: true });
  } catch (e) {
    // attendance_logs/unknown_detections now RESTRICT deleting a camera with
    // history (it's the compliance audit trail) — surface that plainly
    // instead of a raw FK constraint message.
    if (e.code === 'ER_ROW_IS_REFERENCED_2' || e.code === 'ER_ROW_IS_REFERENCED') {
      return res.status(409).json({
        error: 'Cannot delete a camera with existing attendance/detection history. '
             + 'Disable it instead via PUT /api/cameras/:id/status.',
      });
    }
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
