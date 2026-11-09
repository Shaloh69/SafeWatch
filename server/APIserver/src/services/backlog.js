// Processing backlog (S3.0, SYSTEM-ANALYSIS §1a "Keeping up"): how much recorded video still waits for the offline
// worker, how long that will take at the MEASURED speed, and whether it finishes before the next class window opens.
// Source: processing_jobs (written by AIserver app/worker; every time in it is local wall-clock in APP_TZ, D-2).
// Speed = processing seconds per second of video over the last 7 days of finished jobs; null until a job has run,
// so the estimate is reported as unknown, never as zero.
const { query } = require('../db');
const { localNow, windowsFor } = require('./classWindows');

const MAX_ATTEMPTS = Number(process.env.WORKER_MAX_ATTEMPTS || 3); // same default as the worker
const VIDEO_S = 'TIMESTAMPDIFF(MICROSECOND, segment_start, segment_end) / 1e6';
const pad = (n) => String(n).padStart(2, '0');
const hms = (sec) => `${pad(Math.floor(sec / 3600))}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}`;

/** Seconds from `now` until the next class window opens on any camera (today or a later day), or null. */
async function nextWindow(now) {
  const rows = await query(
    `SELECT id, camera_ids, DATE_FORMAT(session_date, '%Y-%m-%d') AS day, TIME_FORMAT(start_time, '%H:%i:%s') AS start_time,
            TIME_FORMAT(end_time, '%H:%i:%s') AS end_time
     FROM schedules WHERE session_date >= ? ORDER BY session_date, start_time LIMIT 200`, [now.date]);
  const byDay = new Map();
  for (const r of rows) { if (!byDay.has(r.day)) byDay.set(r.day, []); byDay.get(r.day).push(r); }
  for (const [day, list] of byDay) {
    const opens = windowsFor(list).map((w) => w.from).filter((from) => day > now.date || from > now.sec).sort((a, b) => a - b);
    if (opens.length) {
      const days = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${now.date}T00:00:00Z`)) / 86400000);
      return { at: `${day} ${hms(opens[0])}`, in_s: days * 86400 + opens[0] - now.sec };
    }
  }
  return null;
}

async function speedRatio(now) {
  const [r] = await query(
    `SELECT SUM(processing_ms) / 1000 AS proc_s, SUM(${VIDEO_S}) AS video_s FROM processing_jobs
     WHERE state = 'done' AND finished_at >= DATE_SUB(?, INTERVAL 7 DAY)`, [`${now.date} ${hms(now.sec)}`]);
  return r && Number(r.video_s) > 0 ? Number(r.proc_s) / Number(r.video_s) : null;
}

/** Whole-system backlog for the Camera health tile. */
async function overall({ at = new Date() } = {}) {
  const now = localNow(at);
  let rows;
  try {
    rows = await query(
      `SELECT state, COUNT(*) AS n, SUM(${VIDEO_S}) AS video_s, SUM(state = 'failed' AND attempts >= ?) AS gave_up,
              DATE_FORMAT(MAX(finished_at), '%Y-%m-%d %H:%i:%s') AS last_done FROM processing_jobs GROUP BY state`, [MAX_ATTEMPTS]);
    // ^ local wall-clock (APP_TZ) as a plain string: the pool's '+00:00' would otherwise label it UTC (D-2)
  } catch (e) {
    if (e.code === 'ER_NO_SUCH_TABLE') return { tracked: false, reason: 'processing_jobs is missing: apply migrations/2026-11-10_s30b_processing_jobs.sql.' };
    throw e;
  }
  const by = Object.fromEntries(rows.map((r) => [r.state, r]));
  const num = (s, k) => Number(by[s]?.[k] || 0);
  const pending = num('queued', 'video_s') + num('processing', 'video_s') + (num('failed', 'video_s') && num('failed', 'n') > num('failed', 'gave_up') ? num('failed', 'video_s') : 0);
  const speed = await speedRatio(now);
  const estimate = speed == null ? null : Math.round(pending * speed);
  const next = await nextWindow(now);
  return {
    tracked: true,
    queued: num('queued', 'n'), processing: num('processing', 'n'), failed: num('failed', 'n'), gave_up: num('failed', 'gave_up'),
    done: num('done', 'n'), skipped: num('skipped', 'n'),
    pending_video_s: Math.round(pending),
    speed_ratio: speed == null ? null : Number(speed.toFixed(3)),   // processing seconds per second of video
    estimate_s: pending === 0 ? 0 : estimate,                        // null = no finished job to measure from yet
    last_done_at: by.done?.last_done ?? null,
    next_window_at: next?.at ?? null,
    keeps_up: pending === 0 ? true : estimate == null || !next ? null : estimate <= next.in_s,
  };
}

/** Per class, for the Replays list: { [schedule_id]: { pending, failed, done, estimate_s } }. */
async function perSchedule(scheduleIds, { at = new Date() } = {}) {
  if (!scheduleIds.length) return {};
  let rows;
  try {
    rows = await query(
      `SELECT schedule_id, SUM(state IN ('queued','processing') OR (state = 'failed' AND attempts < ?)) AS pending,
              SUM(state = 'failed' AND attempts >= ?) AS failed, SUM(state = 'done') AS done,
              SUM(CASE WHEN state IN ('queued','processing') OR (state = 'failed' AND attempts < ?) THEN ${VIDEO_S} ELSE 0 END) AS pending_s
       FROM processing_jobs WHERE schedule_id IN (${scheduleIds.map(() => '?').join(',')}) GROUP BY schedule_id`,
      // db.query is pool.execute: it does NOT expand an array for IN (?) (found live 2026-11-10), so one ? per id
      [MAX_ATTEMPTS, MAX_ATTEMPTS, MAX_ATTEMPTS, ...scheduleIds.map(Number)]);
  } catch (e) {
    if (e.code === 'ER_NO_SUCH_TABLE') return {};
    throw e;
  }
  const speed = await speedRatio(localNow(at));
  return Object.fromEntries(rows.map((r) => [r.schedule_id, {
    pending: Number(r.pending), failed: Number(r.failed), done: Number(r.done),
    estimate_s: Number(r.pending) === 0 ? 0 : speed == null ? null : Math.round(Number(r.pending_s) * speed),
  }]));
}

module.exports = { overall, perSchedule, nextWindow };
