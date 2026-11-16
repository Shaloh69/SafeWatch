// Live view (owner, 2026-11-17; R-14 amended): MediaMTX HLS proxied with the user's login.
//   GET /api/live/cameras        the cameras this user may watch now + whether each is publishing
//   GET /api/live/:id/:file      one HLS file (playlist or segment) of camera :id, streamed through
// MediaMTX's HLS listener stays on 127.0.0.1 (S-2): this route is the only way in, and it checks the role and, for a
// teacher, that the camera belongs to their own class inside its window (services/live.js) on EVERY file.
// MEDIAMTX_HLS_URL has no default, and the S-13 ownership check (mediamtx.owned) must pass, so a dev API can never
// stream the production recorder's cameras through a copied URL.
const express = require('express');
const axios = require('axios');
const { param } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const mediamtx = require('../services/mediamtx');
const live = require('../services/live');

const router = express.Router();
const HLS_URL = () => (process.env.MEDIAMTX_HLS_URL || '').replace(/\/+$/, '');

async function hlsReady() {
  if (!HLS_URL()) return { ok: false, why: 'Live view is not configured on this server' };
  const o = await mediamtx.owned();
  return o.ok ? { ok: true } : { ok: false, why: 'Live view is unavailable (recorder unreachable or not this server\'s)' };
}

/** GET /api/live/cameras -> { configured, cameras: [{ id, name, location, publishing }] } */
router.get('/cameras', requireAuth(['admin', 'teacher']), async (req, res, next) => {
  try {
    const r = await hlsReady();
    if (!r.ok) return res.json({ configured: false, reason: r.why, cameras: [] });
    const ids = await live.liveCameraIds(req.user);
    const all = await query('SELECT id, name, location, status FROM cameras ORDER BY id');
    const cams = ids === 'all' ? all : all.filter((c) => ids.has(c.id));
    const health = await Promise.all(cams.map((c) => mediamtx.pathHealth(c.id)));
    res.json({
      configured: true,
      cameras: cams.map((c, i) => ({
        id: c.id, name: c.name, location: c.location, status: c.status, publishing: health[i].publishing,
      })),
    });
  } catch (e) { next(e); }
});

/** GET /api/live/:id/:file -> the HLS file, streamed (no caching: it is live). */
router.get('/:id/:file', requireAuth(['admin', 'teacher']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const { id, file } = req.params;
      if (!live.fileOk(file)) return res.status(400).json({ error: 'Bad file name' });
      if (!(await live.canLive(req.user, id))) return res.status(403).json({ error: 'Not your class\'s camera right now' });
      const r = await hlsReady();
      if (!r.ok) return res.status(503).json({ error: r.why });
      const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      if (qs && !/^\?[A-Za-z0-9_=&.-]*$/.test(qs)) return res.status(400).json({ error: 'Bad query' });
      let up;
      try {
        up = await axios.get(`${HLS_URL()}/camera_${Number(id)}/${file}${qs}`, { responseType: 'stream', timeout: 10_000, validateStatus: () => true });
      } catch (e) {
        return res.status(503).json({ error: 'Live stream unreachable' });
      }
      if (up.status === 404) { up.data.resume(); return res.status(404).json({ error: 'Camera is not publishing' }); }
      if (up.status >= 400) { up.data.resume(); return res.status(502).json({ error: `Live stream error ${up.status}` }); }
      res.status(200);
      if (up.headers['content-type']) res.set('Content-Type', up.headers['content-type']);
      res.set('Cache-Control', 'no-store');
      up.data.pipe(res);
      req.on('close', () => up.data.destroy());
    } catch (e) { next(e); }
  });

module.exports = router;
