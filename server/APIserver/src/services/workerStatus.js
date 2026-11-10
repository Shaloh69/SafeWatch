// The offline worker's heartbeat + effective detection values (spec §3.10; R-28: the worker runs on ANOTHER machine
// than the server PC, so this row is the only way the dashboards know it is alive). Written by AIserver
// app/worker/status.py; heartbeat_at is the DATABASE's NOW() and is aged here with the database's NOW() as well, so
// neither the remote worker's clock nor the D-2 timezone mix matters.
//
// state:  running        heartbeat fresh (worker idle, starting or processing a segment)
//         not_responding heartbeat older than STALE_S without a clean stop (killed, crashed, machine off, network)
//         stopped        the worker exited cleanly
//         never          the table exists but no worker has ever started
//         untracked      the table does not exist (migration s39 not applied, e.g. production before its yes)
const { query } = require('../db');

const HEARTBEAT_S = Number(process.env.WORKER_HEARTBEAT_S || 30);   // same default as the worker
const STALE_S = Math.max(90, HEARTBEAT_S * 4);                        // ~4 missed beats: a blip is not an outage

function parseConfig(c) {
  if (!c) return null;
  if (typeof c === 'object') return c;
  try { return JSON.parse(c); } catch { return null; }
}

/** Pure: one worker_status row (with age_s) → the public shape. Exported for the unit test. */
function describe(row) {
  const age = row.age_s == null ? null : Number(row.age_s);
  const state = row.state === 'stopped' ? 'stopped' : age != null && age <= STALE_S ? 'running' : 'not_responding';
  return {
    state,
    worker_id: row.worker_id,
    activity: state === 'running' ? row.state : null,           // idle | starting | processing
    current_job_id: state === 'running' && row.state === 'processing' ? row.current_job_id : null,
    engines: row.engines,
    heartbeat_age_s: age,
    uptime_s: row.up_s == null ? null : Number(row.up_s),
  };
}

/** The freshest worker + its config. `others_running` > 0 breaks the single-worker rule (two machines both started). */
async function current() {
  let rows;
  try {
    rows = await query(
      `SELECT worker_id, state, current_job_id, engines, config,
              TIMESTAMPDIFF(SECOND, heartbeat_at, NOW()) AS age_s, TIMESTAMPDIFF(SECOND, started_at, NOW()) AS up_s
       FROM worker_status ORDER BY heartbeat_at DESC`);
  } catch (e) {
    if (e.code === 'ER_NO_SUCH_TABLE') return { state: 'untracked', stale_after_s: STALE_S, config: null, others_running: 0 };
    throw e;
  }
  if (!rows.length) return { state: 'never', stale_after_s: STALE_S, config: null, others_running: 0 };
  const all = rows.map(describe);
  return {
    ...all[0],
    stale_after_s: STALE_S,
    config: parseConfig(rows[0].config),
    others_running: all.slice(1).filter((w) => w.state === 'running').length,
  };
}

module.exports = { current, describe, STALE_S, HEARTBEAT_S };
