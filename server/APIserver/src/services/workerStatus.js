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
//         off_schedule   stopped/silent OUTSIDE its WORKER_WINDOW (R-28 night-only on a shared PC): expected, with
//                        `schedule: { window, inside_now, opens_in_min }`
const { query } = require('../db');
const { localNow } = require('./classWindows');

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

// R-28: the production worker runs on a shared PC only at night (WORKER_WINDOW in its config, same rules as the
// worker's app/worker/nightwindow.py). Stopped or silent OUTSIDE the window is the schedule, not an outage.
const WINDOW_RE = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;
function windowOf(config) {
  const v = config?.values?.find((x) => x.key === 'WORKER_WINDOW')?.value;
  const m = typeof v === 'string' ? WINDOW_RE.exec(v.trim()) : null;
  return m ? { spec: v.trim(), start: +m[1] * 60 + +m[2], end: +m[3] * 60 + +m[4] } : null;
}
function insideWindow(w, minute) {
  if (w.start === w.end) return true;
  return w.start < w.end ? minute >= w.start && minute < w.end : minute >= w.start || minute < w.end;
}

/** Pure: a described worker + its config + the local minute of the day → maybe 'off_schedule' with `schedule`. */
function applySchedule(d, config, minute) {
  const w = windowOf(config);
  if (!w) return d;
  const inside = insideWindow(w, minute);
  const schedule = { window: w.spec, inside_now: inside, opens_in_min: inside ? 0 : (w.start - minute + 1440) % 1440 };
  const off = !inside && (d.state === 'stopped' || d.state === 'not_responding');
  return { ...d, state: off ? 'off_schedule' : d.state, schedule };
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
  const config = parseConfig(rows[0].config);
  const minute = Math.floor(localNow().sec / 60);
  const cams = rows.map((r) => camerasOf(parseConfig(r.config)));
  return {
    ...applySchedule(all[0], config, minute),
    stale_after_s: STALE_S,
    config,
    // 2026-11-18: two workers may run when they split the cameras (WORKER_CAMERAS); only an OVERLAP is a conflict
    // 2026-11-19: two workers on the SHARED queue (JOB_QUEUE=shared, atomic claim) never conflict
    others_running: conflicts(all.map((w, i) => ({ running: w.state === 'running', cams: cams[i], shared: sharedOf(parseConfig(rows[i].config)) }))),
    workers: all.filter((w) => w.state === 'running').map((w) => ({ worker_id: w.worker_id, cameras: cams[all.indexOf(w)], shared: sharedOf(parseConfig(rows[all.indexOf(w)].config)) })),
  };
}

/** WORKER_CAMERAS from a worker's reported config: [ids], or null = every camera (unset / 'all' / older worker). */
function camerasOf(config) {
  const v = config?.values?.find?.((x) => x.key === 'WORKER_CAMERAS')?.value;
  if (v == null || v === '' || v === 'all') return null;
  const ids = String(v).split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);
  return ids.length ? ids : null;
}

/** JOB_QUEUE from a worker's reported config: true = the shared queue (atomic claim, any camera). */
function sharedOf(config) {
  return config?.values?.find?.((x) => x.key === 'JOB_QUEUE')?.value === 'shared';
}

/** Pure: how many running workers OTHER than the freshest overlap another running worker's cameras. Two workers that
 *  are BOTH on the shared queue never clash (the claim is atomic: one job, one worker). */
function conflicts(ws) {
  const run = ws.filter((w) => w.running);
  let n = 0;
  for (let i = 1; i < run.length; i++) {
    const clash = run.slice(0, i).some((o) => !(o.shared && run[i].shared)
      && (o.cams === null || run[i].cams === null || o.cams.some((c) => run[i].cams.includes(c))));
    if (clash) n++;
  }
  return n;
}

module.exports = { current, describe, applySchedule, camerasOf, sharedOf, conflicts, STALE_S, HEARTBEAT_S };
