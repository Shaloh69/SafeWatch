// D-18 (S3.7): per-camera entrance region, the same shape the offline worker reads (AIserver
// app/worker/region.py): a polygon in NORMALISED frame coordinates (0..1, x right, y down), >= 3 and <= 64
// [x, y] points, marking the floor inside the room. The worker counts a person track as a walk-by only if its
// foot point enters it. null / '' = no region (every track counts). Throws on anything else.
const MAX_POINTS = 64;

function parseRegion(value) {
  if (value === null || value === undefined || value === '') return null;
  let v = value;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { throw new Error('entrance_region is not JSON'); }
  }
  if (!Array.isArray(v) || v.length < 3 || v.length > MAX_POINTS) {
    throw new Error(`entrance_region must be a list of 3..${MAX_POINTS} [x, y] points`);
  }
  return v.map((p) => {
    if (!Array.isArray(p) || p.length !== 2 || !p.every((c) => typeof c === 'number' && Number.isFinite(c))) {
      throw new Error('entrance_region points must be [x, y] numbers');
    }
    if (p.some((c) => c < 0 || c > 1)) throw new Error('entrance_region coordinates are normalised: 0..1');
    return [p[0], p[1]];
  });
}

module.exports = { parseRegion, MAX_POINTS };
