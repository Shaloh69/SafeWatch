# S3 — Pipeline Correctness

**Goal:** a class session produces correct attendance and records every real violation. Each item
needs a regression test from S1 that was **seen failing**, plus live verification.

## S3.0 — Record → process → replay (R-14, SYSTEM-ANALYSIS §1a)
- [x] Recording window = start − `DETECTION_LEAD_MINUTES` → end, in `recordingScheduler.js`, with the
      same timezone source as S3.1. G8: MediaMTX writes segments from 7:00 for a 7:30–9:00 fixture
      class and stops at 9:00
      **Done 2026-11-10** (`classWindows.js`, APP_TZ, R-11 clipping, retry on MediaMTX failure; `node --test`
      6/6). G8 seen on a real MediaMTX v1.21.3 (server, dev ports): no segment while the stream was published
      before the window, first segment 1.9 s after the 07:00 tick, 4 × 10 s segments, last write 0.3 s after the
      end tick, nothing in the 20 s after
- [x] `processing_jobs` table (segment path, camera, schedule, state, attempts, error). A watcher
      enqueues finished segments only, never the segment still being written
      **Done 2026-11-10** (`migrations/2026-11-10_s30b_processing_jobs.sql`, dev DB only; `app/worker/watcher.py`;
      window rules ported to `app/worker/windows.py`, both ports run `server/shared/class-window-cases.json`).
      G8 on a real MediaMTX v1.21.3 (laptop, 10 s segments, 2 paths): mid-recording scan queued the 2 finished
      segments of camera 1 (schedule 1130) and never the one being written (174 KB → 492 KB during the scan);
      camera 2 (no class today) → `skipped`, schedule NULL (R-9); the last segment queued only after 30 s quiet,
      end = its last write; a repeat scan added 0 rows.
      **2026-11-11 (R-28, worker reads recordings over SMB):** the newest segment also needs an unchanged size for
      `quiet_s` on the worker's own clock (`SizeHold`); `--drain` waits for held segments. `tests/test_watcher.py` seen
      failing (a growing file with an old mtime was queued on the first scan), 47 passed on the kiosk; live over the
      dev SMB share the old rule said FINISHED on a growing file, the new one held it; worker_regression ALL PASS
- [x] Offline worker (single process, models loaded once): motion pre-pass → decode the motion
      stretches at ≈10–15 fps → detection, tracking, identity, per-person PPE → events.
      Idempotent: re-running a segment doesn't duplicate rows
      **Done 2026-11-10** (`python -m app.worker`, `app/worker/{media,engines,walkby,persons,store,process}.py`).
      Event key = camera + segment + start ms + first-box centre x (start ms alone collided for two people
      entering together: found by the regression). Real models load once (6.6 s, ~1.0 GB RSS). COST: see PROGRESS
- [x] `events` table + event clip export (≈2 s before to 2 s after, H.264) + per-frame box JSON;
      attendance and Unknown rows link to the event
      (2026-11-09 PART: `events` table (`migrations/2026-11-09_s30_events.sql`, idempotent `event_key`) and
      the box-JSON contract v1 (documented in `AIserver/scripts/make_fixture_clips.py`) exist.)
      **Done 2026-11-10**: worker cuts ±2 s H.264 faststart clips (moov before mdat checked) + box JSON v1; the
      event row links the attendance / Unknown row it wrote; overlay drawn from the JSON viewed on a clip frame.
      Crops are written under CLIPS_DIR as relative paths: the dashboards can't show them until S2 R-25 serves
      them through signed URLs (the clip itself already plays)
- [x] Authenticated clip and annotation routes in APIserver (scoped per S-3); private storage
      (2026-11-09: `routes/events.js`; clip via 300 s signed token on a derived key (R-4), Range 206,
      `CLIPS_DIR` gitignored; 20-case live matrix ALL PASS incl. teacher 403, token misuse 401/403,
      and naming an Unknown relabels its clip (R-15) with the row checked in MySQL)
- [x] Backlog metric: processing time per class vs time until the next class day, shown in PROGRESS
      and admin
      **Done 2026-11-10**: admin Camera health "Processing backlog" tile (~estimate at the measured speed, video
      queued, keeps up / falls behind / no class coming / speed not measured, gave-up failures in red) + Replays class
      badge "Processing · ~N min" / "Processing failed" / "No walk-bys" and matching player placeholder, BOTH apps.
      `tests/e2e/backlog-ui.mjs` 37/37 on the live API with fixture jobs (300 s queued at speed 2.0 → "~10 min",
      equal to the API); shots read: admin health dark, replays light + dark, teacher 390 light
      (2026-11-10 PART: API done and verified live, `services/backlog.js` in `/api/cameras/health` +
      `/api/events/summary`; the admin Camera health tile and the Replays estimate badge are not built yet)
- [x] Regression test with a fixture video (actors or synthetic, **no real students**): known
      walker → 1 event + 1 attendance row; Unknown walker → 1 Unknown with preview; re-run → no
      duplicates
      **Done 2026-11-10**: `scripts/worker_regression.py` (synthetic block figures, ground-truth engines; the
      real models can't see block figures, so model accuracy stays S5's job). 5 walk-bys → 5 events, 1
      attendance row linked by both walk-bys of the known walker (300 s rule on event time), 2 Unknowns with the
      class id (D-21), D-16 two people in one frame (only the one in sneakers flagged), faceless walker
      NON_COMPLIANT (D-7); re-run: 5 skipped, counts unchanged. Seen failing first: the key collision above

## S3.1 — D-2 Timezone (if S0.2 confirmed it)
- [ ] OPEN (D-2, SIGNOFF §2.2: worker + new API code write APP_TZ wall clock; API pool still `+00:00`). Set an explicit session time zone on both pools (`SET time_zone = '+08:00'`, or a configured
      `APP_TZ`), or compute "now" in app code from one configured zone. **One source of truth**
- [ ] G8: a schedule covering the current local time is returned as active

## S3.2 — D-3 + D-4 Tracklets bounded
- [x] RULED 2026-11-13 (S7 session 1): superseded by R-14: the worker keeps the top-K faces per track and writes per walk-by; `tracklet.py` is legacy, not run in production. Was: Keep only the top-K frames by quality per track (bounded memory). Store crops, not full
      frames, where possible
- [x] RULED 2026-11-13 (S7 session 1): superseded by R-14 (offline: the whole walk-by is known before identity). Was: **Provisional identification**: once a track has N good frames, identify and log attendance
      without waiting for the track to end. Keep the 300s dedup
- [x] RULED 2026-11-13 (S7 session 1): superseded by R-14 (tracks live per motion stretch; the class comes from the walk-by's own time). Was: **Idle flush**: finalize tracks with no update for T seconds, driven by a timer, not by the
      next frame. Attribute them to the schedule active at `last_seen`, not at flush time
- [x] RULED 2026-11-13 (S7 session 1): superseded by R-14. Was: Same cap and flush for `PersonPresenceTracker`
- [x] RULED 2026-11-13 (S7 session 1): superseded by R-14; worker RSS ~1 GB steady on gk nights (heartbeat). Was: G8: the memory of a 2-hour synthetic run stays flat, and a seated student is logged within the
      bounded time

## S3.3 — D-7 Violations by unrecognised people
- [x] DONE 2026-11-10 (worker, D-7): every walk-by is an `events` row with its own PPE, Unknown or faceless included (regression: faceless walker NON_COMPLIANT). Was: Record a violation event for unknown tracks and faceless confirmed presences **during** a
      class (a new `violations` table, or `ppe_status` on `unknown_detections`; decide in the plan)
- [x] DONE: Replays + Database show Unknown/faceless walk-bys with PPE (D-27 screens PASS). Was: Teacher Portal shows them

## S3.4 — D-1 CSV export
- [x] DONE 2026-11-09 (D-1, `useDatabaseData.exportCsv`, twin). Was: Download through `api` (axios, with the header) as a blob, in **both** apps
- [x] DONE: UI download → 7-line CSV seen live (2026-11-09); R-1 adds ABSENT rows (roster-api 24/24). Was: G8: a file is downloaded with rows

## S3.5 — D-6 Roster (per R-1) and D-9 recurrence (per R-2)
- [x] Migration: new table(s) and API, with the summary computed against the roster
      **Done 2026-11-13 (dev):** migration r1 `schedule_students` (per-session snapshot: schedules are one-off rows, R-2
      never built), GET/PUT `/api/schedules/:id/students`, copy on create, apply to later sessions, summary
      present/absent/not-on-list, CSV ABSENT rows. `roster-api.mjs` seen failing 19/24 → 24/24; route matrix 274/274.
      Production: `prod-migrate.ps1 -Only r1` = its own yes. D-9 recurrence (R-2): not built (one-off rows stay)
- [x] Admin UI to assign students to a class
      **Done 2026-11-13 (dev):** Schedules sheet "Class list" + editor (admin; teacher read-only), class roll card on
      Database/Attendance in both apps (absentees + quick Mark present, "Expected" before the start, no-list state).
      `roster-ui.mjs` seen failing on the old build → PASS; 8 shots read (both themes, teacher 390)

## S3.7 — Walk-past pipeline (D-16 to D-20, SYSTEM-ANALYSIS §4a)
- [x] D-16: PPE item boxes assigned to the person box that contains them; the verdict is per person,
      not per frame. Regression test: two people in one frame, one missing a helmet → only that
      person is flagged (seen failing first)
      **Done 2026-11-10** in the worker (the production path, R-14): `app/worker/persons.py`, `tests/test_persons.py`
      seen failing on a frame-level stub (A got B's improper eye shield), passing after; also per-category
      aggregation over the track (boots seen far, eye shield close). `/api/frame/process` (debug only) unchanged
- [x] D-17: track matching uses the ArcFace embedding plus box overlap; `max_age` in seconds.
      RULED 2026-10-19: superseded by R-14. Recordings give consecutive frames at ≈10–15 fps, so IoU
      tracking holds. Revisit only if S5.5 shows fragmentation
- [x] D-17: walk-past PPE confirmation based on agreement across the frames that exist. RULED
      2026-10-19: superseded by R-14, since a walker now yields dozens of frames. The count
      threshold stays measured (S5.3)
- [x] DONE 2026-11-10 (worker `walkby.py`, IDENTITY_TOP_K=3 rank-weighted). D-17: identity from a quality-weighted top-K embedding mean, with a single high-quality
      frame allowed
- [x] D-19: agent reader thread + asynchronous drop-oldest send queue + walkway crop/shrink, JPEG ≈85.
      RULED 2026-10-19: superseded by R-14. The frame-posting agent is retired and the Pi only
      relays RTSP
- [x] D-18: `det_size` 1280 or detection on a walkway crop; measure the CPU cost first
      **Done 2026-11-11: `FACE_CROP=persons` is the default** after the real-footage measurement (owner's yes for 0084 on
      gk; footage deleted after): faces found 248 → 294, walkers with a face found 10 → 16 of 19, gated 14 → 15, distinct
      6 vs 5, 1.0 vs 0.99 s/frame. Identity stays limited by the uncalibrated `MIN_FACE_PX=50` (252 "small" rejects):
      that moves only with calibration on the deployment camera (S5.3)
      (2026-11-11 PART: cost measured on the kiosk, `deploy/dev-hosts/det_size_bench.py`: 0.24 / 0.51 / 0.90 s per 1080p
      frame at 640 / 960 / 1280; at 640 a 38 px face is 13 px at the detector, a walkway crop @640 makes it 25 px at no
      extra cost. Recommended: crop @640. Accuracy on 0084 not measured; `MIN_FACE_PX=50` would still reject these faces
      until calibrated on deployment footage)
      (2026-11-11 PART 2: built as `FACE_CROP=persons` in `app/worker/engines.py`, default OFF: one face-detector pass on
      the union of the person boxes' upper halves; `tests/test_face_crop.py` seen failing on a stub, pytest 58. Box stays
      open until eval_video on real footage (0084, off vs persons) shows the gain; that copy was refused by auto mode)
- [x] DONE (worker path): blur scored on the face crop (`walkby.py` gate, FACE_MIN_BLUR uncalibrated). D-20: blur scored on the face crop
- [x] (closed 2026-11-13 by the D-17 top-K and D-20 boxes above; values stay uncalibrated, SIGNOFF §4) (2026-11-10 PART, worker path: top-K rank-weighted identity, blur on the face crop (D-20) and the gate
      below exist in `app/worker/walkby.py` with uncalibrated starting values 50 px / 0.5 / 40 / 45°; no dedicated
      "30 px face never identifies" test yet, and nothing calibrated)
- [x] Quality gate before identity (§4c): minimum face px, det score, face-crop blur, yaw. Frames
      below it never decide identity, set a preview, or become an enrolment sample. Regression test:
      a 30 px face never produces an attendance row or an Unknown preview
      **Done 2026-11-10** (gate in `app/worker/walkby.py`, values UNCALIBRATED 50 px / 0.5 / 40 / 45°):
      `tests/test_face_gate.py` drives StretchTracker → Walker → decide_identity: 8 frames of a 30 px face → all
      rejected "small", no gated face, no preview crop, identity "faceless" (store.py writes neither attendance nor an
      Unknown for that; the regression video's faceless walker E shows it in the DB); the same face at gate size → known.
      Mutation seen failing: MIN_FACE_PX=20 makes the 30 px test fail. Enrolment samples come only from gated faces
- [x] D-18: entrance region cropped from the full-resolution frame before detection (region set
      per camera)
      **Done 2026-11-10 as a FILTER** (real 0084 re-run: 28 → 17 walkers; the 5 predicted outside tracks dropped, the
      4 predicted walk-ins kept; extra drops viewed: camera pointed outside, people on the threshold walking off
      sideways). (Design, design under R-26: the region is a FLOOR polygon (normalised, `cameras.entrance_region`)
      and FILTERS walk-bys by the person box's foot point instead of cropping before detection: a crop to a floor
      polygon would cut off heads/eye shields, and the far frames still give the boots view. `app/worker/region.py`,
      `PUT /api/cameras/:id/region` (admin; 16/16 live incl. 400/403/404 and SQL), worker reads it per job (seen in
      the dev DB). pytest `test_region.py` seen failing (outside walker counted). Cropping for face resolution stays a separate cost/accuracy lever)

## S3.8 — Detection window and the Unknown flow (D-21, D-22, D-23, D-7; SYSTEM-ANALYSIS §4b)
- [x] D-22: `get_active_schedule` matches `start − DETECTION_LEAD_MINUTES ≤ now ≤ end` (per R-10).
      Regression test: 7:00 for a 7:30–9:00 class → active; 6:59 → inactive; 9:01 → inactive
      **RULED 2026-11-11 (R-26): superseded by R-14** like D-17/D-19: `get_active_schedule` lives on the legacy frame path
      (debug only). The production path has the rule: `windows.py` / `classWindows.js` on the shared
      `class-window-cases.json` (7:00 active, 6:59 not, R-11 clipping; pytest + node), recorder G8 on a real MediaMTX
- [x] D-22: outside a window, `/api/frame/process` returns `{active:false, next_window_at}` with
      **no model run**; the Pi agent sleeps until `next_window_at`. RULED 2026-10-19: superseded by
      R-14. The window now gates recording and processing (S3.0), not frame posting
- [x] D-22 / R-11: back-to-back classes on one camera attribute arrivals correctly
      **RULED 2026-11-11: done on the production path** (`segments.attribute` max-overlap + walk-bys attributed by their
      own time, `test_segments.py` R-11 cases, the shared case file); the legacy path is superseded by R-14
- [x] D-21: unknowns saved with the **active** schedule's id. Regression test (seen failing):
      `unknown_detections.schedule_id` is not NULL for an in-window unknown
      **RULED 2026-11-11: done on the production path** (worker writes the walk-by's class; `worker_regression.py` checks
      both Unknowns carry the class id, ALL PASS on the kiosk 2026-11-11); legacy path superseded by R-14
- [x] D-7: `ppe_status` and `violations` stored on unknowns (per person, D-16) and shown on the
      Teacher Portal preview card
      **RULED 2026-11-11: done on the production path** (every walk-by is an event with its own per-person verdict, D-16;
      `GET /api/unknowns` returns the worst walk-by's PPE (D-27), shown on the Unknown cards + sheet in both apps,
      `unknown-clip-ui.mjs` PASS); legacy path superseded by R-14
- [x] D-23: a repeat sighting of a pending unknown upgrades the preview when the crop scores higher,
      and keeps the top-K embeddings; naming enrolls all K
      **Done 2026-11-10 (worker path)**: `unknown_detections.samples` (migration `2026-11-10_s38_unknown_samples.sql`,
      dev DB only; never returned by the API, S-10) holds the best 3 sightings by face score; `store.merge_samples` /
      `better_preview` (pytest seen failing on stubs); naming (`POST /api/unknowns/:id/enroll`) enrolls every sample
- [x] D-23 G8: a named fixture "student" walking past again is recognised (a log line plus an
      attendance row), not re-created as a new unknown
      **Done 2026-11-10**: `scripts/d23_regression.py` (real store + real APIserver enroll + dev DB, synthetic
      vectors): sighting 2 (other angle, d 0.38) joins the Unknown and upgrades its preview; naming → 2 face_embeddings;
      sighting 3 (d 0.05 to sighting 2, 0.411 to sighting 1) → known; control with sighting 1 only → Unknown. Attendance
      for a known walk-by is the existing store path (worker_regression ALL PASS)
- [x] R-12: naming turns that class's unknown sighting into attendance, if ruled yes
      **Done 2026-11-11** (ruled yes 2026-11-09): `services/backfill.js` called by `POST /api/unknowns/:id/enroll` before
      the status change, one transaction, the worker's rules (each in-class walk-by event = a sighting at its own time;
      within 300 s of the student's row in that class, either side = same sighting, linked; else a new camera row with
      the walk-by's PPE + crops, 're-entry' after an earlier row; events relinked; no class = nothing, R-9); response
      `attendance_backfilled` / `attendance_linked`, `attendance:marked` emitted per new row. `tests/e2e/unknown-backfill-api.mjs`
      **seen failing** on the old route (no rows, events unlinked), then 11/11 on the live dev API (SQL-checked); events-api
      + unknown-clip-ui still PASS
- [x] R-9: unsupervised-alert path removed or disabled, and the dashboard alert views updated to
      match (the `unsupervised_alerts` table stays for history)
      **Done 2026-11-11**: legacy frame path (`main.py`) no longer writes/relays them and `db.py` lost the writers; the
      APIserver relay refuses `safety:unsupervised_alert` (400); `GET /api/alerts` = admin-only history (it returned every
      camera's rows to any teacher: no S-3 scope); both apps dropped the toast + reload listeners (the Alerts inbox already
      skipped them). Also (R-12 follow-up) backfilled `attendance:marked` no longer raises a sticky toast. Seen failing
      first: `test/retiredAlerts.test.js`, `tests/test_r9_retired.py`, `alerts-retired-api.mjs` (teacher 200). After: node
      20/20 on vf, pytest 49 on the kiosk, live relay on vf 400 vs `attendance:marked` 200, suite 3/3, both apps build

## S3.6 — D-8, D-10, D-11, D-13, D-14, D-15
- [ ] OPEN (D-8, SIGNOFF §3). Unknown enroll inside a DB transaction; a cache-refresh failure is surfaced, not swallowed;
      pending duplicates of the same face merged
- [ ] OPEN (D-10; events capped at 500). Pagination (`limit` / `before`) on attendance, alerts and unknowns, in both apps
- [x] RULED 2026-11-13 (S7 session 1): superseded by R-14: the production worker is one process by design; legacy `main.py` not run. Was: AIserver refuses to start with `WORKERS>1`, with a clear message
- [x] RULED: superseded by R-9 (unsupervised alerts retired). Was: Unsupervised alerts use crops
- [x] DONE (inspected 2026-11-13): enroll-face looks the student up and 404s before calling AIserver. Was: Enrollment validates the student id (404, not 500)
- [x] RULED 2026-11-13 (S7 session 1): superseded by R-14: legacy `main.py` only. Was: FastAPI lifespan in place of `on_event`
