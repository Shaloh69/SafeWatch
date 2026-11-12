const router  = require('express').Router();
const axios   = require('axios');
const multer  = require('multer');
const { body, param } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { cropUrl, withCropUrls } = require('../services/media');
const { isAdmin, canStudent, MINE_SQL, mineParams } = require('../services/access');   // S-4, S-12

const upload = multer({ storage: multer.memoryStorage() });
const ENROLLMENT_ANGLES = ['front', 'down', 'left', 'right', 'no_glasses'];

// S-12: a teacher gets the full record (face thumbnail = a crop of a minor's face, enroller, first camera) only for
// THEIR students (services/access.js: enrolled by them, or seen by the camera in their class). Other NAMED students
// stay a name-only directory, because Mark present has to find a student the camera missed (no R-1 class rosters);
// other classes' unnamed placeholders carry nothing a teacher can use and are left out. Admins see everything.
const SELECT_STUDENT = `SELECT s.*, t.name AS enrolled_by_name FROM students s LEFT JOIN teachers t ON t.id = s.enrolled_by`;
const directoryRow = (r) => ({ id: r.id, name: r.name, student_number: r.student_number, is_enrolled: r.is_enrolled,
  thumbnail_url: null, mine: false });
const shapeFor = (user, r) => {
  if (isAdmin(user) || r.mine) { const { mine, ...rest } = r; return { ...withCropUrls([rest], ['thumbnail_url'])[0], mine: true }; }
  return directoryRow(r);
};

// GET /api/students — admin: all students; teacher: own students in full + a name-only directory (S-12)
router.get('/', requireAuth(['admin', 'teacher']), async (req, res, next) => {
  try {
    const rows = isAdmin(req.user)
      ? await query(`${SELECT_STUDENT} ORDER BY s.name`)
      : await query(
        `SELECT s.*, t.name AS enrolled_by_name, ${MINE_SQL} AS mine
           FROM students s LEFT JOIN teachers t ON t.id = s.enrolled_by
          WHERE s.is_enrolled = 1 OR ${MINE_SQL} ORDER BY s.name`, [...mineParams(req.user), ...mineParams(req.user)]);
    res.json(rows.map((r) => shapeFor(req.user, r)));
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
      const [student] = isAdmin(req.user)
        ? await query(`${SELECT_STUDENT} WHERE s.id = ?`, [req.params.id])
        : await query(`SELECT s.*, t.name AS enrolled_by_name, ${MINE_SQL} AS mine
                         FROM students s LEFT JOIN teachers t ON t.id = s.enrolled_by WHERE s.id = ?`, [...mineParams(req.user), req.params.id]);
      // S-12: another class's unnamed placeholder is "not found" for a teacher, as it is absent from their list.
      if (!student || (!isAdmin(req.user) && !student.mine && !student.is_enrolled)) return res.status(404).json({ error: 'Student not found' });
      res.json(shapeFor(req.user, student));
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
      // S-4: a teacher renames only their own students (services/access.js); an admin anyone.
      if (!(await canStudent(req.user, req.params.id))) {
        const [st] = await query('SELECT id FROM students WHERE id = ?', [req.params.id]);
        return st ? res.status(403).json({ error: 'Only an admin can rename a student who is not yours' })
                  : res.status(404).json({ error: 'Student not found' });
      }
      // enrolled_by = the FIRST enroller (a later rename or link never takes it over); a TEACHERS foreign key (D-24):
      // an admin's id never goes there (it credited teacher id 1).
      const r = await query(
        `UPDATE students
         SET name = ?, student_number = ?, enrolled_by = COALESCE(enrolled_by, ?), is_enrolled = 1, updated_at = NOW()
         WHERE id = ?`,
        [name, student_number || null, isAdmin(req.user) ? null : req.user.id, req.params.id]
      );
      if (!r.affectedRows) return res.status(404).json({ error: 'Student not found' });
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
      // S-4: a face added to someone else's student would make the camera recognise the wrong person as them.
      if (!(await canStudent(req.user, req.params.id))) {
        const [st] = await query('SELECT id FROM students WHERE id = ?', [req.params.id]);
        return st ? res.status(403).json({ error: 'That student is not one of yours' })
                  : res.status(404).json({ error: 'Student not found' });
      }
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
      // S1.2 matrix (2026-11-12): AIserver not reachable is a dependency down (503, the dashboard's "offline" state),
      // as in enrollment-status below; it used to fall through to a 500.
      if (e.request) return res.status(503).json({ error: 'Face recognition service offline' });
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
      // S-12: the angles checklist belongs to the enroll-face flow, which is own-students only (S-4).
      if (!(await canStudent(req.user, req.params.id))) {
        const [st] = await query('SELECT id FROM students WHERE id = ?', [req.params.id]);
        return st ? res.status(403).json({ error: 'That student is not one of yours' })
                  : res.status(404).json({ error: 'Student not found' });
      }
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

// S2.3 undo path (admin only): the faces a student is recognised by, without the vectors (S-10), and deleting one
// (e.g. a wrong Unknown naming). The AIserver/worker embedding caches are refreshed after a delete.
router.get(
  '/:id/embeddings',
  requireAuth(['admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const rows = await query(
        'SELECT id, student_id, source_url, angle, created_at FROM face_embeddings WHERE student_id = ? ORDER BY id', [req.params.id]);
      // source_url = the crop the face came from (a relative media path): signed like every crop (R-4) so the admin can
      // see which face they are removing. Anything that is not an image (a clip, an old frame URL) -> null (placeholder).
      for (const r of rows) r.source_url = /\.(jpe?g|png)$/i.test(r.source_url || '') ? cropUrl(r.source_url) : null;
      res.json(rows);
    } catch (e) {
      next(e);
    }
  }
);

router.delete(
  '/:id/embeddings/:embeddingId',
  requireAuth(['admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  param('embeddingId').isInt({ min: 1 }).withMessage('embeddingId must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const r = await query('DELETE FROM face_embeddings WHERE id = ? AND student_id = ?', [req.params.embeddingId, req.params.id]);
      if (!r.affectedRows) return res.status(404).json({ error: 'No such face for that student' });
      await axios.post(`${process.env.AI_SERVER_URL}/api/faces/refresh-cache`, null, {
        headers: { 'x-internal-key': process.env.INTERNAL_API_KEY },
      }).catch(() => {});
      res.json({ success: true, deleted: Number(req.params.embeddingId) });
    } catch (e) {
      next(e);
    }
  }
);

module.exports = router;
