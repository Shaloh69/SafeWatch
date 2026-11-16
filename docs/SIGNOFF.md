# SafeWatch — S7 Sign-off

**Date:** 2026-11-13 (first issue; refresh it after the physical test). **Production code:** `9e03966` on the server
PC (vf), `660a063` worker scripts on gk. **Source of every status here:** `docs/PROGRESS.md` (registers, phase tables
with evidence) and the code itself. Where they disagreed, the code was read and the status corrected (marked
**corrected**).

**Two kinds of evidence are kept apart throughout:**
- **Run**: observed on a running system: an HTTP status from the live API, a row in MySQL, a log line, a screenshot of
  the page in Chrome, a test seen failing and then passing.
- **Inspected**: read in the code or a config file only, never exercised.

## 1. Where the system stands

| Area | State | Kind |
|---|---|---|
| Production (vf): API, both dashboards, proxy, MediaMTX, teacher tunnel | RUNNING since 2026-11-11; `9e03966` since 2026-11-13 | Run: 7 services Running, `/health` 200, `:4080` 200, anonymous protected routes 401 through both public URLs |
| Production worker (gk, 19:00–06:00) | RUNNING nightly since 2026-11-11 | Run: tunnel, shares, engines, heartbeat seen in its log. Both first nights its RAM watchdog stopped it early (gk's free RAM, not its own use); the resume fix (`660a063`) is **proven live**: 2026-11-15 03:53 "resumed after RAM stop (2/6)", then a clean 06:00 exit (0) |
| Real camera + Pi + a real class (physical test) | **NOT RUN** | Pi relay proven against a real MediaMTX on the kiosk only |
| Thresholds | **ALL UNCALIBRATED** (§4) | – |
| PPE model | run 1 deployed (OpenVINO on gk) | Run on real footage (n=17 walkers, clip 0081) |
| Automated tests | e2e 30 suites (28 asserting PASS + replays probe), route matrix 57 routes / 274 cases, node 30, pytest 60, worker regression ALL PASS | Run |
| Public repo (S-7) | Still **public** (anonymous `git ls-remote` succeeded 2026-11-13) at `69f7cbc` (2026-08-02); 163 later commits are local only | Run |

## 2. Final registers

### 2.1 Security (13 items)

| ID | Finding | Status | Production | Evidence kind |
|---|---|---|---|---|
| S-1 | Socket.IO unauthenticated, broadcast to all | FIXED | yes | Run (anonymous socket received a student's name before; refused after; teacher B gets nothing of A's) |
| S-2 | MediaMTX open read/publish | FIXED in the production config (publish tailnet only, read/API localhost, HLS/WebRTC off) | yes | Run (only :8554 + 127.0.0.1:9997 listen). Publish-from-tailnet restriction **not exercised** (no Pi yet) |
| S-3 | Teacher routes not scoped to own classes | FIXED | yes | Run (`teacher-scope-api` 31 checks seen failing, then 403s, SQL unchanged) |
| S-4 | Unknown-enroll could relabel any student | FIXED | yes | Run |
| S-5 | No login rate limit | FIXED | yes | Run (10 × 401 then 429) |
| S-6 | Public Supabase crop URLs | FIXED on the production path: crops and clips are local files behind signed short-lived tokens (R-4). The legacy Supabase buckets were never checked | yes | Run (signed crop route in the matrix); buckets: **open, owner to check or delete** |
| S-7 | Public repo vs closed licence | **OPEN**: R-3 decided "private"; the owner has not flipped it. Mitigated: nothing pushed since 2026-08-02 | – | Run (ls-remote) |
| S-8 | CORS `*`; non-constant-time key compare | FIXED | yes | Run (evil.example preflight ACAO `*` → none, local + tunnel) |
| S-9 | Student footage on a public Roboflow project and a link-shared Drive folder | **OPEN (owner)**: outside the repo; the owner must restrict both | – | Run (Drive listing without login) |
| S-10 | Face embeddings in `GET /api/unknowns` | FIXED | yes | Run |
| S-11 | RTSP credentials in `GET /api/cameras` | FIXED | yes | Run |
| S-12 | Every teacher saw the whole roster incl. face thumbnails | FIXED | yes (**corrected**: PROGRESS said "dev"; deployed in `6c1128d`, 2026-11-13) | Run |
| S-13 | Dev API drove the production recorder | FIXED | yes (**corrected**, same deploy) | Run (dev API logs the refusal, no record call) |

**Totals:** 11 fixed (10 in production + S-2 config), 2 open and both need the owner (S-7 repo visibility, S-9
external footage).

### 2.2 Defects (32 items)

| ID | Short | Status | Kind |
|---|---|---|---|
| D-1 | CSV export without auth | FIXED | Run |
| D-2 | Two time conventions (UTC pool vs local wall clock) | **OPEN**: the worker and the API's new code write local wall clock (`APP_TZ`); the API pool still reads with `timezone '+00:00'` and legacy rows used `NOW()`. Not seen wrong on the replays path in e2e, never closed with a test | Inspected |
| D-3, D-4 | Legacy tracklet: attendance only at track end; unbounded memory | **SUPERSEDED (R-14)**: the production worker bounds memory per motion stretch (top-K faces) and writes per walk-by. The legacy `tracklet.py` is not run in production | Inspected (worker path Run via regression) |
| D-5 | PPE taxonomy mismatch, no model deployed | FIXED: one taxonomy file, startup refuses a mismatched model, run-1 model on gk | Run |
| D-6 | No class roster | FIXED (R-1): per-session class lists, roll with absentees, CSV ABSENT rows | Run (**corrected**: in production since `9e03966`) |
| D-7 | Violations by unrecognised people not recorded | FIXED (worker: every walk-by is an event with its own PPE) | Run |
| D-8 | Unknown enroll not one transaction | **OPEN**: `POST /api/unknowns/:id/enroll` still runs separate queries (the R-12 backfill inside it is one transaction) | Inspected |
| D-9 | No schedule recurrence | **OPEN**: R-2 decided (weekly rule), never built. Each class session is created by hand; a new session copies the latest class list | Inspected |
| D-10 | No pagination | **OPEN**: events capped at 500 rows; attendance / unknowns unpaged. Fine at class scale, not at term scale | Inspected |
| D-11 | `WORKERS>1` would split tracking | **SUPERSEDED**: the production worker is one process by design; the legacy `main.py` still takes `WORKERS` and is not run | Inspected |
| D-12 | MediaMTX host networking / `:latest` | **SUPERSEDED**: production runs the native v1.21.3 binary as a service (pinned). `media-server/` (Docker) is bannered as legacy | Run |
| D-13 | Alerts uploaded the full frame | **SUPERSEDED (R-9)**: unsupervised alerts retired | Run (relay refuses the event) |
| D-14 | Enroll did not validate the student id | FIXED in code (404 before the AIserver call) | Inspected |
| D-15 | Deprecated FastAPI `on_event`, `--reload` | **SUPERSEDED**: legacy `main.py` only, not run in production | Inspected |
| D-16 | PPE verdict per frame shared by everyone in it | FIXED (per person, worker) | Run |
| D-17 | One-frame tracks; 3-frame rule unreachable | **RULED**: the worker decodes every frame of a motion stretch at 10 fps, so IoU tracking holds; identity from top-K | Run (regression) |
| D-18 | Small faces lost; people outside the door counted | FIXED (entrance region + face search inside person boxes; faces found 248 → 294 on real footage) | Run |
| D-19 | Frame agent: blocking POST, stale frames | **SUPERSEDED (R-14)**: the Pi only relays | Run (relay on a real MediaMTX) |
| D-20 | Blur ranked on the whole frame | FIXED on the worker path (blur on the face crop) | Run (pytest) |
| D-21 | Unknowns not linked to their class | FIXED | Run |
| D-22 | No class window; processed 24/7 | FIXED (recorder + watcher + worker) | Run |
| D-23 | Unknown kept only its first preview + one embedding | FIXED (s38 `samples`: best K sightings; naming enrolls all) (**corrected**: register said CONFIRMED) | Run (d23 regression ALL PASS) |
| D-24 | Admin id written into teacher FKs | FIXED | Run |
| D-25 | Deleting an instructor erased their classes' records | FIXED (409 while classes exist) | Run |
| D-26 | Every `rtsp://` camera URL rejected | FIXED | Run |
| D-27 | Unknowns shown as "PPE checked after naming" | FIXED | Run |
| D-28 | enrollment-status 500 when AIserver is down | FIXED (503) | Run |
| D-29 | Walk-bys chart colours indistinguishable for colour-blind users | FIXED | Run |
| D-30 | Build-time clock in the dashboard HTML (React #418) | FIXED | Run |
| D-31 | Label tool saved the wrong class ids | FIXED | Run |
| D-32 | Motion stretches overlapped / split one scene | FIXED | Run |

**Totals:** 22 fixed, 7 superseded or ruled by R-14 / R-9, **4 open** (D-2, D-8, D-9, D-10).

### 2.3 Screens

All **27** screens PASS (15 original + 12 new), each against the live dev API with fixture data, every action checked
in SQL, and its Playwright screenshot viewed at 1440×900 in both themes (Teacher Portal also at 390×844). The latest
additions (R-1 roll and class-list editor, 2026-11-13) were read in dark and light. Full list: PROGRESS Register 3.
No screen is FAILED or DEFERRED. **Not covered:** the screens have never shown data from a real camera.

### 2.4 Endpoints

57 routes. `tests/e2e/route-matrix-api.mjs` covers each with 401 / 403 role / 403 owner / 400 / success where they
apply: **274/274** on the dev API, plus a coverage check that fails when a route has no entry (seen failing). Run.

## 3. FAILED and DEFERRED items, with reasons

Nothing is recorded as FAILED. Items not done, and why:

| Item | Status | Reason | Owner |
|---|---|---|---|
| Physical test (S5.1–S5.5): camera, Pi, real class, volunteers | **NOT RUN** | Needs the camera mounted and a Pi; owner's physical step | Owner |
| Calibration of every threshold (S5.3) | **BLOCKED** on the physical test | Thresholds move only on footage from the deployment camera (CLAUDE.md) | Claude, after the test |
| PPE model run 2 (S4.6, steel-toe) | **NOT RUN** | Needs a Kaggle upload (owner's yes) and more proper-shoe data | Owner yes, then Claude |
| R-2 recurring schedules (D-9) | **NOT BUILT** | Decided 2026-11-09, never scheduled into a phase; class lists made it less urgent (a new session copies the last list) | Deferred to after the defense unless the owner asks |
| D-2, D-8, D-10 | **OPEN** | Low risk at class scale; none seen failing on the worker path | Claude |
| S-7 repo private, S-9 footage links | **OPEN** | Settings only the owner can change (GitHub, Roboflow, Drive) | Owner |
| Retention cleanup of event clips (R-5 "for the term") and the old Supabase buckets (S7.3) | **NOT BUILT** for clips; Supabase not used in production | Recordings already expire after 7 days in MediaMTX. Clips are small and kept for the term by policy; a term-end cleanup is a later task | Claude, after the term |
| Named Cloudflare tunnel on an owned domain | **NOT DONE** | No domain; Quick Tunnel URL changes on restart (`prod-url.ps1`) | Owner (needs a domain) |
| Temporary public admin URL | **ON (owner's choice)** | Owner self-testing; turn off with `prod-services.ps1 -Action public-admin-off` | Owner |
| Face enrollment from an uploaded photo in production | **UNAVAILABLE (503)** | Needs AIserver, which production does not run (R-28 RAM). Naming from Unknowns works without it | Decide if the demo needs it |

## 4. Uncalibrated thresholds (all of them)

Every value below is a starting point, not a measurement on the deployment camera. Values read from the code on
2026-11-13.

| Setting | Value | Where | What it decides |
|---|---|---|---|
| `SIMILARITY_THRESHOLD` | 0.40 cosine distance | `app/models/face_recognizer.py` | known student vs Unknown |
| `POSSIBLE_MATCH_THRESHOLD` | 0.55 | same | "possible match" suggestion to the teacher |
| `CONFIDENCE_THRESHOLD` | 0.5 | env default (`engines.py`) | PPE box kept |
| `PER_CLASS_CONFIDENCE_THRESHOLDS` | `{}` (none set) | `app/models/ppe_classes.py` | per-class override |
| `PPE_VIOLATION_MIN_FRAMES` | 3 | `app/reliability.py`, used by `worker/persons.py` | frames before a violation counts on a track |
| `PRESENCE_MIN_FRAMES` | 3 | `app/reliability.py` | legacy path only |
| `MIN_FACE_PX` | 50 px | `worker/walkby.py` | smallest face used for identity (binding limit on real footage, D-18) |
| `MIN_FACE_DET_SCORE` | 0.5 | `app/quality.py` `MIN_DET_SCORE` | face detector confidence |
| `FACE_MIN_BLUR` | 40 | `worker/walkby.py` | sharpness on the face crop |
| `MAX_FACE_YAW` | 45° | `worker/walkby.py` | head turn |
| `IDENTITY_TOP_K` | 3 | `worker/walkby.py` | faces averaged per walker |
| `TRACK_MAX_AGE_S` | 0.7 s | `worker/walkby.py` | tracker gap |
| `REGION_MIN_FRAMES` | 1 | `worker/region.py` | frames inside the entrance region |
| `MOTION_PIXEL_DELTA` / `MOTION_MIN_AREA` | 25 / 0.002 | `worker/media.py` | what counts as motion |
| `MOTION_MERGE_GAP_S` / `MOTION_PAD_S` / `MOTION_FPS` | 1.5 s / 1.0 s / 5 | `worker/media.py` | motion stretches |
| `PROCESS_FPS` | 10 | `worker/process.py` | frames analysed per second of motion |
| `MOTION_THRESHOLD` | 25.0 | `raspi-camera-agent/capture_agent.py` | legacy agent only (not run) |

**Ruled, not calibration knobs:** `DETECTION_LEAD_MINUTES` 30 (R-10), re-entry gap 300 s, `WORKER_WINDOW` 19:00–06:00
(R-28), gk RAM stop 3.2 GB / resume 4.5 GB (guest rule).

## 5. Run versus inspected, by area

| Area | Run | Inspected only |
|---|---|---|
| Recording window | API recorder logic in node tests; real MediaMTX segments parsed (kiosk) | Production recorder has never recorded a real class (no camera) |
| Worker | Synthetic regression video end to end; pytest 60; real footage 0081/0084 for PPE and face finding; production runs on gk with an empty queue | Never processed a production class |
| Identity | Gate and top-K on real footage (faces found); naming → recognised next time in the regression | Real recognition accuracy (needs enrolled volunteers on the deployment camera) |
| API access control | Every route × role × owner on the live dev API (274 cases); key attacks in production (401 via both URLs) | – |
| Dashboards | 27 screens, both themes, real API, SQL-checked actions | Real-camera data |
| Production ops | release / update / migrate / services, each G8 seen; r1 migration applied and rollback rehearsed on dev | `prod-migrate -Rollback` on production (never needed) |
| gk resume after a RAM stop | Fake-worker test on gk (3 cases); live night 2026-11-14/15: resumed (2/6), clean 06:00 exit | – |
| Pi | relay.sh against a real MediaMTX (kiosk) | A real Pi, Tailscale publish restriction, camera stall |

## 6. S7 phase boxes, ruled 2026-11-13

| Box | Ruling | Superseded by |
|---|---|---|
| S7.1 pm2 + Docker MediaMTX + AIserver per DEPLOYMENT.md | **Superseded, done another way**: NSSM services | `deploy/server-pc/prod-services.ps1`; seen Running |
| S7.1 five Cloudflare hostnames checked from outside | **Superseded**: one Quick Tunnel to the teacher origin (AIserver, media and admin never public) | `proxy.js`; checked through the public URL from the laptop (401/404 as designed) |
| S7.1 remote admin over Tailscale SSH | **Done** (OpenSSH over Tailscale, used every session) | `deploy/server-pc/README.md` |
| S7.2 composite indexes | **Done**: production was initialised from `schema.sql` (2026-11-09), which has both | `server/database/schema.sql` lines 195, 273 |
| S7.2 S3 schema changes with a written rollback | **Done** for every applied migration (s30b, s37, s38, s39, r1: each file ends with its undo; `prod-migrate -Rollback`). The "violations" table of the old plan is the `events` table | `deploy/server-pc/prod-migrate.ps1` |
| S7.3 `cleanup_storage.py` dry run then schedule | **Superseded**: Supabase is not used in production; clip cleanup per term not built (§3) | – |
| S7.3 MediaMTX `recordDeleteAfter` = R-5 | **Done**: `7d` | `deploy/server-pc/mediamtx.yml` |
| S7.4 Documentation.md truth pass, README re-verified | **Done** 2026-11-13 | `Documentation.md`, `README.md` |
| S7.4 AUDIT_LOG entry | **Done** 2026-11-13 | `AUDIT_LOG.md` |
| S7.4 this file | **Done** (first issue; refresh after the physical test) | – |
