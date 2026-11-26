// Semesters (R-2, owner 2026-11-26): the admin sets each semester's dates in Settings (two per school year: 1st
// August-December, 2nd January-May); a repeating schedule can run "until the end of the semester".
//   GET    /api/semesters        admin + teacher (read: the schedule form needs it)
//   POST   /api/semesters        admin {name, start_date, end_date}
//   PATCH  /api/semesters/:id    admin, same fields
//   DELETE /api/semesters/:id    admin (classes already created are not touched)
// Two semesters may not overlap: "the semester of a date" must have one answer.
const router = require('express').Router();
const { body, param } = require('express-validator');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');

const fields = [
  body('name').trim().notEmpty().isLength({ max: 60 }).withMessage('name is required (max 60)'),
  body('start_date').isISO8601({ strict: true }).withMessage('start_date must be YYYY-MM-DD'),
  body('end_date').isISO8601({ strict: true }).withMessage('end_date must be YYYY-MM-DD'),
];
// mysql2 returns DATE as a Date at UTC midnight (pool timezone '+00:00'); request bodies send 'YYYY-MM-DD' strings
const day = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

async function problem(start, end, exceptId) {
  if (end <= start) return 'end_date must be after start_date';
  const [clash] = await query(
    `SELECT id, name FROM semesters WHERE start_date <= ? AND end_date >= ?${exceptId ? ' AND id <> ?' : ''} LIMIT 1`,
    exceptId ? [end, start, exceptId] : [end, start]);
  return clash ? `Overlaps with "${clash.name}"` : null;
}

router.get('/', requireAuth(['admin', 'teacher']), async (_req, res, next) => {
  try {
    const rows = await query('SELECT id, name, start_date, end_date FROM semesters ORDER BY start_date');
    res.json(rows.map((r) => ({ ...r, start_date: day(r.start_date), end_date: day(r.end_date) })));
  } catch (e) { next(e); }
});

router.post('/', requireAuth(['admin']), ...fields, validate, async (req, res, next) => {
  try {
    const { name, start_date, end_date } = req.body;
    const why = await problem(day(start_date), day(end_date));
    if (why) return res.status(why.startsWith('Overlaps') ? 409 : 400).json({ error: why });
    const r = await query('INSERT INTO semesters (name, start_date, end_date) VALUES (?, ?, ?)', [name, day(start_date), day(end_date)]);
    res.status(201).json({ id: r.insertId });
  } catch (e) { next(e); }
});

router.patch('/:id', requireAuth(['admin']), param('id').isInt({ min: 1 }), ...fields, validate, async (req, res, next) => {
  try {
    const { name, start_date, end_date } = req.body;
    const [row] = await query('SELECT id FROM semesters WHERE id = ?', [req.params.id]);
    if (!row) return res.status(404).json({ error: 'Semester not found' });
    const why = await problem(day(start_date), day(end_date), Number(req.params.id));
    if (why) return res.status(why.startsWith('Overlaps') ? 409 : 400).json({ error: why });
    await query('UPDATE semesters SET name = ?, start_date = ?, end_date = ? WHERE id = ?', [name, day(start_date), day(end_date), req.params.id]);
    res.json({ success: true });
  } catch (e) { next(e); }
});

router.delete('/:id', requireAuth(['admin']), param('id').isInt({ min: 1 }), validate, async (req, res, next) => {
  try {
    const r = await query('DELETE FROM semesters WHERE id = ?', [req.params.id]);
    if (!r.affectedRows) return res.status(404).json({ error: 'Semester not found' });
    res.json({ success: true });
  } catch (e) { next(e); }
});

module.exports = router;
