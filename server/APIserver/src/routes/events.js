/**
 * Events (S3.0, R-14/R-15): one per walk-by, written by the offline worker.
 *
 *   GET /api/events?schedule_id=&camera_id=&student_id=   list (S-3: a teacher sees only their own
 *                                                classes); student_id also matches Unknowns later named as them
 *   GET /api/events/:id                          one event + its per-frame boxes + the live label
 *                                                + a short-lived signed clip URL (R-4)
 *   GET /api/events/:id/clip?token=              the mp4 (Range-capable); token only, because a
 *                                                <video> element cannot send an Authorization header
 *
 * Clips and box JSON live on PRIVATE local disk under CLIPS_DIR; nothing here is publicly listable.
 * The label comes from the DB at read time, so naming an Unknown relabels every past clip (R-15).
 */
const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { param, query: queryValidator } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const backlog = require('../services/backlog');
const { cropUrl } = require('../services/media');
const { canUnknown } = require('../services/access');   // shared-entrance Unknowns (2026-11-26)

const CLIPS_DIR = path.resolve(process.env.CLIPS_DIR || path.join(__dirname, '..', '..', '..', 'data', 'clips'));
const CLIP_TOKEN_TTL_S = 300;
// Derived key: a clip token can never verify as a login token in requireAuth (and vice versa).
const clipKey = () => crypto.createHmac('sha256', process.env.JWT_SECRET).update('safewatch:clip-token:v1').digest();

const SELECT = `
  SELECT e.id, e.camera_id, e.schedule_id, e.student_id, e.unknown_detection_id, e.attendance_log_id,
         e.ppe_status, e.violations, e.started_at, e.ended_at, e.clip_offset_ms,
         e.face_crop_url, e.person_crop_url,
         c.name AS camera_name,
         sc.teacher_id,
         ud.status AS unknown_status,
         -- live label (R-15): a recognised student, or an Unknown that has since been named
         COALESCE(s.name, sn.name) AS student_name,
         COALESCE(e.student_id, ud.student_id) AS resolved_student_id
  FROM events e
  JOIN cameras c             ON c.id  = e.camera_id
  LEFT JOIN schedules sc     ON sc.id = e.schedule_id
  LEFT JOIN students s       ON s.id  = e.student_id
  LEFT JOIN unknown_detections ud ON ud.id = e.unknown_detection_id
  LEFT JOIN students sn      ON sn.id = ud.student_id`;

function shape(r) {
  const named = r.resolved_student_id != null && r.student_name && r.student_name !== 'Unknown';
  return {
    id: r.id, camera_id: r.camera_id, camera_name: r.camera_name, schedule_id: r.schedule_id,
    student_id: r.resolved_student_id, unknown_detection_id: r.unknown_detection_id,
    unknown_status: r.unknown_status, attendance_log_id: r.attendance_log_id,
    label: named ? r.student_name : 'Unknown',
    kind: named ? 'student' : 'unknown',
    ppe_status: r.ppe_status,
    violations: typeof r.violations === 'string' ? JSON.parse(r.violations) : r.violations,
    started_at: r.started_at, ended_at: r.ended_at, clip_offset_ms: r.clip_offset_ms,
    face_crop_url: cropUrl(r.face_crop_url), person_crop_url: cropUrl(r.person_crop_url),
  };
}

// Resolve a stored relative path inside CLIPS_DIR; refuse anything that escapes it.
function insideClips(rel) {
  const abs = path.resolve(CLIPS_DIR, rel);
  return abs.startsWith(CLIPS_DIR + path.sep) ? abs : null;
}

router.get(
  '/',
  requireAuth(['admin', 'teacher']),
  queryValidator('schedule_id').optional({ values: 'falsy' }).isInt({ min: 1 }).withMessage('schedule_id must be a positive integer'),
  queryValidator('camera_id').optional({ values: 'falsy' }).isInt({ min: 1 }).withMessage('camera_id must be a positive integer'),
  queryValidator('student_id').optional({ values: 'falsy' }).isInt({ min: 1 }).withMessage('student_id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const { schedule_id, camera_id, student_id } = req.query;
      let sql = `${SELECT} WHERE 1=1`;
      const params = [];
      // S-3: teachers see only events inside their own classes (never schedule-less events).
      if (req.user.role === 'teacher') { sql += ' AND sc.teacher_id = ?'; params.push(req.user.id); }
      if (schedule_id) { sql += ' AND e.schedule_id = ?'; params.push(schedule_id); }
      if (camera_id) { sql += ' AND e.camera_id = ?'; params.push(camera_id); }
      if (student_id) { sql += ' AND COALESCE(e.student_id, ud.student_id) = ?'; params.push(student_id); }
      // One class: chronological. Unfiltered: newest 500 (D-10 pagination comes in S3.6).
      sql += schedule_id ? ' ORDER BY e.started_at ASC LIMIT 500' : ' ORDER BY e.started_at DESC LIMIT 500';
      res.json((await query(sql, params)).map(shape));
    } catch (e) { next(e); }
  }
);

// GET /api/events/summary: replay count per class (the Replays class list), S-3 scoped.
router.get('/summary', requireAuth(['admin', 'teacher']), async (req, res, next) => {
  try {
    let sql = `SELECT e.schedule_id, COUNT(*) AS events,
                      SUM(e.ppe_status = 'NON_COMPLIANT') AS violations,
                      SUM(ud.status = 'pending') AS unknowns   -- still to identify (a named Unknown is a student now)
               FROM events e JOIN schedules sc ON sc.id = e.schedule_id
               LEFT JOIN unknown_detections ud ON ud.id = e.unknown_detection_id WHERE 1=1`;
    const params = [];
    if (req.user.role === 'teacher') { sql += ' AND sc.teacher_id = ?'; params.push(req.user.id); }
    sql += ' GROUP BY e.schedule_id';
    const rows = await query(sql, params);
    // S3.0 backlog: classes whose recordings still wait for the offline worker (Replays "processing" estimate).
    // A class with jobs but no events yet is listed too, with events: 0. Same S-3 scope as above.
    let jobSql = 'SELECT DISTINCT pj.schedule_id FROM processing_jobs pj JOIN schedules sc ON sc.id = pj.schedule_id WHERE 1=1';
    const jobParams = [];
    if (req.user.role === 'teacher') { jobSql += ' AND sc.teacher_id = ?'; jobParams.push(req.user.id); }
    const withJobs = await query(jobSql, jobParams).catch((err) => { if (err.code === 'ER_NO_SUCH_TABLE') return []; throw err; });
    const ids = [...new Set([...rows.map((r) => r.schedule_id), ...withJobs.map((r) => r.schedule_id)])];
    const proc = await backlog.perSchedule(ids);
    const byId = new Map(rows.map((r) => [r.schedule_id, r]));
    res.json(ids.map((id) => {
      const r = byId.get(id) || { events: 0, violations: 0, unknowns: 0 };
      return { schedule_id: id, events: Number(r.events), violations: Number(r.violations || 0), unknowns: Number(r.unknowns || 0),
        processing: proc[id] || null };   // null = no job recorded for this class (fixtures / before S3.0)
    }));
  } catch (e) { next(e); }
});

// GET /api/events/hourly?date=YYYY-MM-DD: walk-bys per hour of that day's classes (dashboard chart, D-29 c), S-3
// scoped. Counted from the events, so Unknown and faceless walkers are included (D-7). started_at holds local
// wall-clock (APP_TZ), so HOUR() is the local hour. unidentified = no student, directly or via a named Unknown.
router.get(
  '/hourly',
  requireAuth(['admin', 'teacher']),
  queryValidator('date').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('date must be YYYY-MM-DD'),
  validate,
  async (req, res, next) => {
    try {
      let sql = `SELECT HOUR(e.started_at) AS hour, COUNT(*) AS total,
                        SUM(e.ppe_status = 'COMPLIANT') AS compliant, SUM(e.ppe_status = 'NON_COMPLIANT') AS violation,
                        SUM(e.ppe_status = 'UNKNOWN') AS unknown, SUM(COALESCE(e.student_id, ud.student_id) IS NULL) AS unidentified
                 FROM events e JOIN schedules sc ON sc.id = e.schedule_id
                 LEFT JOIN unknown_detections ud ON ud.id = e.unknown_detection_id
                 WHERE sc.session_date = ?`;
      const params = [req.query.date];
      if (req.user.role === 'teacher') { sql += ' AND sc.teacher_id = ?'; params.push(req.user.id); }
      sql += ' GROUP BY HOUR(e.started_at) ORDER BY hour';
      const rows = await query(sql, params);
      res.json({ date: req.query.date, hours: rows.map((r) => ({ hour: Number(r.hour), total: Number(r.total), compliant: Number(r.compliant || 0),
        violation: Number(r.violation || 0), unknown: Number(r.unknown || 0), unidentified: Number(r.unidentified || 0) })) });
    } catch (e) { next(e); }
  }
);

router.get(
  '/:id',
  requireAuth(['admin', 'teacher']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const [row] = await query(`${SELECT} WHERE e.id = ?`, [req.params.id]);
      if (!row) return res.status(404).json({ error: 'Event not found' });
      // a teacher: their own class, or (owner 2026-11-26, shared entrance) an Unknown's walk-by they may see and name
      if (req.user.role === 'teacher' && row.teacher_id !== req.user.id
        && !(row.unknown_detection_id && await canUnknown(req.user, { id: row.unknown_detection_id, schedule_id: row.schedule_id })))
        return res.status(403).json({ error: 'Not your class' });

      const [{ boxes_path }] = await query('SELECT boxes_path FROM events WHERE id = ?', [req.params.id]);
      const boxesAbs = insideClips(boxes_path);
      let annotations = null;
      try { annotations = boxesAbs ? JSON.parse(fs.readFileSync(boxesAbs, 'utf8')) : null; } catch { annotations = null; }

      const token = jwt.sign({ ev: row.id }, clipKey(), { expiresIn: CLIP_TOKEN_TTL_S });
      res.json({
        ...shape(row),
        annotations,                                   // null = box file missing/corrupt (UI says so)
        clip_url: `/api/events/${row.id}/clip?token=${token}`,
        clip_url_expires_in: CLIP_TOKEN_TTL_S,
      });
    } catch (e) { next(e); }
  }
);

router.get(
  '/:id/clip',
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  queryValidator('token').isString().notEmpty().withMessage('token is required'),
  validate,
  async (req, res, next) => {
    try {
      let claims;
      try { claims = jwt.verify(req.query.token, clipKey()); } catch { return res.status(401).json({ error: 'Invalid or expired clip token' }); }
      if (claims.ev !== Number(req.params.id)) return res.status(403).json({ error: 'Token is for another clip' });

      const [row] = await query('SELECT clip_path FROM events WHERE id = ?', [req.params.id]);
      if (!row) return res.status(404).json({ error: 'Event not found' });
      const abs = insideClips(row.clip_path);
      if (!abs || !fs.existsSync(abs)) return res.status(404).json({ error: 'Clip file missing' });

      res.set('Cache-Control', 'private, no-store');
      res.sendFile(abs, { headers: { 'Content-Type': 'video/mp4' } }); // sendFile handles Range (206)
    } catch (e) { next(e); }
  }
);

module.exports = router;
module.exports.CLIPS_DIR = CLIPS_DIR;
