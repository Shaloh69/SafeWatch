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

async function setRecording(cameraId, enabled) {
  try {
    await axios.patch(
      `${BASE_URL}/v3/config/paths/patch/${pathName(cameraId)}`,
      { record: enabled },
      authConfig(),
    );
  } catch (e) {
    console.warn(`mediamtx.setRecording(${cameraId}, ${enabled}) failed: ${e.message}`);
  }
}

module.exports = { addPath, removePath, setRecording, pathName };
