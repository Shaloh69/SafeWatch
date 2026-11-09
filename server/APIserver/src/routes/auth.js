const router  = require('express').Router();
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const { query } = require('../db');
const { loginLimiter } = require('../middleware/rateLimit');

function sign(user, role) {
  return jwt.sign(
    { id: user.id, email: user.email, name: user.name, role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
  );
}

// POST /api/auth/admin/login
router.post('/admin/login', loginLimiter({ scope: 'admin' }), async (req, res, next) => {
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
router.post('/teacher/login', loginLimiter({ scope: 'teacher' }), async (req, res, next) => {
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
