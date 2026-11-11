const crypto = require('crypto');
const router = require('express').Router();
const { query } = require('../db');
const realtime = require('../services/realtime');   // S-1 scoped emits

// Events AIserver is allowed to push through this bridge — anything else is rejected.
// R-9 (user, 2026-10-19): 'safety:unsupervised_alert' (outside-class violations) is retired: detection runs only
// inside class windows, so the relay refuses it (400) and no dashboard can toast it again.
const ALLOWED_EVENTS = new Set(['unknown:detected', 'attendance:marked']);

// Shared-secret auth, not JWT: the caller is AIserver itself (a server), not a
// logged-in dashboard user. Same INTERNAL_API_KEY used for fix 2.5's AIserver
// endpoint auth — one shared secret for all internal machine-to-machine calls,
// not a second mechanism invented for this route specifically.
// S-8: constant-time compare on fixed-length digests (timingSafeEqual needs equal lengths; any key length is a 401).
const digest = (v) => crypto.createHash('sha256').update(String(v)).digest();
function requireInternalKey(req, res, next) {
  const key = req.headers['x-internal-key'];
  const expected = process.env.INTERNAL_API_KEY;
  if (!key || !expected || !crypto.timingSafeEqual(digest(key), digest(expected))) {
    return res.status(401).json({ error: 'Invalid or missing internal key' });
  }
  next();
}

// POST /api/internal/events — the only bridge between AIserver's DB writes and
// APIserver's Socket.IO. AIserver has no Socket.IO of its own (Documentation.md
// §4.2); after it commits an unknown-detection or attendance row, it calls this
// route so realtime.emit(...) reaches the dashboards allowed to see it (S-1) in real time.
router.post('/events', requireInternalKey, async (req, res, next) => {
  try {
    const { event, payload } = req.body || {};
    if (!ALLOWED_EVENTS.has(event)) {
      return res.status(400).json({ error: `Unknown event: ${event}` });
    }

    let emitPayload = payload;
    const enrichWithStudentName = event === 'attendance:marked';
    if (enrichWithStudentName && payload?.student_id) {
      const [student] = await query('SELECT name FROM students WHERE id = ?', [payload.student_id]);
      emitPayload = { ...payload, student_name: student?.name ?? null };
    }

    realtime.emit(event, emitPayload, payload?.schedule_id ? { scheduleId: payload.schedule_id }
      : payload?.unknown_detection_id ? { unknownId: payload.unknown_detection_id } : {});
    res.json({ success: true });
  } catch (e) {
    next(e);
  }
});

router.ALLOWED_EVENTS = ALLOWED_EVENTS;   // read by test/retiredAlerts.test.js
module.exports = router;
