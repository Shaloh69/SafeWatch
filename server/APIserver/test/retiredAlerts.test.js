// R-9 (user, 2026-10-19): detection runs only inside class windows; unsupervised (outside-class) alerts are retired.
// The machine-to-machine relay must refuse the old event, so nothing can toast "Unsupervised PPE violation" again.
// The unsupervised_alerts TABLE stays for history (admin-only GET /api/alerts, checked live in tests/e2e).
const test = require('node:test');
const assert = require('node:assert/strict');
const internal = require('../src/routes/internal');

test('the relay no longer accepts safety:unsupervised_alert (R-9)', () => {
  assert.equal(internal.ALLOWED_EVENTS.has('safety:unsupervised_alert'), false);
});

test('the in-class events still pass the relay', () => {
  for (const e of ['unknown:detected', 'attendance:marked']) assert.equal(internal.ALLOWED_EVENTS.has(e), true, e);
});
