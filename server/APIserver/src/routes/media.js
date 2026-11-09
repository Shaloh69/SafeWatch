/**
 * Private media (S2 R-25, R-4). GET /api/media/crop/:token → a worker-written face / person crop from CLIPS_DIR.
 * Token only (an <img> cannot send an Authorization header); tokens come from services/media.cropUrl, which every
 * route that returns crops applies, so only someone who could already see the row gets a working URL (S-3 scope
 * is enforced where the row is listed). Nothing here is listable.
 */
const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const { resolveCropToken, IMAGE_TYPES } = require('../services/media');

router.get('/crop/:token', (req, res) => {
  let abs;
  try { abs = resolveCropToken(req.params.token); } catch (e) {
    return res.status(/invalid/.test(e.message) ? 401 : 404).json({ error: /invalid/.test(e.message) ? 'Invalid or expired media token' : 'Not found' });
  }
  if (!fs.existsSync(abs)) return res.status(404).json({ error: 'Crop file missing' });
  res.set('Cache-Control', 'private, max-age=3600');
  res.sendFile(abs, { headers: { 'Content-Type': IMAGE_TYPES[path.extname(abs).toLowerCase()] } });
});

module.exports = router;
