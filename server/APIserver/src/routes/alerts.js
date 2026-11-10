const router = require('express').Router();
const { withCropUrls } = require('../services/media');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');

// GET /api/alerts — HISTORY of the retired unsupervised (outside-class) alerts. R-9 (user, 2026-10-19): detection
// runs only inside class windows, so nothing writes this table any more (worker drops walk-bys outside every window;
// the legacy frame path no longer creates them). Admin only: the rows have no class to scope a teacher by (S-3), and
// no dashboard reads them (the Alerts inbox dropped them).
router.get('/', requireAuth(['admin']), async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT ua.*, c.name AS camera_name, s.name AS student_name
       FROM unsupervised_alerts ua
       JOIN cameras c ON c.id = ua.camera_id
       LEFT JOIN students s ON s.id = ua.student_id
       ORDER BY ua.detected_at DESC`
    );
    res.json(withCropUrls(rows, ['face_crop_url', 'person_crop_url', 'frame_url', 'crop_url']));
  } catch (e) {
    next(e);
  }
});

module.exports = router;
