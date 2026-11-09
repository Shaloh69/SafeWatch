const router  = require('express').Router();
const axios   = require('axios');
const multer  = require('multer');
const { body, param } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { withCropUrls } = require('../services/media');

const upload = multer({ storage: multer.memoryStorage() });
const ENROLLMENT_ANGLES = ['front', 'down', 'left', 'right', 'no_glasses'];

// GET /api/students — all students
router.get('/', requireAuth(['admin', 'teacher']), async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT s.*, t.name AS enrolled_by_name
       FROM students s
       LEFT JOIN teachers t ON t.id = s.enrolled_by
       ORDER BY s.name`
    );
    res.json(withCropUrls(rows, ['thumbnail_url']));
  } catch (e) {
    next(e);
  }
});

// GET /api/students/:id
router.get(
  '/:id',
  requireAuth(['admin', 'teacher']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const [student] = await query(
        'SELECT s.*, t.name AS enrolled_by_name FROM students s LEFT JOIN teachers t ON t.id = s.enrolled_by WHERE s.id = ?', [req.params.id]);
      if (!student) return res.status(404).json({ error: 'Student not found' });
      res.json(withCropUrls([student], ['thumbnail_url'])[0]);
    } catch (e) {
      next(e);
    }
  }
);

// POST /api/students — admin creates a placeholder student (name = 'Unknown')
router.post(
  '/',
  requireAuth(['admin']),
  body('name').optional().trim().notEmpty().withMessage('name must not be empty if provided'),
  body('student_number').optional({ values: 'falsy' }).trim().isLength({ max: 50 }).withMessage('student_number must be at most 50 characters'),
  validate,
  async (req, res, next) => {
    try {
      const { name = 'Unknown', student_number } = req.body;
      const result = await query(
        'INSERT INTO students (name, student_number) VALUES (?, ?)',
        [name, student_number || null]
      );
      res.status(201).json({ id: result.insertId, name, student_number });
    } catch (e) {
      next(e);
    }
  }
);

// PATCH /api/students/:id/name — teacher names an unknown student
router.patch(
  '/:id/name',
  requireAuth(['teacher', 'admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  body('name').trim().notEmpty().withMessage('name is required'),
  body('student_number').optional({ values: 'falsy' }).trim().isLength({ max: 50 }).withMessage('student_number must be at most 50 characters'),
  validate,
  async (req, res, next) => {
    try {
      const { name, student_number } = req.body;
      await query(
        `UPDATE students
         SET name = ?, student_number = ?, enrolled_by = ?, is_enrolled = 1, updated_at = NOW()
         WHERE id = ?`,
        [name, student_number || null, req.user.id, req.params.id]
      );
      res.json({ success: true });
    } catch (e) {
      next(e);
    }
  }
);

// POST /api/students/:id/enroll-face — teacher uploads a face image for enrollment.
// SAFEWATCH_MODEL_TRAINING.md C1/C1a: `angle` tags which recommended capture
// angle (front/down/left/right/no_glasses) this photo covers, for the
// enrollment UI's progress checklist -- optional, since the unknown-face
// enroll flow (routes/unknowns.js) doesn't know an angle.
router.post(
  '/:id/enroll-face',
  requireAuth(['teacher', 'admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  upload.single('image'),
  body('angle').optional({ values: 'falsy' }).isIn(ENROLLMENT_ANGLES).withMessage(`angle must be one of ${ENROLLMENT_ANGLES.join(', ')}`),
  validate,
  async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'No image uploaded' });

      const form = new FormData();
      form.append('student_id', req.params.id);
      if (req.body.angle) form.append('angle', req.body.angle);
      form.append('image', new Blob([req.file.buffer], { type: 'image/jpeg' }), 'face.jpg');

      const aiRes = await axios.post(`${process.env.AI_SERVER_URL}/api/faces/enroll`, form, {
        headers: { 'x-internal-key': process.env.INTERNAL_API_KEY },
      });
      res.json(aiRes.data);
    } catch (e) {
      // AIserver's own deliberate rejections (no face found, too blurry,
      // low detection confidence -- all 4xx with a specific message) should
      // reach the client as-is, not get flattened into a generic 500 by the
      // centralized error handler -- that's only for genuinely unexpected
      // failures. A network-level failure (AIserver unreachable) has no
      // e.response and correctly falls through to next(e) below.
      if (e.response) {
        return res.status(e.response.status).json(e.response.data);
      }
      next(e);
    }
  }
);

// GET /api/students/:id/enrollment-status — which capture angles (C1a) this
// student already has a photo for, backing the enrollment UI's checklist.
router.get(
  '/:id/enrollment-status',
  requireAuth(['teacher', 'admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const aiRes = await axios.get(
        `${process.env.AI_SERVER_URL}/api/faces/enrollment-status/${req.params.id}`,
        { headers: { 'x-internal-key': process.env.INTERNAL_API_KEY } }
      );
      res.json(aiRes.data);
    } catch (e) {
      if (e.response) {
        return res.status(e.response.status).json(e.response.data);
      }
      // AIserver not reachable (not running / refused / timed out): a dependency is down, not a bug
      // here. 503 lets the dashboard show its "service offline" state; it used to fall through to 500.
      if (e.request) {
        return res.status(503).json({ error: 'Face recognition service offline' });
      }
      next(e);
    }
  }
);

module.exports = router;
