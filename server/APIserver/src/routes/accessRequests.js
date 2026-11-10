/**
 * Request access (S6.4, R-19 amended, user 2026-11-09): a would-be instructor asks for an account on
 * a public page; the admin approves or rejects it in the approval queue. The account exists only
 * after approve.
 *
 *   GET  /api/access-requests/departments   public: department names for the form (no other data)
 *   POST /api/access-requests               public, rate-limited per IP (S-5): name, email,
 *                                           department_id?, password, website (honeypot, must be empty)
 *   GET  /api/access-requests?status=       admin: the queue (never returns the password hash)
 *   POST /api/access-requests/:id/approve   admin: creates the teachers row from the stored hash
 *   POST /api/access-requests/:id/reject    admin
 *
 * Abuse rules for the public POST:
 *  - Always the same 202 body, whether the email is new, already an account, already pending, or
 *    the honeypot was filled: the page never tells a stranger which emails have accounts.
 *  - The bcrypt hash is computed before any check, so response time does not leak that either.
 *  - At most PENDING_CAP pending requests in total: a flood from many IPs cannot fill the table.
 *  - The socket broadcast carries no personal data (S-1: sockets are not authenticated yet).
 */
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { body, param, query: queryValidator } = require('express-validator');
const { query, getPool } = require('../db');
const realtime = require('../services/realtime');   // S-1 scoped emits
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { ipLimiter } = require('../middleware/rateLimit');

const PENDING_CAP = 100;
const RECEIVED = { status: 'received', message: 'Thanks. If this request can be approved, the administrator will review it and you can then log in with the password you chose.' };

router.get('/departments',
  ipLimiter({ name: 'access-departments', windowMs: 60_000, max: 60, message: 'Too many requests. Try again in a minute.' }),
  async (_req, res, next) => {
    try { res.json(await query('SELECT id, name FROM departments ORDER BY name')); } catch (e) { next(e); }
  });

router.post('/',
  ipLimiter({ name: 'access-request', windowMs: 60 * 60_000, max: 5, message: 'Too many requests from this network. Try again later.' }),
  body('name').trim().isLength({ min: 2, max: 150 }).withMessage('Enter your full name'),
  body('email').trim().isEmail().withMessage('Enter a valid email address').isLength({ max: 255 })
    .normalizeEmail({ gmail_remove_dots: false }),
  body('department_id').optional({ values: 'falsy' }).isInt({ min: 1 }).withMessage('Choose a department'),
  body('password').isString().isLength({ min: 8, max: 128 }).withMessage('Password must be at least 8 characters'),
  validate,
  async (req, res, next) => {
    try {
      const { name, email, password, website } = req.body;
      const hash = await bcrypt.hash(password, 10); // before any branch: no timing signal
      if (website) return res.status(202).json(RECEIVED); // honeypot: a bot filled the hidden field

      const deptId = req.body.department_id ? Number(req.body.department_id) : null;
      if (deptId) {
        const [d] = await query('SELECT id FROM departments WHERE id = ?', [deptId]);
        if (!d) return res.status(400).json({ error: 'Choose a department' });
      }
      const [[t], [a], [p]] = await Promise.all([
        query('SELECT id FROM teachers WHERE email = ?', [email]),
        query('SELECT id FROM admin_users WHERE email = ?', [email]),
        query("SELECT id FROM access_requests WHERE email = ? AND status = 'pending'", [email]),
      ]);
      if (t || a || p) return res.status(202).json(RECEIVED); // no enumeration

      const [{ n }] = await query("SELECT COUNT(*) AS n FROM access_requests WHERE status = 'pending'");
      if (Number(n) >= PENDING_CAP) return res.status(503).json({ error: 'Requests are paused right now. Please contact the administrator.' });

      const r = await query('INSERT INTO access_requests (name, email, department_id, password_hash) VALUES (?, ?, ?, ?)',
        [name, email, deptId, hash]);
      realtime.emit('request:created', { id: r.insertId, type: 'access' });   // admins only
      res.status(202).json(RECEIVED);
    } catch (e) { next(e); }
  });

router.get('/', requireAuth(['admin']),
  queryValidator('status').optional().isIn(['pending', 'approved', 'rejected', 'all']),
  validate,
  async (req, res, next) => {
    try {
      const status = req.query.status || 'pending';
      let sql = `SELECT ar.id, ar.name, ar.email, ar.department_id, d.name AS department_name, ar.status,
                        ar.teacher_id, ar.review_note, ar.created_at, ar.reviewed_at
                 FROM access_requests ar LEFT JOIN departments d ON d.id = ar.department_id`;
      const params = [];
      if (status !== 'all') { sql += ' WHERE ar.status = ?'; params.push(status); }
      sql += ' ORDER BY ar.created_at DESC LIMIT 200';
      res.json(await query(sql, params));
    } catch (e) { next(e); }
  });

router.post('/:id/approve', requireAuth(['admin']),
  param('id').isInt({ min: 1 }), body('note').optional().isString().isLength({ max: 500 }), validate,
  async (req, res, next) => {
    const conn = await getPool().getConnection();
    try {
      await conn.beginTransaction();
      const [[r]] = await conn.execute('SELECT * FROM access_requests WHERE id = ? FOR UPDATE', [req.params.id]);
      if (!r) { await conn.rollback(); return res.status(404).json({ error: 'Request not found' }); }
      if (r.status !== 'pending') { await conn.rollback(); return res.status(409).json({ error: `Request already ${r.status}` }); }
      const [[dup]] = await conn.execute('SELECT id FROM teachers WHERE email = ?', [r.email]);
      if (dup) { await conn.rollback(); return res.status(409).json({ error: 'An instructor with this email already exists; reject this request instead' }); }
      const [ins] = await conn.execute('INSERT INTO teachers (name, email, password_hash) VALUES (?, ?, ?)', [r.name, r.email, r.password_hash]);
      await conn.execute(`UPDATE access_requests SET status = 'approved', teacher_id = ?, reviewed_by = ?, review_note = ?,
                          reviewed_at = NOW(), password_hash = NULL WHERE id = ?`, [ins.insertId, req.user.id, req.body.note || null, r.id]);
      await conn.commit();
      realtime.emit('request:reviewed', { id: r.id, status: 'approved', type: 'access' });   // admins only
      res.json({ success: true, status: 'approved', teacher_id: ins.insertId });
    } catch (e) { await conn.rollback().catch(() => {}); next(e); } finally { conn.release(); }
  });

router.post('/:id/reject', requireAuth(['admin']),
  param('id').isInt({ min: 1 }), body('note').optional().isString().isLength({ max: 500 }), validate,
  async (req, res, next) => {
    try {
      const r = await query(`UPDATE access_requests SET status = 'rejected', reviewed_by = ?, review_note = ?, reviewed_at = NOW(),
                             password_hash = NULL WHERE id = ? AND status = 'pending'`, [req.user.id, req.body.note || null, req.params.id]);
      if (!r.affectedRows) {
        const [x] = await query('SELECT status FROM access_requests WHERE id = ?', [req.params.id]);
        return x ? res.status(409).json({ error: `Request already ${x.status}` }) : res.status(404).json({ error: 'Request not found' });
      }
      realtime.emit('request:reviewed', { id: Number(req.params.id), status: 'rejected', type: 'access' });   // admins only
      res.json({ success: true, status: 'rejected' });
    } catch (e) { next(e); }
  });

module.exports = router;
