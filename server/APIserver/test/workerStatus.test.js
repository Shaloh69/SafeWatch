// Spec §3.10 / R-28: the worker runs on another machine, so its heartbeat row decides what Camera health and Settings
// say. A clean stop, a fresh beat and a beat gone quiet must never be confused (a crashed worker must not read "running").
const test = require('node:test');
const assert = require('node:assert/strict');
const ws = require('../src/services/workerStatus');

const row = (o) => ({ worker_id: 'lab-laptop', state: 'idle', current_job_id: null, engines: 'real', age_s: 5, up_s: 600, ...o });

test('a fresh beat is running, with what it is doing', () => {
  const w = ws.describe(row({ state: 'processing', current_job_id: 42 }));
  assert.equal(w.state, 'running');
  assert.equal(w.activity, 'processing');
  assert.equal(w.current_job_id, 42);
});

test('a beat older than the stale limit is not responding, and claims no job', () => {
  const w = ws.describe(row({ state: 'processing', current_job_id: 42, age_s: ws.STALE_S + 1 }));
  assert.equal(w.state, 'not_responding');
  assert.equal(w.activity, null);
  assert.equal(w.current_job_id, null);
});

test('exactly at the limit still counts as running (a slow beat is not an outage)', () => {
  assert.equal(ws.describe(row({ age_s: ws.STALE_S })).state, 'running');
});

test('a clean stop is stopped, however old', () => {
  assert.equal(ws.describe(row({ state: 'stopped', age_s: 3 })).state, 'stopped');
  assert.equal(ws.describe(row({ state: 'stopped', age_s: 99999 })).state, 'stopped');
});

test('the stale limit tolerates a few missed beats', () => {
  assert.ok(ws.STALE_S >= 3 * ws.HEARTBEAT_S);
});

// R-28: the production worker runs on a shared PC only at night (WORKER_WINDOW in its config). Stopped or silent
// OUTSIDE that window is the schedule, not an outage: say when it starts. Inside the window it is still a warning.
const cfg = (w) => ({ schema: 1, engines: 'real', values: [{ key: 'WORKER_WINDOW', value: w }] });
const at = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

test('stopped outside the night window = off on schedule, with the minutes until it opens', () => {
  const w = ws.applySchedule({ state: 'stopped' }, cfg('19:00-06:00'), at('10:00'));
  assert.equal(w.state, 'off_schedule');
  assert.deepEqual(w.schedule, { window: '19:00-06:00', inside_now: false, opens_in_min: 540 });
});

test('silent outside the window is also off on schedule (the PC may sleep by day)', () => {
  assert.equal(ws.applySchedule({ state: 'not_responding' }, cfg('19:00-06:00'), at('07:00')).state, 'off_schedule');
});

test('stopped INSIDE the window is still a warning', () => {
  const w = ws.applySchedule({ state: 'stopped' }, cfg('19:00-06:00'), at('23:00'));
  assert.equal(w.state, 'stopped');
  assert.equal(w.schedule.inside_now, true);
});

test('no window, or "always": nothing changes', () => {
  assert.equal(ws.applySchedule({ state: 'stopped' }, cfg('always'), at('10:00')).state, 'stopped');
  assert.equal(ws.applySchedule({ state: 'stopped' }, null, at('10:00')).state, 'stopped');
  assert.equal(ws.applySchedule({ state: 'running' }, cfg('19:00-06:00'), at('10:00')).state, 'running');
});

// 2026-11-18: two workers split by camera (WORKER_CAMERAS) are allowed; only an overlap is a conflict
test('two workers on disjoint cameras are not a conflict; an overlap or an unfiltered worker is', () => {
  const ws = require('../src/services/workerStatus');
  const cfg = (v) => ({ values: [{ key: 'WORKER_CAMERAS', value: v }] });
  assert.deepEqual(ws.camerasOf(cfg('1')), [1]);
  assert.deepEqual(ws.camerasOf(cfg('2,3')), [2, 3]);
  assert.equal(ws.camerasOf(cfg('all')), null);
  assert.equal(ws.camerasOf(null), null);
  assert.equal(ws.conflicts([{ running: true, cams: [1] }, { running: true, cams: [2] }]), 0);
  assert.equal(ws.conflicts([{ running: true, cams: [1, 2] }, { running: true, cams: [2] }]), 1);
  assert.equal(ws.conflicts([{ running: true, cams: [1] }, { running: true, cams: null }]), 1);
  assert.equal(ws.conflicts([{ running: true, cams: null }]), 0);
  assert.equal(ws.conflicts([{ running: true, cams: [1] }, { running: false, cams: [1] }]), 0);
});

// 2026-11-19: both workers on the SHARED queue (JOB_QUEUE=shared, atomic claim) may overlap; one shared + one camera-split
// worker that overlap is still a conflict (the split worker's requeue does not know about the shared one)
test('two shared-queue workers never conflict, whatever cameras they scan', () => {
  const ws = require('../src/services/workerStatus');
  assert.equal(ws.sharedOf({ values: [{ key: 'JOB_QUEUE', value: 'shared' }] }), true);
  assert.equal(ws.sharedOf({ values: [{ key: 'JOB_QUEUE', value: 'own' }] }), false);
  assert.equal(ws.sharedOf(null), false);
  assert.equal(ws.conflicts([{ running: true, cams: null, shared: true }, { running: true, cams: [2], shared: true }]), 0);
  assert.equal(ws.conflicts([{ running: true, cams: null, shared: true }, { running: true, cams: [2], shared: false }]), 1);
});
