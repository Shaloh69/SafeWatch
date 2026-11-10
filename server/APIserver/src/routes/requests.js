// R-20 (user, 2026-11-09): teacher actions that need admin approval: delete a detection
// (attendance row), dismiss an unknown, add a subject. Admins act directly elsewhere; here they
// approve or reject. Ownership is checked server-side: a teacher may only file requests about
// detections from their own classes.
const router = require('express').Router();
const { withCropUrls } = require('../services/media');
const { body, param, query: queryValidator } = require('express-validator');
const { query } = require('../db');
const realtime = require('../services/realtime');   // S-1 scoped emits
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

const TYPES = ['delete_attendance', 'dismiss_unknown', 'add_subject'];

// Returns an error string if the teacher may not file this request, else null.
async function checkTarget(type, targetId, teacherId) {
  if (type === 'delete_attendance') {
    const [row] = await query(
      `SELECT al.id, sc.teacher_id FROM attendance_logs al JOIN schedules sc ON sc.id = al.schedule_id WHERE al.id = ?`, [targetId]);
    if (!row) return [404, 'Detection not found'];
    if (row.teacher_id !== teacherId) return [403, 'That detection is not from one of your classes'];
  } else if (type === 'dismiss_unknown') {
    const [row] = await query(
      `SELECT ud.id, ud.status, sc.teacher_id FROM unknown_detections ud LEFT JOIN schedules sc ON sc.id = ud.schedule_id WHERE ud.id = ?`, [targetId]);
    if (!row) return [404, 'Unknown detection not found'];
    if (row.status !== 'pending') return [409, 'That unknown has already been reviewed'];
    if (row.teacher_id !== null && row.teacher_id !== teacherId) return [403, 'That unknown is not from one of your classes'];
  }
  return null;
}

// GET /api/requests?status=pending|approved|rejected|all — admin: all; teacher: own
router.get('/', requireAuth(['admin', 'teacher']),
  queryValidator('status').optional().isIn(['pending', 'approved', 'rejected', 'all']),
  validate,
  async (req, res, next) => {
    try {
      const status = req.query.status || 'pending';
      let sql = `
        SELECT r.*, t.name AS teacher_name,
               al.detected_at AS target_detected_at, s.name AS target_student_name, sc.class_name AS target_class_name,
               ud.face_crop_url AS target_face_crop_url
        FROM admin_requests r
        JOIN teachers t ON t.id = r.requested_by
        LEFT JOIN attendance_logs al   ON r.type = 'delete_attendance' AND al.id = r.target_id
        LEFT JOIN students s           ON s.id = al.student_id
        LEFT JOIN unknown_detections ud ON r.type = 'dismiss_unknown' AND ud.id = r.target_id
        LEFT JOIN schedules sc         ON sc.id = COALESCE(al.schedule_id, ud.schedule_id)
        WHERE 1=1`;
      const params = [];
      if (status !== 'all') { sql += ' AND r.status = ?'; params.push(status); }
      if (req.user.role === 'teacher') { sql += ' AND r.requested_by = ?'; params.push(req.user.id); }
      sql += ' ORDER BY r.created_at DESC';
      res.json(withCropUrls(await query(sql, params), ['target_face_crop_url']));
    } catch (e) { next(e); }
  });

// POST /api/requests — teacher only
router.post('/', requireAuth(['teacher']),
  body('type').isIn(TYPES).withMessage(`type must be one of ${TYPES.join(', ')}`),
  body('target_id').if(body('type').isIn(['delete_attendance', 'dismiss_unknown'])).isInt({ min: 1 }).withMessage('target_id is required'),
  body('payload.department_id').if(body('type').equals('add_subject')).isInt({ min: 1 }).withMessage('payload.department_id is required'),
  body('payload.code').if(body('type').equals('add_subject')).trim().notEmpty().isLength({ max: 30 }).withMessage('payload.code is required'),
  body('payload.title').if(body('type').equals('add_subject')).trim().notEmpty().isLength({ max: 150 }).withMessage('payload.title is required'),
  body('payload.edp_code').if(body('type').equals('add_subject')).trim().matches(/^[0-9A-Za-z-]{1,20}$/).withMessage('payload.edp_code must be 1-20 letters/digits'),
  body('reason').optional().isString().isLength({ max: 500 }),
  validate,
  async (req, res, next) => {
    try {
      const { type, reason } = req.body;
      const targetId = type === 'add_subject' ? null : Number(req.body.target_id);
      const bad = await checkTarget(type, targetId, req.user.id);
      if (bad) return res.status(bad[0]).json({ error: bad[1] });
      if (targetId) {
        const [dup] = await query(`SELECT id FROM admin_requests WHERE type = ? AND target_id = ? AND status = 'pending'`, [type, targetId]);
        if (dup) return res.status(409).json({ error: 'A request for this is already waiting for the admin', id: dup.id });
      }
      const payload = type === 'add_subject' ? JSON.stringify({
        department_id: Number(req.body.payload.department_id), code: String(req.body.payload.code).toUpperCase(),
        title: req.body.payload.title, edp_code: req.body.payload.edp_code,
      }) : null;
      const r = await query(
        'INSERT INTO admin_requests (type, target_id, payload, reason, requested_by) VALUES (?, ?, ?, ?, ?)',
        [type, targetId, payload, reason || null, req.user.id]);
      realtime.emit('request:created', { id: r.insertId, type }, { teacherId: req.user.id });
      res.status(201).json({ id: r.insertId, status: 'pending' });
    } catch (e) { next(e); }
  });

async function loadPending(id) {
  const [r] = await query('SELECT * FROM admin_requests WHERE id = ?', [id]);
  if (!r) return [404, 'Request not found'];
  if (r.status !== 'pending') return [409, `Request already ${r.status}`];
  return r;
}

// POST /api/requests/:id/approve — admin only; performs the action
router.post('/:id/approve', requireAuth(['admin']),
  param('id').isInt({ min: 1 }), body('note').optional().isString().isLength({ max: 500 }), validate,
  async (req, res, next) => {
    try {
      const r = await loadPending(req.params.id);
      if (Array.isArray(r)) return res.status(r[0]).json({ error: r[1] });
      if (r.type === 'delete_attendance') {
        await query('DELETE FROM attendance_logs WHERE id = ?', [r.target_id]);
      } else if (r.type === 'dismiss_unknown') {
        await query(`UPDATE unknown_detections SET status = 'dismissed', reviewed_by_admin = ?, reviewed_at = NOW() WHERE id = ? AND status = 'pending'`,
          [req.user.id, r.target_id]);
      } else if (r.type === 'add_subject') {
        const p = typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload;
        const [dup] = await query('SELECT id FROM subjects WHERE edp_code = ?', [p.edp_code]);
        if (dup) return res.status(409).json({ error: `EDP code ${p.edp_code} is already used; reject this request instead` });
        await query('INSERT INTO subjects (department_id, code, title, edp_code) VALUES (?, ?, ?, ?)', [p.department_id, p.code, p.title, p.edp_code]);
      }
      await query(`UPDATE admin_requests SET status = 'approved', reviewed_by = ?, review_note = ?, reviewed_at = NOW() WHERE id = ?`,
        [req.user.id, req.body.note || null, r.id]);
      realtime.emit('request:reviewed', { id: r.id, status: 'approved', type: r.type }, { teacherId: r.requested_by });
      res.json({ success: true, status: 'approved' });
    } catch (e) { next(e); }
  });

// POST /api/requests/:id/reject — admin only
router.post('/:id/reject', requireAuth(['admin']),
  param('id').isInt({ min: 1 }), body('note').optional().isString().isLength({ max: 500 }), validate,
  async (req, res, next) => {
    try {
      const r = await loadPending(req.params.id);
      if (Array.isArray(r)) return res.status(r[0]).json({ error: r[1] });
      await query(`UPDATE admin_requests SET status = 'rejected', reviewed_by = ?, review_note = ?, reviewed_at = NOW() WHERE id = ?`,
        [req.user.id, req.body.note || null, r.id]);
      realtime.emit('request:reviewed', { id: r.id, status: 'rejected', type: r.type }, { teacherId: r.requested_by });
      res.json({ success: true, status: 'rejected' });
    } catch (e) { next(e); }
  });

module.exports = router;
