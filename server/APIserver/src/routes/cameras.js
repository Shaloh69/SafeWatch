const router = require('express').Router();
const { body, param } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const mediamtx = require('../services/mediamtx');

// S-11: stream_url usually embeds RTSP credentials (rtsp://user:pass@host). Teachers never get it;
// admins get it with the password masked. The full URL stays server-side (relay / MediaMTX config).
function maskUrl(u) {
  if (!u) return null;
  try { const x = new URL(u); if (x.password) x.password = '****'; return x.toString(); } catch { return '(unparseable URL)'; }
}
router.get('/', requireAuth(['admin', 'teacher']), async (req, res, next) => {
  try {
    const rows = await query('SELECT id, name, location, stream_url, status, created_at, updated_at FROM cameras ORDER BY name');
    res.json(rows.map(({ stream_url, ...c }) => (req.user.role === 'admin' ? { ...c, stream_url: maskUrl(stream_url) } : c)));
  } catch (e) {
    next(e);
  }
});

router.post(
  '/',
  requireAuth(['admin']),
  body('name').trim().notEmpty().withMessage('name is required'),
  body('location').trim().notEmpty().withMessage('location is required'),
  // D-26: isURL's default protocols are http/https/ftp, which rejected every rtsp:// camera URL.
  body('stream_url').optional({ values: 'falsy' }).isURL({ protocols: ['rtsp', 'rtsps', 'http', 'https'], require_protocol: true, require_tld: false }).withMessage('stream_url must be an rtsp:// (or http) URL'),
  validate,
  async (req, res, next) => {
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
      next(e);
    }
  }
);

router.put(
  '/:id/status',
  requireAuth(['admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  body('status').isIn(['online', 'offline', 'error']).withMessage('status must be one of online, offline, error'),
  validate,
  async (req, res, next) => {
    try {
      await query('UPDATE cameras SET status = ? WHERE id = ?', [req.body.status, req.params.id]);
      res.json({ success: true });
    } catch (e) {
      next(e);
    }
  }
);

router.delete(
  '/:id',
  requireAuth(['admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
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
      next(e);
    }
  }
);

module.exports = router;
