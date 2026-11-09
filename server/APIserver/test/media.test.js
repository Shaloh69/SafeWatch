// S2 R-25 / R-4: worker crops live on private local disk (CLIPS_DIR) as relative paths. The API hands out
// short-lived signed URLs for them; legacy https (Supabase) and dashboard-public (/fixtures/...) URLs pass through.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret';
process.env.CLIPS_DIR = path.join(__dirname, 'tmp-clips');
const media = require('../src/services/media');

test('pass-through for https and dashboard-public paths, null stays null', () => {
  assert.equal(media.cropUrl(null), null);
  assert.equal(media.cropUrl('https://x.supabase.co/a.jpg'), 'https://x.supabase.co/a.jpg');
  assert.equal(media.cropUrl('/fixtures/face-1.png'), '/fixtures/face-1.png');
});

test('a relative worker path becomes a signed /api/media/crop URL that resolves back inside CLIPS_DIR', () => {
  const u = media.cropUrl('events/camera_2/2026-10-01/x_face.jpg');
  assert.match(u, /^\/api\/media\/crop\/[\w-]+\.[\w-]+\.[\w-]+$/);
  const abs = media.resolveCropToken(u.split('/').pop());
  assert.equal(abs, path.join(process.env.CLIPS_DIR, 'events', 'camera_2', '2026-10-01', 'x_face.jpg'));
});

test('tampered, foreign-key and traversal tokens are refused', () => {
  const tok = media.cropUrl('events/a_face.jpg').split('/').pop();
  assert.throws(() => media.resolveCropToken(tok.slice(0, -2) + 'xx'), /invalid/i);
  const jwt = require('jsonwebtoken');
  assert.throws(() => media.resolveCropToken(jwt.sign({ c: 'events/a_face.jpg' }, process.env.JWT_SECRET)), /invalid/i);
  const bad = media.cropUrl('../../secrets/prod-admin.txt').split('/').pop();
  assert.throws(() => media.resolveCropToken(bad), /outside|type/i);
  const notImg = media.cropUrl('events/a.json').split('/').pop();
  assert.throws(() => media.resolveCropToken(notImg), /type/i);
});
