const router  = require('express').Router();
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const { query } = require('../db');
const { body } = require('express-validator');
const { loginLimiter } = require('../middleware/rateLimit');
const { validate } = require('../middleware/validate');

// S1.2 route matrix (2026-11-12): a body without email bound `undefined` into execute() and a non-string password
// crashed bcrypt: both were 500s. Malformed input is a 400; the limiter still runs first (a blocked caller gets 429).
const credentials = [
  body('email').isString().withMessage('email is required').bail().trim().notEmpty().withMessage('email is required').isLength({ max: 255 }),
  body('password').isString().withMessage('password is required').bail().notEmpty().withMessage('password is required').isLength({ max: 128 }),
  validate,
];

function sign(user, role) {
  return jwt.sign(
    { id: user.id, email: user.email, name: user.name, role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
  );
}

// POST /api/auth/admin/login
router.post('/admin/login', loginLimiter({ scope: 'admin' }), ...credentials, async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const [user] = await query('SELECT * FROM admin_users WHERE email = ?', [email]);
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      return res.status(401).json({ error: 'Invalid credentials' });
    res.json({ token: sign(user, 'admin'), user: { id: user.id, name: user.name, email: user.email } });
  } catch (e) {
    next(e);
  }
});

// POST /api/auth/teacher/login
router.post('/teacher/login', loginLimiter({ scope: 'teacher' }), ...credentials, async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const [user] = await query('SELECT * FROM teachers WHERE email = ?', [email]);
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      return res.status(401).json({ error: 'Invalid credentials' });
    res.json({ token: sign(user, 'teacher'), user: { id: user.id, name: user.name, email: user.email } });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
