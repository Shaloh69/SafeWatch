const router = require('express').Router();
const axios  = require('axios');
const { body, param } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

// GET /api/unknowns?status=pending — teacher sees pending unknowns
router.get('/', requireAuth(['admin', 'teacher']), async (req, res, next) => {
  try {
    const status = req.query.status || 'pending';
    const rows = await query(
      `SELECT ud.*, c.name AS camera_name,
              ps.name AS possible_match_name
       FROM unknown_detections ud
       JOIN cameras c ON c.id = ud.camera_id
       LEFT JOIN students ps ON ps.id = ud.possible_match_student_id
       WHERE ud.status = ?
       ORDER BY ud.detected_at DESC`,
      [status]
    );
    res.json(rows);
  } catch (e) {
    next(e);
  }
});

// POST /api/unknowns/:id/enroll
// Teacher names the unknown → creates/updates student → triggers face enrollment on AIserver
router.post(
  '/:id/enroll',
  requireAuth(['teacher', 'admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  body('existing_student_id').optional({ values: 'falsy' }).isInt({ min: 1 }).withMessage('existing_student_id must be a positive integer'),
  // name is only required when creating a brand-new student -- an
  // existing_student_id means this is re-linking an already-named one.
  body('name').if(body('existing_student_id').not().exists({ values: 'falsy' }))
    .trim().notEmpty().withMessage('name is required when not linking to an existing student'),
  validate,
  async (req, res, next) => {
    try {
      const { name, student_number, existing_student_id } = req.body;

      // Get the unknown detection
      const [unknown] = await query('SELECT * FROM unknown_detections WHERE id = ?', [req.params.id]);
      if (!unknown) return res.status(404).json({ error: 'Unknown detection not found' });

      let studentId = existing_student_id;

      if (!studentId) {
        // Create new student record
        const result = await query(
          'INSERT INTO students (name, student_number, enrolled_by, is_enrolled, first_seen_camera) VALUES (?, ?, ?, 1, ?)',
          [name, student_number || null, req.user.id, unknown.camera_id]
        );
        studentId = result.insertId;
      } else if (name) {
        // Re-linking to an existing student WITH a new name/number supplied
        // -- overwrite them.
        await query(
          'UPDATE students SET name = ?, student_number = ?, enrolled_by = ?, is_enrolled = 1 WHERE id = ?',
          [name, student_number || null, req.user.id, studentId]
        );
      } else {
        // Confirming a suggested possible match (C1a confidence tier) --
        // existing_student_id with no name/student_number provided. Only
        // mark them enrolled/confirmed; don't overwrite their existing
        // name with `undefined` (mysql2 rejects that as a bind param
        // outright, and even if it didn't, blanking out an already-correct
        // name would be wrong here regardless).
        await query(
          'UPDATE students SET enrolled_by = ?, is_enrolled = 1 WHERE id = ?',
          [req.user.id, studentId]
        );
      }

      // Save embedding from the unknown detection directly to DB (already extracted)
      await query(
        'INSERT INTO face_embeddings (student_id, embedding, source_url) VALUES (?, ?, ?)',
        [studentId, unknown.embedding, unknown.clip_url]
      );

      // Refresh AIserver embedding cache
      await axios.post(`${process.env.AI_SERVER_URL}/api/faces/refresh-cache`, null, {
        headers: { 'x-internal-key': process.env.INTERNAL_API_KEY },
      }).catch(() => {});

      // Mark unknown as enrolled
      await query(
        `UPDATE unknown_detections
         SET status = 'enrolled', student_id = ?, reviewed_by = ?, reviewed_at = NOW()
         WHERE id = ?`,
        [studentId, req.user.id, req.params.id]
      );

      // Notify connected clients via Socket.IO
      req.io.emit('unknown:enrolled', { unknown_id: parseInt(req.params.id), student_id: studentId, name });

      res.json({ success: true, student_id: studentId });
    } catch (e) {
      next(e);
    }
  }
);

// POST /api/unknowns/:id/dismiss
router.post(
  '/:id/dismiss',
  requireAuth(['teacher', 'admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      await query(
        `UPDATE unknown_detections SET status = 'dismissed', reviewed_by = ?, reviewed_at = NOW() WHERE id = ?`,
        [req.user.id, req.params.id]
      );
      res.json({ success: true });
    } catch (e) {
      next(e);
    }
  }
);

module.exports = router;
