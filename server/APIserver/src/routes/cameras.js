const router = require('express').Router();
const { body, param } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const mediamtx = require('../services/mediamtx');

router.get('/', requireAuth(['admin', 'teacher']), async (_req, res, next) => {
  try {
    res.json(await query('SELECT * FROM cameras ORDER BY name'));
  } catch (e) {
    next(e);
  }
});

router.post(
  '/',
  requireAuth(['admin']),
  body('name').trim().notEmpty().withMessage('name is required'),
  body('location').trim().notEmpty().withMessage('location is required'),
  body('stream_url').optional({ values: 'falsy' }).isURL({ require_tld: false }).withMessage('stream_url must be a valid URL'),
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
