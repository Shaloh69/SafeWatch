const axios = require('axios');

// MediaMTX's control API (SAFEWATCH_CAMERA_AGENT.md §6) -- adds/removes a
// path per camera and toggles schedule-scoped recording. This is a purely
// internal channel (never exposed publicly, not even through the Cloudflare
// Tunnel) so a failure here should never block the camera/schedule action
// that triggered it -- log and move on, same resilience pattern already
// used for AIserver's cache-refresh calls (routes/unknowns.js).

// Which recorder this API may drive. No default any more: on the server PC the old `http://localhost:9997` default
// (and a dev .env copying it) was the PRODUCTION MediaMTX, which the DEV API then switched on and off from fixture
// schedules (found 2026-11-12, S3 session 10). Unset = no recorder (health says "Recorder unreachable").
const BASE_URL = (process.env.MEDIAMTX_API_URL || '').replace(/\/+$/, '');
// MEDIAMTX_RECORD_ROOT = the folder this environment's recordings belong in. When set, the API drives (and reads) a
// recorder only if that recorder's pathDefaults.recordPath lies under it, so a dev API cannot steer production's
// recorder (or the reverse) through a copied URL. A dev database (DB_NAME ending in _dev) must declare it.
const RECORD_ROOT = process.env.MEDIAMTX_RECORD_ROOT || '';
const DEV_DB = /_dev$/.test(process.env.DB_NAME || '');
const VERDICT_TTL_MS = 5 * 60_000;
let verdict = null; let verdictAt = 0; let lastWhy = null;
const normPath = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** May this API use the configured recorder? { ok, why?, transient? }. Cached for 5 min; never throws. */
async function owned() {
  if (!BASE_URL) return { ok: false, why: 'MEDIAMTX_API_URL is not set (no recorder)' };
  if (!RECORD_ROOT) {
    return DEV_DB ? { ok: false, why: `a dev database (${process.env.DB_NAME}) drives a recorder only with MEDIAMTX_RECORD_ROOT set` }
                  : { ok: true };
  }
  if (verdict && Date.now() - verdictAt < VERDICT_TTL_MS) return verdict;
  try {
    const { data } = await axios.get(`${BASE_URL}/v3/config/pathdefaults/get`, { ...authConfig(), timeout: 2000 });
    const rp = normPath(data?.recordPath);
    verdict = rp.startsWith(`${normPath(RECORD_ROOT)}/`)
      ? { ok: true }
      : { ok: false, why: `MediaMTX at ${BASE_URL} records into ${data?.recordPath || '(nothing)'}, not under MEDIAMTX_RECORD_ROOT=${RECORD_ROOT}: not this environment's recorder` };
    verdictAt = Date.now();
    return verdict;
  } catch (e) {
    return { ok: false, why: `MediaMTX at ${BASE_URL} unreachable (${e.message})`, transient: true };
  }
}

// A refusal is logged once per distinct reason (the scheduler asks every minute).
function refuse(o, what) {
  if (o.why !== lastWhy) { console.error(`mediamtx: not driving the recorder (${what}): ${o.why}`); lastWhy = o.why; }
  return false;
}

function authConfig() {
  // Only needed on platforms where MediaMTX's localhost-only auth bypass
  // doesn't apply (Docker Desktop bridge networking on Windows/Mac -- see
  // media-server/docker-compose.yml). Unset on the real deployment target.
  if (process.env.MEDIAMTX_API_USER) {
    return { auth: { username: process.env.MEDIAMTX_API_USER, password: process.env.MEDIAMTX_API_PASSWORD || '' } };
  }
  return {};
}

function pathName(cameraId) {
  return `camera_${cameraId}`;
}

async function addPath(cameraId) {
  const o = await owned();
  if (!o.ok) return refuse(o, `add ${pathName(cameraId)}`);
  try {
    await axios.post(
      `${BASE_URL}/v3/config/paths/add/${pathName(cameraId)}`,
      {
        source: 'publisher',
        // recordPath/recordFormat/recordDeleteAfter come from mediamtx.yml's
        // pathDefaults -- only the on/off state varies per camera, and that's
        // owned by recordingScheduler.js from here on.
        record: false,
      },
      authConfig(),
    );
  } catch (e) {
    console.warn(`mediamtx.addPath(${cameraId}) failed: ${e.message}`);
  }
}

async function removePath(cameraId) {
  const o = await owned();
  if (!o.ok) return refuse(o, `remove ${pathName(cameraId)}`);
  try {
    await axios.delete(`${BASE_URL}/v3/config/paths/delete/${pathName(cameraId)}`, authConfig());
  } catch (e) {
    // 404 just means the path was never registered (e.g. MediaMTX was down
    // when the camera was created) -- not worth warning about.
    if (e.response?.status !== 404) {
      console.warn(`mediamtx.removePath(${cameraId}) failed: ${e.message}`);
    }
  }
}

/** Returns true only when MediaMTX accepted the change (the scheduler retries otherwise). A path that
 *  was never registered (MediaMTX down when the camera was added) is added, then patched once more. */
async function setRecording(cameraId, enabled, retried = false) {
  const o = await owned();
  if (!o.ok) return refuse(o, `record=${enabled} for ${pathName(cameraId)}`);
  try {
    await axios.patch(
      `${BASE_URL}/v3/config/paths/patch/${pathName(cameraId)}`,
      { record: enabled },
      { timeout: 5000, ...authConfig() },
    );
    return true;
  } catch (e) {
    if (e.response?.status === 404 && !retried) { await addPath(cameraId); return setRecording(cameraId, enabled, true); }
    console.warn(`mediamtx.setRecording(${cameraId}, ${enabled}) failed: ${e.message}`);
    return false;
  }
}

// Camera health (S6.4): is the recorder reachable, is the Pi publishing this path, and when did
// the newest recording segment start. Read-only, 2 s budget; never throws.
async function pathHealth(cameraId) {
  const name = pathName(cameraId);
  const cfg = { ...authConfig(), timeout: 2000 };
  if (!(await owned()).ok) return { reachable: false, publishing: null, last_segment_at: null };  // never another env's state
  try {
    const { data: p } = await axios.get(`${BASE_URL}/v3/paths/get/${name}`, cfg).catch((e) => {
      if (e.response?.status === 404) return { data: null }; // path not registered / nobody publishing
      throw e;
    });
    let lastSegment = null;
    try {
      const { data: r } = await axios.get(`${BASE_URL}/v3/recordings/get/${name}`, cfg);
      lastSegment = (r.segments || []).map((s) => s.start).sort().pop() || null;
    } catch { /* no recordings yet */ }
    return { reachable: true, publishing: !!p?.ready, last_segment_at: lastSegment };
  } catch {
    return { reachable: false, publishing: null, last_segment_at: null };
  }
}

// R-5 retention as MediaMTX actually enforces it (pathDefaults.recordDeleteAfter, e.g. "7d"), for Settings (§3.10).
async function recordingRetention() {
  if (!(await owned()).ok) return { reachable: false, delete_after: null };
  try {
    const { data } = await axios.get(`${BASE_URL}/v3/config/pathdefaults/get`, { ...authConfig(), timeout: 2000 });
    return { reachable: true, delete_after: data?.recordDeleteAfter ?? null };
  } catch {
    return { reachable: false, delete_after: null };
  }
}

module.exports = { addPath, removePath, setRecording, pathName, pathHealth, recordingRetention, owned };
