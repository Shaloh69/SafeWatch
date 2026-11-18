// Raw footage (owner 2026-11-18: "where are the vids of today"): the recorder's own segments of a class session,
// playable in the dashboard, before or without any detection. Admin: any class; teacher: only their own class (S-3).
//   GET /api/recordings?schedule_id=        the class's recorded segments (from processing_jobs, the watcher's index)
//   GET /api/recordings/:id/video?token=    one segment, streamed (Range), with a short-lived signed token (R-4)
// Files are served only from MEDIAMTX_RECORD_ROOT (this environment's recorder folder; no default: a dev API never
// reaches production footage) and only for paths that stay inside it. Recordings are deleted after 7 days (R-5).
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { param, query: queryValidator } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const access = require('../services/access');

const router = express.Router();
const TOKEN_TTL_S = 300;
// Its own derived key: a recording token is neither a login token nor a clip token.
const recKey = () => crypto.createHmac('sha256', process.env.JWT_SECRET).update('safewatch:recording-token:v1').digest();
const root = () => (process.env.MEDIAMTX_RECORD_ROOT ? path.resolve(process.env.MEDIAMTX_RECORD_ROOT) : null);

/** Absolute path of a segment if it lies inside the recordings root, else null. */
function inside(rel) {
  const r = root();
  if (!r || !rel) return null;
  const abs = path.resolve(r, rel);
  return abs.startsWith(r + path.sep) ? abs : null;
}

router.get('/', requireAuth(['admin', 'teacher']),
  queryValidator('schedule_id').isInt({ min: 1 }).withMessage('schedule_id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const sid = Number(req.query.schedule_id);
      const [sched] = await query('SELECT id FROM schedules WHERE id = ?', [sid]);
      if (!sched) return res.status(404).json({ error: 'Class not found' });
      if (!(await access.canSchedule(req.user, sid))) return res.status(403).json({ error: 'Not your class' });
      if (!root()) return res.json({ configured: false, segments: [] });
      const rows = await query(
        `SELECT j.id, j.camera_id, c.name AS camera_name, j.segment_path, j.segment_start, j.segment_end, j.state,
                j.events_written
           FROM processing_jobs j JOIN cameras c ON c.id = j.camera_id
          WHERE j.schedule_id = ? ORDER BY j.segment_start DESC, j.camera_id`, [sid]);
      res.json({
        configured: true,
        segments: rows.map((r) => {
          const abs = inside(r.segment_path);
          const available = Boolean(abs && fs.existsSync(abs));
          return {
            id: r.id, camera_id: r.camera_id, camera_name: r.camera_name,
            start: r.segment_start, end: r.segment_end, state: r.state, events: r.events_written,
            available,   // false = older than the 7-day retention (or not on this server)
            video_url: available ? `/api/recordings/${r.id}/video?token=${jwt.sign({ rec: r.id }, recKey(), { expiresIn: TOKEN_TTL_S })}` : null,
          };
        }),
        url_expires_in: TOKEN_TTL_S,
      });
    } catch (e) { next(e); }
  });

router.get('/:id/video',
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  queryValidator('token').isString().notEmpty().withMessage('token is required'),
  validate,
  async (req, res, next) => {
    try {
      let claims;
      try { claims = jwt.verify(req.query.token, recKey()); } catch { return res.status(401).json({ error: 'Invalid or expired recording token' }); }
      if (claims.rec !== Number(req.params.id)) return res.status(403).json({ error: 'Token is for another recording' });
      const [row] = await query('SELECT segment_path FROM processing_jobs WHERE id = ?', [req.params.id]);
      if (!row) return res.status(404).json({ error: 'Recording not found' });
      const abs = inside(row.segment_path);
      if (!abs || !fs.existsSync(abs)) return res.status(404).json({ error: 'Recording no longer kept (7-day retention)' });
      res.set('Cache-Control', 'private, no-store');
      res.sendFile(abs, { headers: { 'Content-Type': 'video/mp4' } });   // sendFile handles Range (206)
    } catch (e) { next(e); }
  });

module.exports = router;
