const router = require('express').Router();
const { body, param, query: qv } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const mediamtx = require('../services/mediamtx');
const backlog = require('../services/backlog');
const workerStatus = require('../services/workerStatus');
const { parseRegion } = require('../services/entranceRegion');

// S-11: stream_url usually embeds RTSP credentials (rtsp://user:pass@host). Teachers never get it;
// admins get it with the password masked. The full URL stays server-side (relay / MediaMTX config).
function maskUrl(u) {
  if (!u) return null;
  try { const x = new URL(u); if (x.password) x.password = '****'; return x.toString(); } catch { return '(unparseable URL)'; }
}
router.get('/', requireAuth(['admin', 'teacher']), async (req, res, next) => {
  try {
    const rows = await query('SELECT id, name, location, stream_url, status, entrance_region, created_at, updated_at FROM cameras ORDER BY name');
    res.json(rows.map(({ stream_url, entrance_region, ...c }) => {
      let region = null;
      try { region = parseRegion(entrance_region); } catch { region = null; }   // unreadable = none (worker does the same)
      const out = { ...c, entrance_region: region };
      return req.user.role === 'admin' ? { ...out, stream_url: maskUrl(stream_url) } : out;
    }));
  } catch (e) {
    next(e);
  }
});

/**
 * GET /api/cameras/health?from=YYYY-MM-DD&to=YYYY-MM-DD[&at=HH:MM] (admin only, S6.4 Camera health)
 * Dates/time are the viewer's LOCAL day and clock (D-2, same contract as /api/analytics).
 * Per camera: status, recorder (MediaMTX) state, last walk-by recorded / processed, per-day class
 * windows vs walk-bys, "silent" classes (a class window that had started on this camera, with zero
 * walk-bys: camera down, wrong angle, or nothing processed), today's current/next window, a verdict.
 * Backlog: processing_jobs (services/backlog.js). Worker: the offline worker's heartbeat (services/workerStatus.js,
 * without its config), so the page can say "worker not running" instead of letting the backlog grow silently.
 */
router.get(
  '/health',
  requireAuth(['admin']),
  qv('from').matches(/^\d{4}-\d{2}-\d{2}$/).isISO8601({ strict: true }).withMessage('from must be YYYY-MM-DD'),
  qv('to').matches(/^\d{4}-\d{2}-\d{2}$/).isISO8601({ strict: true }).withMessage('to must be YYYY-MM-DD'),
  qv('at').optional({ values: 'falsy' }).matches(/^([01]\d|2[0-3]):[0-5]\d$/).withMessage('at must be HH:MM'),
  validate,
  async (req, res, next) => {
    try {
      const { from, to } = req.query;
      const at = `${req.query.at || '23:59'}:00`;
      const span = Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000) + 1;
      if (span < 1 || span > 31) return res.status(400).json({ error: 'range must be 1 to 31 days, from on or before to' });

      const cameras = await query('SELECT id, name, location, status, updated_at FROM cameras ORDER BY name');
      const sessions = await query(
        `SELECT id, class_name, camera_ids, DATE_FORMAT(session_date, '%Y-%m-%d') AS day,
                TIME_FORMAT(start_time, '%H:%i:%s') AS start_time, TIME_FORMAT(end_time, '%H:%i:%s') AS end_time
         FROM schedules WHERE session_date BETWEEN ? AND ? ORDER BY session_date, start_time`, [from, to]);
      const perSession = await query(
        `SELECT e.camera_id, e.schedule_id, COUNT(*) n FROM events e JOIN schedules sc ON sc.id = e.schedule_id
         WHERE sc.session_date BETWEEN ? AND ? GROUP BY e.camera_id, e.schedule_id`, [from, to]);
      const last = await query(
        `SELECT camera_id, MAX(started_at) AS last_walkby_at, MAX(created_at) AS last_processed_at FROM events GROUP BY camera_id`);
      const recorder = await Promise.all(cameras.map((c) => mediamtx.pathHealth(c.id)));

      const days = [];
      for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d = new Date(d.getTime() + 86400000)) days.push(d.toISOString().slice(0, 10));
      const count = new Map(perSession.map((r) => [`${r.camera_id}:${r.schedule_id}`, Number(r.n)]));
      const lastBy = new Map(last.map((r) => [r.camera_id, r]));
      const camsOf = (s) => { try { return (typeof s.camera_ids === 'string' ? JSON.parse(s.camera_ids) : s.camera_ids).map(Number); } catch { return []; } };
      const started = (s) => s.day < to || s.start_time <= at;
      // silent = the window has fully passed (a class still in session can't be judged yet) with no walk-bys
      const isSilent = (camId, s) => started(s) && !count.get(`${camId}:${s.id}`) && !(s.day === to && s.end_time > at);

      const out = cameras.map((c, i) => {
        const mine = sessions.filter((s) => camsOf(s).includes(c.id));
        const strip = days.map((day) => {
          const held = mine.filter((s) => s.day === day && started(s));
          return { date: day, classes: held.length, walkbys: held.reduce((n, s) => n + (count.get(`${c.id}:${s.id}`) || 0), 0),
            silent: held.filter((s) => isSilent(c.id, s)).length };
        });
        const silent = mine.filter((s) => isSilent(c.id, s))
          .map((s) => ({ schedule_id: s.id, date: s.day, class_name: s.class_name, start_time: s.start_time, end_time: s.end_time }));
        const today = mine.filter((s) => s.day === to && s.end_time > at);
        const window = today[0] ? { class_name: today[0].class_name, start_time: today[0].start_time, end_time: today[0].end_time, state: today[0].start_time <= at ? 'in_session' : 'next' } : null;
        const reasons = [];
        if (c.status !== 'online') reasons.push(`Camera is ${c.status}`);
        if (silent.length) reasons.push(`${silent.length} class window${silent.length > 1 ? 's' : ''} with no walk-bys`);
        if (recorder[i].reachable && window?.state === 'in_session' && !recorder[i].publishing) reasons.push('Class in session but the Pi is not publishing');
        const l = lastBy.get(c.id);
        return {
          id: c.id, name: c.name, location: c.location, status: c.status, status_since: c.updated_at,
          recorder: recorder[i], last_walkby_at: l?.last_walkby_at ?? null, last_processed_at: l?.last_processed_at ?? null,
          days: strip, silent_sessions: silent, window,
          verdict: c.status !== 'online' ? 'down' : reasons.length ? 'attention' : 'ok', reasons,
        };
      });
      res.json({
        range: { from, to, days: span },
        cameras: out,
        recorder_reachable: recorder.some((r) => r.reachable),
        backlog: await backlog.overall(),
        // R-28: the worker runs on another machine; without a fresh heartbeat nothing recorded gets processed
        worker: await workerStatus.current().then(({ config, ...w }) => w),
      });
    } catch (e) { next(e); }
  }
);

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

// D-18 (S3.7): set or clear the entrance region (normalised polygon; null clears). Admin only; the offline
// worker reads it per job, so it applies to segments processed after the save.
router.put(
  '/:id/region',
  requireAuth(['admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    let region;
    try {
      region = parseRegion(req.body ? req.body.region : undefined);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    try {
      const r = await query('UPDATE cameras SET entrance_region = ? WHERE id = ?',
        [region ? JSON.stringify(region) : null, req.params.id]);
      if (!r.affectedRows) return res.status(404).json({ error: 'Camera not found' });
      res.json({ success: true, entrance_region: region });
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
