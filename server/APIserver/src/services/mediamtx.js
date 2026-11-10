const axios = require('axios');

// MediaMTX's control API (SAFEWATCH_CAMERA_AGENT.md §6) -- adds/removes a
// path per camera and toggles schedule-scoped recording. This is a purely
// internal channel (never exposed publicly, not even through the Cloudflare
// Tunnel) so a failure here should never block the camera/schedule action
// that triggered it -- log and move on, same resilience pattern already
// used for AIserver's cache-refresh calls (routes/unknowns.js).

const BASE_URL = process.env.MEDIAMTX_API_URL || 'http://localhost:9997';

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
  try {
    const { data } = await axios.get(`${BASE_URL}/v3/config/pathdefaults/get`, { ...authConfig(), timeout: 2000 });
    return { reachable: true, delete_after: data?.recordDeleteAfter ?? null };
  } catch {
    return { reachable: false, delete_after: null };
  }
}

module.exports = { addPath, removePath, setRecording, pathName, pathHealth, recordingRetention };
