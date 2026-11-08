# SafeWatch — Functionality Revamp Plan (v2)

> Grounded in `Documentation.md` (the full sweep already completed and confirmed against the live
> repo) plus direct verification of `students.js` and `schedules.js`, which that doc didn't quote
> in full. This supersedes the earlier v1 revamp doc — same repo, same intent (fix and verify what
> exists, don't redesign), reordered so the most consequential gap leads.

---

## 0. System, in one paragraph (source: `Documentation.md`)

Cameras post frames to a locally-run FastAPI service (`AIserver`, exposed via Cloudflare Tunnel)
that runs YOLO26m for PPE detection and InsightFace for face recognition against an in-memory
embedding cache. Known faces get logged to `attendance_logs` with their PPE status; unrecognized
faces get a clip uploaded to Supabase and a row in `unknown_detections` for a teacher to name.
Everything else — auth, CRUD, CSV export, and the two dashboards (Admin Console, Teacher Portal)
— lives in an Express API (`APIserver`) + MySQL (Aiven), deployed on Render. `AIserver` writes to
MySQL and Supabase **directly**, not through `APIserver`.

That last sentence is the root of section 1 below.

---

## 1. Critical gap: the real-time push the product depends on may never fire

`Documentation.md` §4.2 lists three Socket.IO events dashboards listen for: `unknown:detected`,
`unknown:enrolled`, `attendance:marked` — but describes `unknown:detected` as "emitted
**conceptually** from the AI pipeline path." That hedge is correct: it isn't actually emitted.

**Why:** Socket.IO lives entirely inside `APIserver` (`req.io`, attached per-request in
`src/index.js`). `AIserver`'s `process_frame` — where faces get flagged unknown and attendance
gets logged — talks only to MySQL (`app/db.py`) and Supabase (`app/storage.py`). It never makes an
HTTP call back to `APIserver`. Grepping the Express routes confirms only `unknowns.js` emits
anything (`unknown:enrolled`, when a teacher manually enrolls someone) — nothing anywhere emits
`unknown:detected` or `attendance:marked`.

**Practical effect:** the core pitch — "a face is flagged, the teacher sees it appear live and
enrolls it on the spot" — doesn't happen in real time as built. A teacher only sees a new unknown
face by navigating to `/unknowns` and refreshing (or on next page load), and the dashboard's
"today's schedule" alerts won't reflect attendance being marked live either. This is the single
highest-leverage fix in this plan because it's the gap between "the workflow described in the docs"
and "the workflow that actually runs."

**Fix — two reasonable shapes, pick one and be explicit about the choice:**
- **(a) AIserver calls back into APIserver.** After a successful DB write in `process_frame` (both
  the unknown-detection branch and the attendance-logging branch), have `AIserver` make an internal
  HTTP call to a new `APIserver` route (e.g. `POST /api/internal/events`) whose only job is to
  `req.io.emit(...)` the right event. Keeps Socket.IO ownership entirely in Express.
- **(b) AIserver emits directly.** Have `AIserver` hold its own Socket.IO (or plain WebSocket)
  client connection to the same server and emit directly, skipping the HTTP hop.

(a) is more consistent with the existing "frontends never talk to AIserver directly" boundary and
is probably the smaller change — but note it either way rather than silently picking one.

**Build resilience in from the start, not as a later hardening pass:** whichever shape is chosen,
the call/emit that pushes the event can itself fail (APIserver mid-restart, a network blip) —
give it a short retry-with-backoff rather than a fire-and-forget call. The underlying DB row is
correct either way (a dashboard querying `/api/attendance`/`/api/unknowns` directly still sees it
on next load), but the entire point of this fix is the *live* push, and a silently-dropped push
defeats that on the first restart it coincides with.

**Verify:** with a dashboard open and a live Socket.IO connection in the browser dev tools, POST a
test frame with an unrecognized face to `/api/frame/process` and confirm an `unknown:detected`
event actually arrives client-side within the same request cycle — not "the DB row exists," the
actual push. Repeat for a known face and `attendance:marked`. Additionally, briefly stop `APIserver`
during a test POST and confirm the retry actually recovers the event once it's back up, rather than
losing it silently.

---

## 2. Confirmed code-level bugs (unchanged from v1 findings, still valid) + one capacity note

Fix these alongside or right after section 1 — they're independent of it.

### 2.1 Broken JOIN in attendance summary
`routes/attendance.js`, `GET /api/attendance/summary/:schedule_id`:
```js
LEFT JOIN attendance_logs al ON al.student_id = al.student_id AND al.schedule_id = ?
```
Should be `ON al.student_id = s.id AND al.schedule_id = ?`. As written it's a tautology, not a join
condition — `total_entries`/`last_ppe_status`/`first_seen` are wrong for every student.
**Verify:** two students, different attendance counts, same schedule — confirm the summary shows
each one's real count, not a shared/wrong number.

### 2.2 No attendance de-duplication
`AIserver/app/main.py`, `process_frame` calls `db.log_attendance(...)` unconditionally per known
face per frame, always `entry_type="entry"`. A continuously-posting camera floods
`attendance_logs` with duplicate rows for a student who's simply in view.
**Fix:** check for an existing row for this student+schedule within the session before inserting;
reserve `'re-entry'` for an actual detected gap.
**Verify:** post the same known-face frame 20× in a row; confirm one row results, not 20.

### 2.3 No unknown-face de-duplication
Same function: every frame with an unrecognized face inserts a new `unknown_detections` row and
re-uploads a clip — no similarity check against already-pending unknowns. Floods the teacher's
review queue with the same person repeated dozens of times.
**Fix:** compare against pending unknowns' embeddings (same `cosine_distance` already available)
before inserting a new row.
**Verify:** post the same unrecognized-face frame 20× in a row; confirm one pending row results.

### 2.4 Schedule resolution is ambiguous, and nothing prevents the ambiguity
`process_frame` accepts `schedule_id` but actually logs against whatever
`db.get_active_schedule(camera_id)` returns (a time-based query, `LIMIT 1`, **no `ORDER BY`**).
Confirmed via `schedules.js`: `POST /api/schedules` has **no check preventing two schedules with
overlapping time windows on the same camera** — an admin can create two overlapping sessions for
the same room today. If that happens, `get_active_schedule`'s unordered `LIMIT 1` returns
whichever row MySQL feels like, non-deterministically, and the caller-supplied `schedule_id` is
never reconciled against it.
**Fix:** either (i) add an overlap check in `POST /api/schedules` so this can't happen, or (ii)
make `get_active_schedule` deterministic (e.g. prefer the schedule whose `camera_ids` most
specifically matches, or reject/flag genuine ties) — ideally both. Decide and document which.
**Verify:** attempt to create two overlapping schedules on one camera; confirm the chosen rule
(rejected, or deterministically resolved) rather than silent nondeterminism.

### 2.5 No authentication on the AI service
Every `AIserver` endpoint (`/api/frame/process`, `/api/faces/enroll`, `/api/detect`,
`/api/faces/refresh-cache`) has no auth, and CORS is wildcard on both `AIserver` and Socket.IO.
It's reachable over the public internet via the Cloudflare Tunnel and handles frame uploads and
biometric embeddings for minors.
**Fix:** shared-secret header between `APIserver`/camera-ingestion and `AIserver`, required on
every route but `/health`. **Note for once camera agents (`SAFEWATCH_CAMERA_AGENT.md`) are in the
picture:** a single shared secret means any caller can claim to be any `camera_id` — nothing ties
the key to which camera actually sent a frame. Fine to start with one shared secret now; revisit
per-camera keys once there's a real fleet of Pi agents, rather than over-building this on day one.
**Verify:** an unauthenticated request to any `AIserver` route returns 401; existing calls
(`students.js`'s `enroll-face` proxy, frame processing, cache refresh) still work with the key.

### 2.6 PPE compliance treats "not detected" as "compliant"
`ppe_detector.py` only flags explicit `*_improper` detections; a required item that's simply never
detected (occluded, out of frame) silently reports `COMPLIANT`.
**Fix:** decide explicitly what "couldn't determine" should mean (likely a distinct status, not a
silent pass) — flag this as a policy call, not just a code fix.
**Verify:** a test frame with one PPE category fully absent from view; confirm it isn't silently
`COMPLIANT`.

### 2.7 `ON DELETE CASCADE` from `cameras` erases attendance history
`Documentation.md` describes this as cascading "sensibly," but for a compliance/attendance system
whose value *is* the audit trail, deleting a camera should not delete historical
`attendance_logs`/`unknown_detections` tied to it.
**Fix:** change to `ON DELETE RESTRICT` (block deleting a camera with history — admin UI should
support disabling instead) or `SET NULL` with a nullable column, and note the tradeoff.
**Verify:** attempt to delete a camera with existing attendance rows; confirm the chosen behavior,
not silent data loss.

### 2.8 PPE violations outside any active schedule are silently dropped
`process_frame` only logs attendance — and, by extension, surfaces a compliance status anywhere —
when `db.get_active_schedule(camera_id)` finds a match. A `NON_COMPLIANT` frame with no active
schedule (after hours, a scheduling gap) still gets a response returned to the caller, but nothing
persists or surfaces it anywhere an admin or teacher would see it.
**Fix:** decide explicitly — is that correct (no one's supposed to be in the room outside a
schedule, so there's nothing to log) or should off-schedule violations be recorded/flagged
regardless (e.g. an unsupervised-use alert)? Implement whichever is intended rather than leaving
the current silent-drop as the unexamined default.
**Verify:** post a `NON_COMPLIANT` test frame with no active schedule for that camera; confirm the
chosen behavior (explicitly nothing, or explicitly logged/flagged) rather than just "nothing
happens and no one decided that on purpose."

### 2.9 `AIserver`'s `WORKERS=1` is a real capacity ceiling, not just a config default
Now that `SAFEWATCH_CAMERA_AGENT.md` puts multiple Pi cameras posting sampled frames concurrently
in scope, this stops being theoretical: single-worker FastAPI accepts requests concurrently, but
the actual YOLO26m/InsightFace inference behind each one still serializes on the available
CPU/GPU. Two or more cameras posting on their configured interval can silently back up behind each
other rather than each being processed on schedule.
**Fix:** not a code bug to patch — measure actual sustained frames/second the current hardware can
process, and set each camera agent's `FRAME_INTERVAL_SECONDS` (per `SAFEWATCH_CAMERA_AGENT.md`
§2) with that real number in mind, not a value picked independently of what `AIserver` can keep up
with. Revisit `WORKERS`/multi-process or GPU inference if the measured ceiling is too low for the
number of cameras actually deployed.
**Verify:** with N cameras' agents running at their configured interval simultaneously, confirm
`AIserver`'s actual per-frame processing latency (visible in its own logs — `processing_time_ms`
is already returned per response) stays under each camera's interval, not growing/backing up over
a sustained multi-minute run.

---

## 3. Missing UI that blocks actually running the system (from `Documentation.md` §7)

These aren't bugs in existing code, but without them the product can't be operated end-to-end
through the UI at all — worth fixing in the same pass since "does it function" includes "can an
admin/teacher actually use it":

- **Admin Console: `cameras` page** — the API (`POST /api/cameras`) and the schedule form both
  depend on cameras existing, but there's no page to add one. Empty route folder.
- **Admin Console: `students` page** — same story for `POST /api/students`.
- **Teacher Portal: `schedule` page** — a teacher-scoped view of just their own sessions; empty
  route folder (the API already supports it — `GET /api/schedules` filters by teacher role).
- **Teacher Portal: `students` page** — empty route folder.

Build these as straightforward CRUD/list pages matching the existing implemented pages' patterns
(same `axios` + cookie-JWT + `react-hot-toast` stack already used elsewhere in both apps) — no new
architecture needed, just filling in what the routing already expects.

**Verify each:** an admin can add a camera and a student through the UI without touching the DB or
API directly; a teacher can see their own schedule list and student roster in their portal.

---

## 4. Explicitly out of scope for this pass

- **RTSP-to-AIserver ingestion — now in scope, see `SAFEWATCH_CAMERA_AGENT.md`.** Previously
  external to this repo; now being built as a dedicated Raspberry Pi capture agent per that doc.
- **Admin self-serve signup** — manual SQL seed is by design, not a bug.
- **AIserver's single-machine scaling limit** — architectural, not something to "fix" here.
- **Model retraining pipeline, billing, hosting choice** — unchanged from v1, still out of scope.

---

## 5. Ground rules

- Fix section 1 and section 2 first — they're bugs in what exists. Section 3 is additive but
  still in scope for "make the system actually usable." Section 4 stays untouched.
- Every fix needs its own verification actually run before moving to the next.
- 2.4 and 2.6 involve policy decisions (which schedule wins; what "can't tell" means for
  compliance) — implement a reasonable default but flag it explicitly rather than treating it as
  purely technical.
- Prefer minimal, targeted diffs. Don't restructure files you're not fixing.