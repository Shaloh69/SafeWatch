const router = require('express').Router();
const { withCropUrls } = require('../services/media');
const { backfillAttendance } = require('../services/backfill');
const axios  = require('axios');
const { body, param } = require('express-validator');
const { query } = require('../db');
const realtime = require('../services/realtime');   // S-1 scoped emits
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { isAdmin, canUnknown, canStudent, concurrentSql, concurrentParams } = require('../services/access');   // S-3 / S-4

// GET /api/unknowns?status=pending — teacher sees pending unknowns
router.get('/', requireAuth(['admin', 'teacher']), async (req, res, next) => {
  try {
    const status = req.query.status || 'pending';
    // S-3: a teacher sees unknowns from their own classes, plus ones with no class yet
    // (D-21: production rows still have schedule_id NULL; hiding them would hide everything).
    const teacher = req.user.role === 'teacher';
    // Owner 2026-11-26: the entrance is shared, so also Unknowns seen on a camera while one of THIS teacher's classes
    // was on there (another teacher's class may own the row; either teacher can name their own student).
    const scope = teacher ? ` AND (sc.teacher_id = ? OR ud.schedule_id IS NULL OR ${concurrentSql('ud.camera_id', 'ud.detected_at')})` : '';
    // S6.3b: the replay clip(s) of this walk-by (events written by the offline worker), oldest
    // first. A teacher only gets events inside their own classes (S-3) or seen at a shared camera in their window.
    const evScope = teacher ? ` AND (es.teacher_id = ? OR ${concurrentSql('e.camera_id', 'e.started_at')})` : '';
    // D-27: an Unknown's PPE is checked like anyone's. Report the worst walk-by verdict
    // (NON_COMPLIANT > COMPLIANT > UNKNOWN), with that walk-by's violations.
    const ev = teacher ? [req.user.id, ...concurrentParams(req.user)] : [];   // evScope placeholders, once per subquery
    const params = teacher ? [...ev, ...ev, status, req.user.id, ...concurrentParams(req.user)] : [status];
    const rows = await query(
      `SELECT ud.id, ud.camera_id, ud.schedule_id, ud.clip_url, ud.status, ud.student_id, ud.reviewed_by,
              ud.reviewed_at, ud.detected_at, ud.possible_match_student_id, ud.possible_match_distance,
              ud.face_crop_url, ud.person_crop_url,
              c.name AS camera_name, ps.name AS possible_match_name,
              sc.class_name, su.code AS subject_code,
              (SELECT GROUP_CONCAT(e.id ORDER BY e.started_at) FROM events e
                 JOIN schedules es ON es.id = e.schedule_id
                WHERE e.unknown_detection_id = ud.id${evScope}) AS event_ids,
              (SELECT JSON_OBJECT('status', e.ppe_status, 'violations', e.violations) FROM events e
                 JOIN schedules es ON es.id = e.schedule_id
                WHERE e.unknown_detection_id = ud.id${evScope}
                ORDER BY FIELD(e.ppe_status, 'NON_COMPLIANT', 'COMPLIANT', 'UNKNOWN'), e.started_at
                LIMIT 1) AS ppe
       FROM unknown_detections ud
       JOIN cameras c ON c.id = ud.camera_id
       LEFT JOIN students ps ON ps.id = ud.possible_match_student_id
       LEFT JOIN schedules sc ON sc.id = ud.schedule_id
       LEFT JOIN subjects su ON su.id = sc.subject_id
       WHERE ud.status = ?${scope}
       ORDER BY ud.detected_at DESC`,
      params
    );
    res.json(withCropUrls(rows).map(({ ppe, ...r }) => {
      const p = typeof ppe === 'string' ? JSON.parse(ppe) : ppe;   // null = no processed walk-by yet
      return {
        ...r,
        event_ids: r.event_ids ? String(r.event_ids).split(',').map(Number) : [],
        ppe_status: p?.status ?? null,
        violations: p?.violations ?? null,
      };
    }));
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
      // S-3: only an Unknown from the teacher's own class (or with no class yet, as listed).
      if (!(await canUnknown(req.user, unknown))) return res.status(403).json({ error: 'That unknown is not from one of your classes' });
      // Naming it twice would enroll its faces twice (and re-run the backfill).
      if (unknown.status !== 'pending') return res.status(409).json({ error: `That unknown is already ${unknown.status}` });

      let studentId = existing_student_id;
      if (studentId) {
        const [st] = await query('SELECT id FROM students WHERE id = ?', [studentId]);
        if (!st) return res.status(404).json({ error: 'Student not found' });
        // S-4: linking adds this face to that student, a name overwrites theirs. A teacher may do either only to their
        // own students (services/access.js); confirming the system's own possible match (no rename) is also allowed.
        if (!isAdmin(req.user)) {
          const own = await canStudent(req.user, studentId);
          const suggested = Number(unknown.possible_match_student_id) === Number(studentId);
          if (name ? !own : !(own || suggested)) {
            return res.status(403).json({ error: name ? 'Only an admin can rename a student who is not yours' : 'That student is not one of yours' });
          }
        }
      }

      if (!studentId) {
        // Create new student record
        const result = await query(
          'INSERT INTO students (name, student_number, enrolled_by, is_enrolled, first_seen_camera) VALUES (?, ?, ?, 1, ?)',
          [name, student_number || null, req.user.role === 'teacher' ? req.user.id : null, unknown.camera_id]
        );
        studentId = result.insertId;
      } else if (name) {
        // Re-linking to an existing student WITH a new name/number supplied
        // -- overwrite them.
        await query(
          'UPDATE students SET name = ?, student_number = ?, enrolled_by = COALESCE(enrolled_by, ?), is_enrolled = 1 WHERE id = ?',
          [name, student_number || null, req.user.role === 'teacher' ? req.user.id : null, studentId]
        );
      } else {
        // Confirming a suggested possible match (C1a confidence tier) --
        // existing_student_id with no name/student_number provided. Only
        // mark them enrolled/confirmed; don't overwrite their existing
        // name with `undefined` (mysql2 rejects that as a bind param
        // outright, and even if it didn't, blanking out an already-correct
        // name would be wrong here regardless).
        await query(
          'UPDATE students SET enrolled_by = COALESCE(enrolled_by, ?), is_enrolled = 1 WHERE id = ?',
          [req.user.role === 'teacher' ? req.user.id : null, studentId]
        );
      }

      // Save embedding from the unknown detection directly to DB (already extracted)
      await query(
        'INSERT INTO face_embeddings (student_id, embedding, source_url) VALUES (?, ?, ?)',
        [studentId, unknown.embedding, unknown.clip_url]
      );
      // D-23: also every other kept sighting (best K by face quality, worker-written), so the student is recognised
      // next time from another angle. Rows from before the column have samples NULL: the main embedding only.
      let samples = [];
      try { samples = typeof unknown.samples === 'string' ? JSON.parse(unknown.samples) : (unknown.samples || []); } catch { samples = []; }
      const main = typeof unknown.embedding === 'string' ? unknown.embedding : JSON.stringify(unknown.embedding);
      for (const smp of samples) {
        if (!Array.isArray(smp?.embedding) || smp.embedding.length !== 512) continue;
        const e = JSON.stringify(smp.embedding);
        if (e === main) continue;                       // the first sighting is already enrolled above
        await query('INSERT INTO face_embeddings (student_id, embedding, source_url) VALUES (?, ?, ?)',
          [studentId, e, smp.face_crop_url || unknown.clip_url]);
      }

      // Refresh AIserver embedding cache
      await axios.post(`${process.env.AI_SERVER_URL}/api/faces/refresh-cache`, null, {
        headers: { 'x-internal-key': process.env.INTERNAL_API_KEY },
      }).catch(() => {});

      // R-12: that class's walk-bys of this Unknown become the student's attendance (worker rules, one transaction).
      // Before the status change: if it fails the Unknown stays pending and naming can be retried (idempotent).
      const backfill = await backfillAttendance(unknown.id, studentId, req.user.role === 'teacher' ? req.user.id : null);
      if (backfill.created) {
        const [st] = await query('SELECT name FROM students WHERE id = ?', [studentId]);
        for (const r of backfill.rows) {
          realtime.emit('attendance:marked', { attendance_log_id: r.id, student_id: studentId, student_name: st?.name,
            schedule_id: r.schedule_id, source: 'camera', ppe_status: r.ppe_status, backfilled: true }, { scheduleId: r.schedule_id });
        }
      }

      // Mark unknown as enrolled
      // D-24: reviewed_by is a TEACHERS foreign key; an admin's id goes in reviewed_by_admin.
      const admin = isAdmin(req.user);
      await query(
        `UPDATE unknown_detections
         SET status = 'enrolled', student_id = ?, reviewed_by = ?, reviewed_by_admin = ?, reviewed_at = NOW()
         WHERE id = ?`,
        [studentId, admin ? null : req.user.id, admin ? req.user.id : null, req.params.id]
      );

      // Notify connected clients via Socket.IO
      realtime.emit('unknown:enrolled', { unknown_id: parseInt(req.params.id), student_id: studentId, name }, { unknownId: Number(req.params.id) });

      res.json({ success: true, student_id: studentId, attendance_backfilled: backfill.created, attendance_linked: backfill.linked });
    } catch (e) {
      next(e);
    }
  }
);

// POST /api/unknowns/:id/dismiss
// POST /api/unknowns/:id/dismiss — ADMIN only (R-20: a teacher files POST /api/requests
// {type:'dismiss_unknown'} and the admin approves it).
router.post(
  '/:id/dismiss',
  requireAuth(['admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const r = await query(
        `UPDATE unknown_detections SET status = 'dismissed', reviewed_by_admin = ?, reviewed_at = NOW() WHERE id = ? AND status = 'pending'`,
        [req.user.id, req.params.id]
      );
      if (!r.affectedRows) return res.status(404).json({ error: 'No pending unknown with that id' });
      realtime.emit('unknown:enrolled', { unknown_id: parseInt(req.params.id), status: 'dismissed' }, { unknownId: Number(req.params.id) });
      res.json({ success: true });
    } catch (e) {
      next(e);
    }
  }
);

// POST /api/unknowns/:id/instructor — R-22: the person walking past was an instructor, not a
// student (Figma's MY STUDENT / NOT MY STUDENT / INSTRUCTOR choice). No student row is created.
router.post(
  '/:id/instructor',
  requireAuth(['teacher', 'admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const admin = isAdmin(req.user);
      const [row] = await query('SELECT id, schedule_id, camera_id, detected_at FROM unknown_detections WHERE id = ?', [req.params.id]);
      if (row && !(await canUnknown(req.user, row))) {
        return res.status(403).json({ error: 'That unknown is not from one of your classes' });
      }
      const r = await query(
        `UPDATE unknown_detections SET status = 'instructor', reviewed_by = ?, reviewed_by_admin = ?, reviewed_at = NOW()
         WHERE id = ? AND status = 'pending'`,
        [admin ? null : req.user.id, admin ? req.user.id : null, req.params.id]
      );
      if (!r.affectedRows) return res.status(404).json({ error: 'No pending unknown with that id' });
      realtime.emit('unknown:enrolled', { unknown_id: parseInt(req.params.id), status: 'instructor' }, { unknownId: Number(req.params.id) });
      res.json({ success: true });
    } catch (e) {
      next(e);
    }
  }
);

module.exports = router;
