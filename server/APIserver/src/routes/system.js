// Spec §3.10 Settings: the detection values the offline worker ACTUALLY runs with, plus the retention policy, read-only.
// Thresholds move only on measured calibration (CLAUDE.md), so there is deliberately no write route here.
const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const workerStatus = require('../services/workerStatus');
const mediamtx = require('../services/mediamtx');

const R5_RECORDING_DAYS = 7;   // R-5 (user, 2026-11-09): raw recordings 7 days; event clips + box JSON for the term

/** GET /api/system/detection (admin): { worker: {state, ..., config}, retention: {...} } */
router.get('/detection', requireAuth(['admin']), async (_req, res, next) => {
  try {
    const [worker, rec] = await Promise.all([workerStatus.current(), mediamtx.recordingRetention()]);
    res.json({
      worker,
      retention: {
        recordings: { policy_days: R5_RECORDING_DAYS, enforced_delete_after: rec.delete_after, recorder_reachable: rec.reachable },
        clips: { policy: 'term', note: 'Replay clips and their box data are kept for the school term (R-5)' },
      },
    });
  } catch (e) { next(e); }
});

module.exports = router;
