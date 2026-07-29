const router  = require('express').Router();
const axios   = require('axios');
const multer  = require('multer');
const { query } = require('../db');
const { requireAuth } = require('../middleware/auth');

const upload = multer({ storage: multer.memoryStorage() });

// GET /api/students — all students
router.get('/', requireAuth(['admin', 'teacher']), async (req, res) => {
  try {
    const rows = await query(
      `SELECT s.*, t.name AS enrolled_by_name
       FROM students s
       LEFT JOIN teachers t ON t.id = s.enrolled_by
       ORDER BY s.name`
    );
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/students/:id
router.get('/:id', requireAuth(['admin', 'teacher']), async (req, res) => {
  try {
    const [student] = await query('SELECT * FROM students WHERE id = ?', [req.params.id]);
    if (!student) return res.status(404).json({ error: 'Student not found' });
    res.json(student);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/students — admin creates a placeholder student (name = 'Unknown')
router.post('/', requireAuth(['admin']), async (req, res) => {
  try {
    const { name = 'Unknown', student_number } = req.body;
    const result = await query(
      'INSERT INTO students (name, student_number) VALUES (?, ?)',
      [name, student_number || null]
    );
    res.status(201).json({ id: result.insertId, name, student_number });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// PATCH /api/students/:id/name — teacher names an unknown student
router.patch('/:id/name', requireAuth(['teacher', 'admin']), async (req, res) => {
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
    res.status(500).json({ error: e.message });
  }
});

// POST /api/students/:id/enroll-face — teacher uploads a face image for enrollment
router.post('/:id/enroll-face', requireAuth(['teacher', 'admin']), upload.single('image'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No image uploaded' });

    const form = new FormData();
    form.append('student_id', req.params.id);
    form.append('image', new Blob([req.file.buffer], { type: 'image/jpeg' }), 'face.jpg');

    const aiRes = await axios.post(`${process.env.AI_SERVER_URL}/api/faces/enroll`, form, {
      headers: { 'x-internal-key': process.env.INTERNAL_API_KEY },
    });
    res.json(aiRes.data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
