const router = require('express').Router();
const { body, param } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { isAdmin, canSchedule } = require('../services/access');   // S-3
const roster = require('../services/roster');                      // R-1 / D-6
const repeat = require('../services/repeat');                      // R-2 (ruled 2026-11-26)

// GET /api/schedules — admin sees all, teacher sees only their own
router.get('/', requireAuth(['admin', 'teacher']), async (req, res, next) => {
  try {
    let sql = `
      SELECT sc.*, t.name AS teacher_name,
             su.code AS subject_code, su.title AS subject_title, su.edp_code,
             d.id AS department_id, d.name AS department_name
      FROM schedules sc
      JOIN teachers t ON t.id = sc.teacher_id
      LEFT JOIN subjects su   ON su.id = sc.subject_id       -- R-22
      LEFT JOIN departments d ON d.id  = su.department_id
      WHERE 1=1`;
    const params = [];

    if (req.user.role === 'teacher') {
      sql += ' AND sc.teacher_id = ?';
      params.push(req.user.id);
    }
    sql += ' ORDER BY sc.session_date DESC, sc.start_time';

    res.json(await query(sql, params));
  } catch (e) {
    next(e);
  }
});

// GET /api/schedules/:id
router.get(
  '/:id',
  requireAuth(['admin', 'teacher']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const [row] = await query('SELECT * FROM schedules WHERE id = ?', [req.params.id]);
      if (!row) return res.status(404).json({ error: 'Schedule not found' });
      // S-3: a teacher reads only the classes they teach (the list is scoped the same way).
      if (!isAdmin(req.user) && row.teacher_id !== req.user.id) return res.status(403).json({ error: 'Not one of your classes' });
      res.json(row);
    } catch (e) {
      next(e);
    }
  }
);

// GET /api/schedules/:id/students — the class list (R-1): admin, or the teacher of that class. Names only (no faces).
router.get(
  '/:id/students',
  requireAuth(['admin', 'teacher']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      const [row] = await query('SELECT id FROM schedules WHERE id = ?', [req.params.id]);
      if (!row) return res.status(404).json({ error: 'Schedule not found' });
      if (!(await canSchedule(req.user, req.params.id))) return res.status(403).json({ error: 'Not one of your classes' });
      res.json(await roster.list(req.params.id));
    } catch (e) {
      next(e);
    }
  }
);

// PUT /api/schedules/:id/students — admin sets the class list {student_ids, apply_to_later?}. apply_to_later also sets
// it on this class's later sessions (same teacher + class name + subject). Named students only; [] clears it.
router.put(
  '/:id/students',
  requireAuth(['admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  body('student_ids').isArray({ max: 1000 }).withMessage('student_ids must be an array of student ids (at most 1000)'),
  body('student_ids.*').isInt({ min: 1 }).withMessage('student_ids must contain only positive integers'),
  body('apply_to_later').optional().isBoolean({ strict: true }).withMessage('apply_to_later must be true or false'),
  validate,
  async (req, res, next) => {
    try {
      const [row] = await query('SELECT id FROM schedules WHERE id = ?', [req.params.id]);
      if (!row) return res.status(404).json({ error: 'Schedule not found' });
      const ids = [...new Set(req.body.student_ids.map(Number))];
      const bad = await roster.notRosterable(ids);
      if (bad.length) return res.status(400).json({ error: 'Only named students can be on a class list', student_ids: bad });
      const sessions = [row.id, ...(req.body.apply_to_later ? await roster.laterSessions(row.id) : [])];
      await roster.replace(sessions, ids, req.user.id);
      res.json({ success: true, count: ids.length, sessions: sessions.length, schedule_ids: sessions });
    } catch (e) {
      next(e);
    }
  }
);

// POST /api/schedules — admin only
router.post(
  '/',
  requireAuth(['admin']),
  body('teacher_id').isInt({ min: 1 }).withMessage('teacher_id must be a positive integer'),
  body('class_name').trim().notEmpty().withMessage('class_name is required'),
  body('session_date').isISO8601().withMessage('session_date must be a valid date (YYYY-MM-DD)'),
  body('start_time').matches(/^\d{2}:\d{2}(:\d{2})?$/).withMessage('start_time must be HH:MM(:SS)'),
  body('end_time').matches(/^\d{2}:\d{2}(:\d{2})?$/).withMessage('end_time must be HH:MM(:SS)'),
  body('camera_ids').isArray({ min: 1 }).withMessage('camera_ids must be a non-empty array'),
  body('camera_ids.*').isInt({ min: 1 }).withMessage('camera_ids must contain only positive integers'),
  body('subject_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('subject_id must be a positive integer'),
  // R-2 (owner 2026-11-26): {days: [0-6], until: 'YYYY-MM-DD'} or {days, until_semester: true}; one class per date
  body('repeat').optional({ values: 'null' }).isObject().withMessage('repeat must be an object'),
  body('repeat.days').if(body('repeat').exists({ values: 'null' })).isArray({ min: 1, max: 7 }).withMessage('repeat.days must list 1-7 weekdays'),
  body('repeat.until').optional({ values: 'null' }).isISO8601({ strict: true }).withMessage('repeat.until must be YYYY-MM-DD'),
  body('repeat.until_semester').optional().isBoolean({ strict: true }).withMessage('repeat.until_semester must be true or false'),
  validate,
  async (req, res, next) => {
    try {
      const { teacher_id, class_name, session_date, start_time, end_time, camera_ids } = req.body;
      const subject_id = req.body.subject_id ?? null;
      if (subject_id) {
        const [su] = await query('SELECT id FROM subjects WHERE id = ?', [subject_id]);
        if (!su) return res.status(400).json({ error: 'Unknown subject' });
      }

      const insert = async (date) => {
        const result = await query(
          `INSERT INTO schedules (teacher_id, subject_id, class_name, session_date, start_time, end_time, camera_ids, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [teacher_id, subject_id, class_name, date, start_time, end_time, JSON.stringify(camera_ids), req.user.id]
        );
        // R-1: a new session of an existing class starts with that class's latest list (the admin can change it).
        return { id: result.insertId, roster_copied_from: await roster.copyFromEarlier(result.insertId) };
      };

      const rep = req.body.repeat;
      if (!rep) {
        const clash = await clashOf(teacher_id, session_date, start_time, end_time, camera_ids);
        if (clash) return res.status(409).json({ error: `Overlaps with "${clash.class_name}" (id ${clash.id}) of the same instructor on a shared camera` });
        const one = await insert(session_date);
        return res.status(201).json({ id: one.id, roster_copied_from: one.roster_copied_from });
      }

      // ---- R-2 repeat: the ticked weekdays from session_date up to `until` or the end of its semester
      let until = rep.until;
      if (rep.until_semester) {
        const sems = (await query('SELECT id, name, start_date, end_date FROM semesters ORDER BY start_date'))
          .map((r) => ({ ...r, start_date: isoDay(r.start_date), end_date: isoDay(r.end_date) }));
        const sem = repeat.semesterOf(session_date, sems);
        if (!sem) return res.status(400).json({ error: `No semester covers ${session_date}. Set the semesters in Settings first.` });
        until = sem.end_date;
      }
      if (!until) return res.status(400).json({ error: 'repeat needs an end date (until) or until_semester' });
      let dates;
      try { dates = repeat.expand(session_date, until, rep.days); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); throw e; }
      if (!dates.length) return res.status(400).json({ error: `None of the ticked days falls between ${session_date} and ${until}` });

      const created = [], skipped = [];
      for (const date of dates) {   // in date order, so each session copies the list of the one before
        const clash = await clashOf(teacher_id, date, start_time, end_time, camera_ids);
        if (clash) { skipped.push({ date, reason: `overlaps "${clash.class_name}" of the same instructor on a shared camera` }); continue; }
        const one = await insert(date);
        created.push({ id: one.id, date });
      }
      if (!created.length) return res.status(409).json({ error: 'Every date overlaps another class of the same instructor on a shared camera', skipped });
      res.status(201).json({ id: created[0].id, created, skipped, until });
    } catch (e) {
      next(e);
    }
  }
);

// mysql2 returns DATE as a Date at UTC midnight (pool timezone '+00:00')
const isoDay = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

// A clash = the SAME instructor's class on a shared camera at an overlapping time. Owner 2026-11-26: the entrance is
// shared, so classes of DIFFERENT instructors may run on one camera at the same time; the worker then puts each walk-by
// in the right running class (roster first, else the class that started most recently: app/worker/windows.py), and
// every teacher whose class was on there may see and name the Unknowns from that time (services/access.js).
async function clashOf(teacherId, date, start, end, cameraIds) {
  const [row] = await query(
    `SELECT id, class_name FROM schedules
     WHERE teacher_id = ? AND session_date = ? AND start_time < ? AND end_time > ? AND JSON_OVERLAPS(camera_ids, CAST(? AS JSON))
     LIMIT 1`,
    [teacherId, date, end, start, JSON.stringify(cameraIds)]);
  return row || null;
}

// DELETE /api/schedules/:id — admin only
router.delete(
  '/:id',
  requireAuth(['admin']),
  param('id').isInt({ min: 1 }).withMessage('id must be a positive integer'),
  validate,
  async (req, res, next) => {
    try {
      await query('DELETE FROM schedules WHERE id = ?', [req.params.id]);
      res.json({ success: true });
    } catch (e) {
      next(e);
    }
  }
);

module.exports = router;
