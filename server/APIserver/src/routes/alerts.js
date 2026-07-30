const router = require('express').Router();
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');

// GET /api/alerts — non-compliant PPE sightings with no active schedule
// covering them (SAFEWATCH_FUNCTIONALITY_REVAMP.md §2.8). Previously these
// were silently dropped; now recorded in unsupervised_alerts and reachable
// here so an admin/teacher can actually see them, not just the DB.
router.get('/', requireAuth(['admin', 'teacher']), async (req, res) => {
  try {
    const rows = await query(
      `SELECT ua.*, c.name AS camera_name, s.name AS student_name
       FROM unsupervised_alerts ua
       JOIN cameras c ON c.id = ua.camera_id
       LEFT JOIN students s ON s.id = ua.student_id
       ORDER BY ua.detected_at DESC`
    );
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
