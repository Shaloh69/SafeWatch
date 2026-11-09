// S2 R-25 (media on the server PC's disk) + R-4 (signed URLs, never public buckets).
// The offline worker writes face / person crops under CLIPS_DIR and stores RELATIVE paths
// (events/camera_<id>/<day>/<seg>_<tag>_face.jpg). An <img> cannot send an Authorization header, so routes that
// return crops rewrite those paths into short-lived signed URLs: /api/media/crop/<token>. The token carries the
// path and is signed with a DERIVED key (a crop token never verifies as a login or clip token, and vice versa).
// Pass-through: legacy https URLs (Supabase, the old AIserver path) and dashboard-public paths (/fixtures/...).
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const CLIPS_DIR = path.resolve(process.env.CLIPS_DIR || path.join(__dirname, '..', '..', '..', 'data', 'clips'));
const CROP_TOKEN_TTL_S = 3600;   // long enough to keep a page open; short enough that a leaked URL dies
const IMAGE_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };
const cropKey = () => crypto.createHmac('sha256', process.env.JWT_SECRET).update('safewatch:crop-token:v1').digest();

/** Absolute path of `rel` if it stays inside CLIPS_DIR, else null. */
function insideClips(rel) {
  if (!rel) return null;
  const abs = path.resolve(CLIPS_DIR, rel);
  return abs.startsWith(CLIPS_DIR + path.sep) ? abs : null;
}

/** Stored crop value → what a browser can load. */
function cropUrl(stored) {
  if (!stored) return null;
  if (/^https?:\/\//i.test(stored) || stored.startsWith('/')) return stored;
  return `/api/media/crop/${jwt.sign({ c: stored }, cropKey(), { expiresIn: CROP_TOKEN_TTL_S })}`;
}

/** Token → absolute image path. Throws on a bad/expired token, a path outside CLIPS_DIR or a non-image. */
function resolveCropToken(token) {
  let claims;
  try { claims = jwt.verify(token, cropKey()); } catch { throw new Error('invalid or expired crop token'); }
  const abs = insideClips(claims.c);
  if (!abs) throw new Error('path outside the media folder');
  if (!IMAGE_TYPES[path.extname(abs).toLowerCase()]) throw new Error('not an image type');
  return abs;
}

/** Rewrite the named crop fields of each row in place (rows from SQL); returns the rows. */
function withCropUrls(rows, fields = ['face_crop_url', 'person_crop_url']) {
  for (const r of rows) for (const f of fields) if (f in r) r[f] = cropUrl(r[f]);
  return rows;
}

module.exports = { CLIPS_DIR, CROP_TOKEN_TTL_S, IMAGE_TYPES, insideClips, cropUrl, resolveCropToken, withCropUrls };
