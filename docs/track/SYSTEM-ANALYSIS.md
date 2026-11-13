# SYSTEM-ANALYSIS.md — Full System Analysis, 2026-10-19

Written from a full read of the code at `7c34fa7` plus 34 uncommitted dashboard files. **Nothing
here was observed on a running system.** Each finding carries a status:

- **CONFIRMED (code)**: the defect follows directly from the code as written. It still needs an
  on-screen or on-wire reproduction before it can be called fixed.
- **SUSPECTED**: depends on runtime state that wasn't checked (DB settings, a library default, the
  host OS). S0 verifies these first.

The repo wins over this file. When S0 or later work finds an entry wrong, correct it here with a
date. Don't delete it.

---

## 1. What the system is, in one paragraph

A Pi per camera reads RTSP, checks for motion locally, and POSTs a JPEG to AIserver
`/api/frame/process` every `FRAME_INTERVAL_SECONDS` (2s), or every 0.5s for 10s after motion. Each
frame then goes through four steps:
1. YOLO PPE detection on the whole frame.
2. InsightFace detects faces, which feed a per-camera SORT tracker. Person boxes feed a second
   tracker.
3. When a face **tracklet ends**, it is identified once from its best-quality frame. Its PPE verdict
   is aggregated across the tracklet (a violation must hold for 3 frames).
4. A known face during an active schedule produces an `attendance_logs` row, de-duplicated within
   300s. An unknown face produces a `unknown_detections` row with crops in Supabase. A
   non-compliant person with no active schedule produces an `unsupervised_alerts` row.

AIserver then POSTs to APIserver `/api/internal/events`, which calls `io.emit()` to every connected
socket. Teachers name unknown faces, and that enrolls them instantly.

## 1a. Architecture decision: record → process → replay (R-14, DECIDED by the user 2026-10-19)

**No live feed. No real-time requirement.** The host PC has **no GPU**, and the user is fine with
output taking a while. Dashboards show **replay clips at timestamps, with bounding boxes already
drawn**, labelled with the student (or Unknown) and their PPE, for each person who walked past.

**New flow:**
1. **Capture.** The Pi relays RTSP to MediaMTX (`raspi-camera-agent/relay.sh`, `-c copy`, already
   built). MediaMTX records fmp4 segments **only during the class window**
   (`services/recordingScheduler.js`, already built). This needs the lead time (R-10) and the D-2
   timezone check.
2. **Process (new, offline).** A single-worker job reads each **finished** segment. A cheap motion
   pass finds the stretches where someone is in view. Only those stretches are decoded at a high
   rate (≈10–15 fps, every frame if CPU time allows). Then: SCRFD + ArcFace + YOLO PPE, tracking
   over **consecutive** frames, identity from the best frames, per-person PPE.
3. **Output.** One **event** per walk-by: start/end timestamp, camera, schedule, student id or an
   Unknown id, PPE result, best face and person crops, a short clip (≈2 s before to ≈2 s after),
   and per-frame **box annotations as JSON**. That event writes the attendance row or the Unknown
   row (rules in §4b unchanged).
4. **Replay.** The dashboard lists events per class on a timeline. Clicking one plays the clip,
   with boxes and labels drawn **in the browser** on a canvas over the `<video>`, from the JSON.

**Why draw boxes in the browser rather than burning them into the video (R-15, recommended):** when
a teacher names an Unknown, every past clip relabels instantly, with no re-encoding. It also keeps
only one stored copy of each clip, and can show or hide PPE boxes.

**What this fixes or retires:**
| Before | After |
|---|---|
| D-17 walkers break into one-frame tracks, 3-frame PPE rule unreachable | **Largely solved**: a recording gives every frame, so a walker yields dozens of consecutive frames and IoU tracking holds |
| D-19 agent's blocking POST, stale frames | **Retired**: the frame-posting `capture_agent.py` isn't used. The Pi only relays |
| D-22 "Pi sleeps outside window" | **Becomes** "record and process only inside the window (start − lead → end)" |
| D-3 attendance only when a tracklet ends | **Natural**: in batch, every track has an end |
| S-2 public live HLS | **Shrinks**: drop the public `media.*` hostname. Clips are served only through authenticated APIserver routes |
| Live Cameras pages (both apps) | **Replaced by Replays** |
| Real-time socket push | Optional: "processing finished / new Unknowns to name" notifications |
| `/api/frame/process` | Kept as a test and debug entry point, not the production path |

**New risks this creates:**
- **Storage.** About 1.3–2.7 GB per camera per 1.5-hour class at 1080p (estimate). Keep full
  recordings for a short time and event clips for longer (R-5, now two windows).
- **Keeping up.** Processing must finish before the next day's classes. Track the backlog: if it
  grows day over day, lower the decode fps or crop harder.
- **Privacy.** Stored video of minors. Access control, retention and P1 matter more, not less.
- **Partial segments and crashes.** Jobs need a state in the DB (queued / processing / done /
  failed) so a restart resumes them without double-logging. Use idempotent event keys (camera,
  segment, track).

## 2. Inventory

| Piece | Size | State |
|---|---|---|
| AIserver (`server/AIserver/app`) | ~1.9k lines Python | Pipeline complete. **No model deployed** (`models/` is empty) |
| APIserver (`server/APIserver/src`) | ~1.1k lines JS, 28 routes | Complete. Validation and central error handler in place |
| Schema (`server/database/schema.sql`) | 7 tables | No roster table. Composite indexes not applied to production |
| Admin Console | 8 screens | Design redo in progress (uncommitted) |
| Teacher Portal | 7 screens | Design redo in progress (uncommitted) |
| raspi-camera-agent | capture agent + relay + systemd | **Never run on a real Pi** |
| media-server | MediaMTX compose | Tested in Docker with a synthetic push only |
| Training (`scripts/`) | extract, merge, bootstrap, label tool | Bootstrap run **stopped at epoch 32/60** (mAP50 0.735, last write 2026-08-02) |
| Tests | — | **Zero** |
| Git | `main` is 15 commits ahead of `origin/main`. 34 modified and 13 untracked files | Most of the recent work exists on one disk only |

## 2a. The AI stack

All offline on the host PC. No cloud AI and no LLM. `DEVICE=cpu` by default
(`onnxruntime-gpu` is in `requirements.txt` for a CUDA box).

| Job | Model | Code |
|---|---|---|
| PPE detection | **Ultralytics YOLO26m**, fine-tuned (`scripts/yoloTraining/train.py` starts from `yolo26m.pt`) | `app/models/ppe_detector.py`. No weights deployed (D-5) |
| Face detection | **SCRFD-10G** (`det_10g`, InsightFace `buffalo_l` pack), `det_size=(640,640)` | `app/models/face_recognizer.py` |
| Face recognition | **ArcFace ResNet-50** (`w600k_r50`), 512-d L2-normalised embeddings, cosine distance ≤ 0.40 match, ≤ 0.55 possible match | same |
| Head pose | `buffalo_l` 3D landmark model (`1k3d68`) → pitch/yaw/roll | ranks frames in `app/quality.py` |
| Tracking | **SORT** (Kalman filter + box-overlap matching), hand-written | `app/tracking.py` |
| Motion trigger | Frame differencing, not AI | `raspi-camera-agent/capture_agent.py` |

## 3. Security and privacy register (S-n): fix immediately

| ID | Finding | Evidence | Status |
|---|---|---|---|
| **S-1** | **Socket.IO is unauthenticated and broadcasts to everyone.** Any client that knows the public API hostname can connect and receive every `attendance:marked`, `unknown:detected` and `safety:unsupervised_alert` event, with student names and face-crop URLs | `APIserver/src/index.js` (`new Server(server,{cors:{origin:'*'}})`, no `io.use` auth). `routes/internal.js` calls `req.io.emit` to all | CONFIRMED (code) |
| **S-2** | **Live classroom video may be publicly readable.** `mediamtx.yml` has no `authInternalUsers` block, so MediaMTX's defaults apply, and `media.<domain>` is exposed through the tunnel. The defaults may also allow anyone who can reach :8554 to **publish** to a camera path | `media-server/mediamtx.yml`, `cloudflare/config.yml:34` | SUSPECTED. Verify against the pinned MediaMTX version's defaults (the image is `:latest`, unpinned) |
| **S-3** | **Teacher access isn't scoped to the teacher's own classes.** Only `GET /api/schedules` filters by teacher. These all accept any `schedule_id`: `GET /attendance`, `/attendance/export`, `/attendance/summary/:id`, `GET /schedules/:id`, `POST /attendance/manual` (a teacher can mark anyone present in anyone's class). `GET /unknowns` and `/alerts` are global | `routes/attendance.js`, `routes/schedules.js:30`, `routes/unknowns.js:9` | CONFIRMED (code); reproduced live + **FIXED 2026-11-11** (`services/access.js`; enroll/instructor on another teacher's Unknown and the attendance summary were also open; `tests/e2e/teacher-scope-api.mjs`) |
| **S-4** | **Recognition can be poisoned through unknown-face enroll.** `POST /unknowns/:id/enroll` with `existing_student_id` attaches the CCTV-quality embedding to **any** student and, if `name` is sent, overwrites their name and number. There is no quality check on that embedding and no undo | `routes/unknowns.js:43-76` | CONFIRMED; reproduced live + **FIXED 2026-11-11** (also via PATCH /students/:id/name and enroll-face; teacher = own students only; quality gate = the worker's `walkby.py`; admin undo `DELETE /students/:id/embeddings/:eid`) |
| **S-5** | No rate limiting on `/api/auth/*/login` | `routes/auth.js`. Carried from `AUDIT_LOG.md` 2026-08-02 | CONFIRMED (carried) |
| **S-6** | Face and person crops are served from **public** Supabase URLs (`get_public_url`), and S-1 broadcasts those URLs | `server/AIserver/app/storage.py` | CONFIRMED (code). Bucket visibility still to check |
| **S-7** | **The repo is public, but the README says "closed, all rights reserved"** for a system that holds minors' biometrics. Secret sweep of tracked files: **clean**. The untracked `.claude/settings.json` contains local Docker test passwords (`testpass123`, `local-test-mediamtx-password`), so don't commit it as is | `git -c credential.helper= ls-remote` succeeded anonymously | CONFIRMED. **Ruling needed:** make the repo private, or accept public |
| **S-8** | CORS `*` on both servers. One shared `INTERNAL_API_KEY` is held by every Pi, AIserver and APIserver, so a stolen Pi lets someone post frames, enroll faces and push socket events | `app/main.py:40`, `index.js:31` | CONFIRMED; **FIXED 2026-11-11** (CORS allowlist / none on AIserver; constant-time key compare). The stolen-Pi case is gone with R-14: the Pi only relays video and holds no key |
| **S-12** | **Every teacher could read the whole school's roster with face thumbnails.** `GET /api/students` and `/:id` returned `s.*` (thumbnail = a crop of a minor's face, enroller, first camera) for every student to any teacher; `GET /:id/enrollment-status` was unscoped. Found 2026-11-12 while building the S1.2 route matrix | `routes/students.js` (no role/owner filter on the two GETs) | **FIXED 2026-11-12 (dev)**: own students in full, other named students a name-only directory (Mark present needs it: no R-1 rosters), other classes' placeholders dropped; enrollment-status own-only |
| **S-13** | **The dev API on the server PC drove the production recorder.** `services/mediamtx.js` defaulted to `http://localhost:9997`, and the dev `.env` on vf named it too; on that PC it is the production MediaMTX, so the dev recording scheduler switched production camera paths on and off from fixture schedules. Found 2026-11-12 (dev API log; no production recording resulted: no camera/publisher yet) | `services/mediamtx.js` (default URL), vf dev `.env` | **FIXED 2026-11-12 (dev)**: no default; `MEDIAMTX_RECORD_ROOT` ownership check (the recorder's recordPath must lie under it) before every recorder call; a `_dev` DB must declare it |

## 4. Defect register (D-n)

| ID | Finding | Evidence | Status | Severity |
|---|---|---|---|---|
| **D-1** | **CSV export is broken in both apps.** The button is an `<a href>` (admin) or `window.open` (teacher), so no `Authorization` header is sent. The token lives in a cookie, and `requireAuth` only reads the header, so the result is a 401 | `adminConsole/.../attendance/page.tsx:51`, `teacherPortal/.../attendance/page.tsx:98`, `middleware/auth.js` | CONFIRMED (code) | High: a headline feature |
| **D-2** | **Schedule matching may be off by the timezone offset.** `get_active_schedule` compares local `session_date/start_time` with MySQL `CURDATE()/CURTIME()` in the **DB server's** zone, and Aiven defaults to UTC. APIserver's pool is pinned to `+00:00`. If the zones differ, no schedule is ever active during the real class: no attendance is logged, and every violation becomes "unsupervised" | `server/AIserver/app/db.py:209-245`, `APIserver/src/db.js:30` | SUSPECTED. Run `SELECT @@global.time_zone, @@session.time_zone, NOW()` on Aiven | Critical if true |
| **D-3** | **Attendance is written only when a tracklet ends.** Walkers' tracks end quickly, so this mainly hits people who **linger** in view: they aren't logged, and no live event fires, until they leave or are lost for `max_age=3` frames. Tracklets still open when the camera stops posting finalize on the next frame, which can be in the **next** session and get attributed to the wrong schedule | `app/tracklet.py` (`just_ended`), `app/tracking.py:166` | CONFIRMED (code) | High |
| **D-4** | **Tracklet memory is unbounded.** Every `FrameRecord` keeps the full JPEG for the life of the track; `_PersonFrame` does the same. At 2s cadence a 2-hour track holds about 3,600 frames per camera | `app/tracklet.py` `FrameRecord.image_bytes`, `app/presence.py` | CONFIRMED (code). Measure the real footprint | High (OOM on the host) |
| **D-5** | **The PPE class lists disagree everywhere, and no model is deployed.** `ppe_detector.CLASSES` is the old 10-class set (`eyeshield/legs/steel-toe/torso` plus `head`, `person`) with **no helmet**. A0 specifies 5 pairs including helmet. The bootstrap model has 5 presence-only classes and **no `person`**. The README claims helmet checking. `server/AIserver/models/ppe.pt` doesn't exist. Nothing checks `model.names` against `CLASSES` at load, so a mismatched model silently makes every frame `UNKNOWN` | `app/models/ppe_detector.py:9-49`, `scripts/bootstrap/merge_bootstrap_dataset.py:63`, `docs/specs/SAFEWATCH_MODEL_TRAINING.md` A0 | CONFIRMED (code) | Critical: PPE checking doesn't function today |
| **D-6** | **There is no class roster.** `/attendance/summary` treats every enrolled student in the school as the roster for every schedule, so "absent" means nothing once there is more than one class | `routes/attendance.js:93-128`, schema has no schedule↔student table | CONFIRMED (code); **reproduced live 2026-11-13** (a class with no attendance returned every enrolled student as its roll); **FIXED (dev) 2026-11-13**: R-1 `schedule_students` per session, summary against it, no list = nobody absent; admin editor + roll UI in both apps | High (ruling) |
| **D-7** | **PPE violations by unrecognised people during a class are never recorded.** The unknown path stores no `ppe_status`. The faceless-presence path only runs when there is **no** active schedule | `app/main.py:385-437, 523` | CONFIRMED (code) | High (safety gap) |
| **D-8** | Unknown enroll runs as 4 separate writes with no transaction. A failed cache refresh is swallowed (`.catch(() => {})`), so the newly named face isn't recognised until AIserver restarts. Other pending rows of the same face stay pending | `routes/unknowns.js:37-99` | CONFIRMED (code) | Medium |
| **D-9** | Schedules are one-off rows (`session_date`) with no recurrence, so an admin has to create every meeting of every class by hand | `schema.sql` `schedules`, `routes/schedules.js` | CONFIRMED (code) | Medium (ruling) |
| **D-10** | List endpoints aren't paginated (`/attendance`, `/alerts`, `/unknowns`) and grow without limit | routes | CONFIRMED (code) | Medium |
| **D-11** | `WORKERS` is exposed as a config knob, but AIserver's state lives in process memory (see CLAUDE.md), so raising it is a trap | `.env.example`, `Dockerfile` CMD, `app/main.py:74-92` | CONFIRMED (code) | Medium. Fix by guarding at startup |
| **D-12** | MediaMTX uses `network_mode: host` (limited or beta on Docker Desktop for Windows) and the unpinned `bluenviron/mediamtx:latest` | `media-server/docker-compose.yml` | SUSPECTED (host OS) | Medium |
| **D-13** | Unsupervised alerts upload the **full frame** rather than the crop C1b specifies, under folder `student_0/` | `app/main.py:496-499, 533` | CONFIRMED (code) | Low |
| **D-14** | `/api/faces/enroll` doesn't check that `student_id` exists, so a bad ID hits the FK and returns a 500 | `app/main.py:573` | CONFIRMED (code) | Low |
| **D-15** | `@app.on_event("startup")` is deprecated in FastAPI. `start.bat` for AIserver runs `--reload` | `app/main.py:193`, `server/AIserver/start.bat` | CONFIRMED | Low |
| **D-16** | **PPE is judged per frame, not per person.** Every face in a frame inherits that frame's single PPE verdict, so when students walk in together, one student's missing helmet is logged against all of them | `app/main.py:325-326` (`ppe_result["compliance_status"]` for every face), `app/tracklet.py` docstring | CONFIRMED (code) | **Critical**: wrong person blamed |
| **D-17** | **A walker's frames break into one-frame tracks.** Samples are 0.5s apart, or more (D-19), and SORT links boxes only when they overlap by IoU ≥ 0.2. A walking face moves further than its own width between samples, so most samples start a **new** track. That loses best-frame selection, and makes `PPE_VIOLATION_MIN_FRAMES=3` unreachable: a walker's violation ends as `UNKNOWN` and is **never logged** | `app/tracking.py:166` (`iou_threshold=0.2`, `max_age=3`), `app/reliability.py` | CONFIRMED (logic). Size depends on direction of travel (§4a) | **Critical** for walk-past |
| **D-18** | **Small faces get shrunk away.** SCRFD runs at `det_size=640`, so a 1920×1080 frame is shrunk 3× first. A 60px face at 4–5 m becomes about 20px, which is the edge of reliable detection | `face_recognizer.py:36` | SUSPECTED. Measure face pixel size on the real camera | High |
| **D-19** | **The camera agent sends fewer, older frames than configured.** `post_frame()` waits for AIserver's full answer inside the capture loop, so the burst rate is really 1/(max(0.5s, round trip)), and CPU inference plus the tunnel can take over 1s. Frames go out at full resolution, JPEG quality 95. Separately, reading one frame every 0.5s from a 25–30 fps RTSP stream lets FFmpeg's buffer fill (`CAP_PROP_BUFFERSIZE` is often ignored), so the posted frame can be **seconds old** and the motion check compares stale frames | `capture_agent.py:118-132, 176, 199-203` | CONFIRMED (blocking post). SUSPECTED (staleness): check with a clock in view of the camera | High |
| **D-20** | **Frames are ranked by whole-frame sharpness.** `frame_quality_score` measures blur on the **entire frame**, the same value for every face in it. Motion blur on the walking face itself doesn't affect which frame is picked | `app/tracklet.py:131` → `quality.blur_score(image_bgr)` | CONFIRMED (code) | Medium |

## 4a. Walk-past analysis: students do not stop for the camera

**The budget.** A student walks at about 1.2–1.5 m/s. In a typical field of view a face is usable
(close enough, sharp enough, within about 30° of frontal) for roughly **1–1.5 s**. With the 0.5s
burst, which D-19 slows further on CPU, that is **1–3 frames per student per pass**, and the first
frame waits on motion detection (another ≤0.5s). The whole pipeline (tracklets, best-frame
selection, 3-frame confirmation) was designed around several frames per person. Today a walker
usually gets one.

**What that does, stage by stage:**
| Stage | Behaviour for a walker today | Finding |
|---|---|---|
| Sampling | 1–3 frames, possibly stale | D-19 |
| Detection | Small faces lost after the 3× shrink | D-18 |
| Tracking | Each sample starts a new track | D-17 |
| Identity | Decided from one frame, ranked on whole-frame blur | D-17, D-20 |
| PPE | Frame-level verdict shared across a group; the 3-frame rule never met → `UNKNOWN` | D-16, D-17 |
| Attendance | A single good frontal frame still logs the student. Unreliable rather than broken | — |

**Where the camera goes matters more than any code.** These are recommendations for S5, to rule on
with the user:
1. **At a choke point, with students walking toward the camera, not across it.** Walking toward it
   keeps the face frontal for several metres, and frame-to-frame movement is mostly growth in size
   rather than sideways shift, so tracking holds up. Walking across gives side-on faces and the
   biggest jumps between frames.
2. **Tilt ≤15°, mounted about 2.0–2.2 m high** (MODEL_TRAINING C1a). Enrol the "down" photo at that
   same angle.
3. **Fast shutter (1/250 s or faster) and enough light.** Motion blur is a camera setting before it
   is a model problem.
4. **Face size vs full body is a trade-off.** Boots and the suit need the whole body in frame;
   recognition needs about 80px or more of face. Consider **two views per entrance**: a narrow one
   for faces at the door, a wide one for PPE. Or one higher-resolution camera with a region of
   interest.

**The actual mounting (user, 2026-10-19):** the camera is **beside the entrance, facing it**.
Students walk **toward** it, then **pass by** it. That gives a recognition zone and a dead zone:
- **Approach (good):** with the camera offset d ≈ 1 m from the walking line, yaw ≈ atan(d / distance):
  about 14° at 4 m, 18° at 3 m, 27° at 2 m. Frames from roughly **2.5–5 m** away are near-frontal,
  and the box grows instead of jumping sideways, so tracking holds.
- **Pass-by (useless for identity):** inside about 1.5 m, yaw climbs to 45–90° (profile) and the
  face leaves the frame. Ranking frames by frontality already discounts these. Don't try to make
  them work.
- **Pixels in the zone** (estimates; measure in S5.2): a face is about 15 cm wide. At 4 m, a 1080p
  camera covers ≈36 px of face with a 90° lens, ≈63 px with 60°, ≈87 px with 45°. A 4 MP sensor
  (2560 px) at 60° gives ≈84 px. Aim the camera so faces reach **≥ 60–80 px** at 3–5 m. A 60° lens
  at 4 m still fits a full body in frame (≈2.6 m of height), so the same zone serves PPE.
- **Backlight:** a camera facing a doorway often sees bright daylight behind the students, which
  turns faces into silhouettes. Use WDR/backlight compensation or add lighting on the inside.

**Sampling target (asked 2026-10-19: "take as many images as possible?"):** as many **useful**
frames as the server can process, not raw maximum. Target about **6–15 good frames per walk-by**
(roughly 4–8 fps across a 1.5–2.5 s approach).
- The Pi reads every frame, scores sharpness on the entrance region, and sends the sharpest frame
  per time slice, cropped. It bursts only on motion and only in the class window.
- The send rate is capped at AIserver's measured throughput (S5.4). If the server is short, run
  face ID on every burst frame and PPE on every second one.
- Neighbouring 25–30 fps frames are near-duplicates, and frames from the pass-by are profile, so
  neither adds anything.
- A CUDA GPU on the host raises the ceiling a lot. Record whether one exists in S0.2.

## 4c. Face cropping, zooming, and low-quality crops (asked 2026-10-19)

**The pipeline already crops the face before identifying it.** `FaceAnalysis.get()` runs SCRFD to
find the face and its **5 landmarks** (eyes, nose, mouth corners). It then **aligns** the face
(rotate, scale, shift to a fixed template) into a 112×112 crop, and only that crop goes into
ArcFace. Nothing extra needs adding for the "cut only the face" step.

**A YOLO `face` class (R-13).** It doesn't help identification. A YOLO box has no landmarks, so it
can't produce the aligned crop ArcFace was trained on, and SCRFD would re-detect inside the crop
anyway. SCRFD is a dedicated face detector trained on a large face dataset; a face class trained on
a few hundred images won't beat it. Where it **can** help: tying a face to its person box inside the
PPE model, for per-person PPE (D-16). Even then, `app/crops.py` already matches each SCRFD face to
the person box that contains it. **Recommendation:** remove the class from the PPE dataset, unless
there's a person-association reason the containment match doesn't cover. If it stays, it must be in
`ppe_detector.CLASSES` (D-5) or the startup class check fails.

**"Zooming" adds no information.** Enlarging a 30 px face to 112 px gives ArcFace a blurry
112 px face. What matters is the number of **real pixels on the face in the original frame**. Rough
behaviour of ArcFace-type models (to confirm by calibration):

| Face width in original frame | Expected identification |
|---|---|
| ≥ 80 px, sharp | Reliable |
| 50–80 px | Usable, more misses and borderline matches |
| < 40–50 px, or motion-blurred | Unreliable |

**The risk isn't only misses.** Very low-quality faces tend to produce **similar-looking embeddings
to each other**, so two different blurry students can match each other. That's worse than calling
someone Unknown.

**What to do:**
1. **Get more pixels at capture.** Lens and resolution so faces are ≥ 60–80 px in the recognition
   zone (above); shutter at 1/250 s or faster.
2. **The right kind of zoom: crop the region, not the face.** Before detection, cut the
   entrance-approach area out of the **full-resolution** frame and detect on that, instead of
   shrinking the whole 1080p frame to 640 (D-18). Same compute, about 3× more pixels per face.
3. **A quality gate before identifying.** Minimum face size (start at about 50 px, calibrate),
   detection confidence, blur measured **on the face crop** (D-20), and yaw. Frames below the gate
   can still extend a track, but they never decide identity or become an Unknown's preview or
   enrolment sample.
4. **Identify from the best few frames together** (the top-K mean, S3.7) rather than one.
5. **Enrol from the same camera.** Embeddings collected from real walk-bys (D-23's accumulation)
   match future walk-bys better than a phone selfie does.
6. **Calibrate on real walk-bys** (S5.3 and S5.5): measure the match rate against face pixel size,
   and choose the minimum size from the data.

**Pipeline fixes (S3.7), all keeping the tracklet architecture:**
- **Agent:** a reader thread that drains RTSP continuously, an asynchronous send queue that drops
  the oldest frame, crop or shrink to the walkway before encoding at JPEG ≈85, and a burst rate set
  from S5.4's measured throughput.
- **Tracking:** match on the **ArcFace embedding already computed** as well as box overlap (the
  DeepSORT idea, almost free here), with `max_age` measured in seconds rather than frames.
- **Identity:** a quality-weighted mean of the top-K embeddings in a track (the C1a spec), with one
  high-quality frame still allowed to identify.
- **PPE:** assign PPE item boxes to the **person box** that contains them (`app/crops.py` already
  matches faces to person boxes), and aggregate per person-track. Base walk-past confirmation on
  agreement across the frames that exist rather than a fixed 3-frame count. The count value itself
  stays a measured threshold.
- **Detection:** `det_size` 1280, or detection on a walkway crop.
- **Quality:** blur measured on the face crop.

**The thesis metric.** A walk-through protocol (S5.5): N volunteers × M passes at normal pace, with
and without each PPE item. Report the recognition rate per pass, frames per pass, how often a
pass splits into several tracks, PPE recall and precision per class, and wrong-person
attributions. This is the number that shows whether SafeWatch works.

## 4b. Detection rules (user, 2026-10-19), and how the code compares

**The rules, as the user stated them:**
1. **Every new face starts as Unknown.** Nobody is identified until a teacher has named them.
2. **Detection runs only around a scheduled class.** For a class from 7:30 to 9:00, detection starts
   around **7:00** (a lead window before the start) and stops at the end. No schedule means no
   detection.
3. **Unknown students still get their PPE checked**, proper or improper, exactly like known ones.
4. **Teachers name unknowns from an image preview**, and the system then recognises that student
   the next time they walk past.

| Rule | Code today | Gap |
|---|---|---|
| 1 Unknown first | A face not within 0.40 of any embedding becomes a pending `unknown_detections` row. A borderline face (0.40–0.55) stays Unknown with a suggested name | **Met.** Keep it: nothing is ever auto-named |
| 2 Class window | AIserver processes **every frame at all hours**. Unknowns are created outside classes. The active-schedule check is `start_time ≤ now ≤ end_time`, with no lead window. The Pi posts around the clock | **D-22** |
| 2 Class window | `unknown_detections.schedule_id` is **always NULL**. The Pi sends only `camera_id`, and `main.py:417` saves the request's `schedule_id` field instead of the class it just looked up | **D-21** |
| 3 PPE for unknowns | Unknown rows store no `ppe_status` or `violations`. Faceless violations are recorded only **outside** a schedule | **D-7** (now a stated requirement) |
| 4 Name from preview | The Teacher Portal unknowns page shows face + person crops and offers a one-click confirm for a suggested match | **Met**, but see **D-23** for recognition next time |
| 4 Recognised next time | A repeat walk-by matched to a pending unknown is **thrown away**: no better preview and no extra embedding. Naming enrolls **one** embedding taken from **the first** (often blurry) frame | **D-23** |

**Policy change this makes (R-9, decided by the user):** detection only in class windows **retires
the unsupervised-alert path** (Functionality §2.8). A non-compliant person outside any class is no
longer recorded. That is privacy-positive (no watching outside class), but it gives up the
"someone using machines unsupervised" signal. Recorded so it's a known choice, not an accident.

| ID | Finding | Evidence | Status | Severity |
|---|---|---|---|---|
| **D-21** | Unknown detections are never linked to their class (`schedule_id` NULL), which breaks scoping unknowns to the teacher, backfilling attendance, and per-class review | `capture_agent.py:122` (`data={"camera_id"}` only), `app/main.py:417` | CONFIRMED (code) | High |
| **D-22** | No detection window: no lead time, frames processed and unknowns created outside any class, and the Pi never sleeps | `app/db.py` `get_active_schedule`, `app/main.py:254-364` | CONFIRMED against the stated requirement | High |
| **D-23** | An unknown keeps its first preview and a single embedding. Later, better walk-bys of the same face are discarded, so a teacher names a weak sample and recognition next time is poor | `app/main.py:391-395`, `routes/unknowns.js:79-82` | CONFIRMED (code) | **High** (it's the "remember them" requirement) |

**Fix direction (S3.8):**
- **The window lives in one place:** `get_active_schedule` matches
  `start_time − DETECTION_LEAD_MINUTES ≤ now ≤ end_time`. Outside a window, `/api/frame/process`
  returns `{active:false, next_window_at}` **before running any model**, and the Pi sleeps until
  that time.
- **Back-to-back classes** on one camera (9:00–10:30 after 7:30–9:00): the lead window is clipped at
  the previous class's end (R-11). With a roster (R-1), arrivals can be attributed by roster instead.
- **Unknown PPE:** `ppe_status` and `violations` on `unknown_detections`, per person (D-16), shown in
  the preview card.
- **Unknown accumulation:** a repeat sighting matched to a pending unknown updates the preview when
  its crop scores higher, and adds its embedding (keeping the top-K by quality). Naming enrolls all
  K. That's what makes "recognise them next time" work for walkers.
- **On naming** (R-12): turn that class's unknown sighting into an attendance row for the student.

## 4d. Dataset analysis (2026-11-09)

Statistics from every label file, 2 frames viewed, and 1 frame with its labels drawn on and
checked. The class list is in `CLASSES.md`.

**Real footage (datasets 1–3): 321 images, 3,719 boxes, 1920×1080.**
- **Effectively 3 short clips** (`dji_0378/0379/0380`, a DJI camera). Frames are numbered
  consecutively, so neighbours are near-duplicates. Real diversity is far below 321.
- **All 321 are in `train`; there's no valid or test split**, so no score can be measured. Splits
  must go **by clip**. A random split leaks near-duplicate frames into validation and inflates the
  score.
- **Filmed in an outdoor residential alley**, not the workshop entrance. The background, light and
  angle all differ from deployment. Footage from the real entrance is needed before the model can
  be trusted there.
- **Objects are tiny:** boots median 36–54 px wide, goggles 33–60 px, and 21% of all boxes cover
  under 0.1% of the image. At YOLO's default `imgsz=640` they shrink 3× to about 12–20 px. **Train
  and infer at `imgsz=1280`** (fine on a Kaggle GPU), or tile.
- **Unbalanced:** `steel-toe_proper` 82 vs improper 599; `eyeshield_proper` 143 vs 340. The model
  will lean toward "improper". More footage of people wearing the gear properly is needed.
- **No helmet and no vest examples.** `torso` marks the coverall top (CLASSES.md Q1).
- **Label quality** on the checked frame (23 boxes): consistent and tight. One frame isn't a
  sample, so check more during the rename (S4.1).
- **Faces here are about 20–30 px** (people at roughly 10 m). Fine for PPE, useless for face
  recognition.

**Bootstrap set: 8,099 images, 42,785 boxes.** Good on boots, vest, eyeshield and helmet; weak on
`suit` (770); no `person`; presence only. A good starting point for transfer learning on Kaggle.

**Bottom line:** trainable, but on its own the model would do well on the alley and poorly at the
workshop. The biggest gain is **footage from the real entrance**, annotated by S4.5.

## 4e. Face recognition feasibility test on real footage (2026-11-09)

Ran `buffalo_l` (SCRFD + ArcFace) from `server/AIserver/.venv-test` on the take-2 set: 100 portrait
1080×1920 frames from `DJI_…0083`, 156 hand-labelled `Face_front` boxes. Scripts and outputs are in
the session scratchpad only (P1). Nothing committed.

| Measure | Result |
|---|---|
| Face found: whole frame at det 640 (current code) | 144 / 156 (**92%**) |
| Face found: SCRFD on the full-res `face_front` crop (proposed) | 150 / 156 (**96%**) |
| Face width | min 18 / **median 50** / max 188 px. ≥80 px: 30 · 50–80: 46 · <50: 74 |
| Head yaw | median 23°; ≤30°: 89 of 150 |
| Faces passing the gate (≥60 px and yaw ≤30°) | **37 of 150 (25%)** |
| Grouping all faces at distance 0.40 | 60 groups. **No mixed-person group seen** in the 12 largest (viewed), but the **same person splits** into several groups (profile vs frontal, blue-tinted backlight, small faces) |
| Grouping gated faces (≥60 px, yaw ≤30°) | 15 groups at 0.40, 10 at 0.50, so splitting drops a lot |
| CPU time | ≈4 s per frame for whole-frame detection plus crop detection on this PC. Matters for the R-14 backlog |

**Reading:**
- **Detection is not the problem.** Face size and angle are: half the faces are under 50 px.
- **Mistaking one student for another wasn't observed. Missing a student was**, and it would
  show up as duplicate Unknowns for the same student.
- In the record → process design, a walk-by yields dozens of frames, so even at a 25% pass rate
  most passes should contain a few usable faces. That's why it's workable at all.
- **Not yet measured:** the actual recognition rate. That needs ground truth: who each face is.
  Next step: the user names the groups in a local contact sheet (kept local, never committed),
  then measure the true-match and false-match rates at 0.40/0.45/0.50 (S5.3).
- **Recognition rate test (2026-11-09, placeholder labels).** The user asked Claude to name the
test faces. Claude labelled the 91 of 150 faces it could identify confidently by eye (9 placeholder
"Test Student A–I"). The other 59 were marked unsure and excluded. The labels live in
`C:/SafeWatchData/face_naming/test_labels.csv`, never in the repo. Each person was enrolled from
their 3 best faces (what naming an Unknown stores, D-23), and the other 68 faces were tested.

| Test faces | thr 0.40 (current) correct / wrong / unknown | thr 0.45 | thr 0.50 |
|---|---|---|---|
| All 68 | 37% / 0% / 63% | 56% / 0% / 44% | 65% / 0% / 35% |
| Front-ish (yaw ≤30°), 36 | 53% / 0% / 47% | 78% / 0% / 22% | **89% / 0% / 11%** |
| Gated (≥60 px and yaw ≤30°), 17 | 41% / 0% / 59% | 71% / 0% / 29% | 82% / 0% / 18% |

- **No wrong-person match at 0.40–0.50.** One face matched the wrong person at 0.55.
- The current 0.40 setting misses half the front-facing faces. Around 0.45–0.50 looks better.
- **Not calibration evidence** (the thresholds rule in CLAUDE.md still applies):
  - one clip, so enrolment and test faces share the lighting and session (optimistic)
  - the labels are Claude's judgement, not a teacher's
  - only 9 people, and only 17 gated faces
  - a DJI handheld, not the deployment camera

  Calibrate for real in S5.3 on real-camera walk-bys with teacher-confirmed names.
- Per **walk-by**, several frames each get a chance, so the per-pass rate should be higher than the
  per-face rate above.

**To improve it:**
  - faces of ≥80 px at the capture point (closer, or a narrower lens)
  - fix the backlight (the faces are blue-tinted and washed out)
  - enrol several gated embeddings per student from this camera
  - lower the decode fps to fit CPU time (≈3–5 fps during motion, measured in S5.4)

## 5. Documentation drift

- `SAFEWATCH_CONTINUATION.md` said training was "currently running". It stopped on 2026-08-02. It
  linked a kickstart prompt that doesn't exist. **Archived 2026-10-19.**
- The file was named `SAFEWATCH_MODEL_TRAINING (1).md`, but code comments cite
  `SAFEWATCH_MODEL_TRAINING.md`. **Renamed** in `docs/specs/`.
- `README.md` says the YOLO model checks helmets (see D-5). `SETUP.md` §1C/§4 still describe Render
  hosting. `Documentation.md` §7 predates the tracklet and reliability work. These are bannered or
  corrected in S0.4.
- Every code comment cites a bare spec filename (`SAFEWATCH_*.md §x`). Those files now live in
  `docs/specs/`. Same names, so grep still finds them.

## 6. Carried open items (from the old continuation doc and AUDIT_LOG)

| Item | Where it lands |
|---|---|
| A1a rename script (321 real images → new taxonomy) | S4.1 |
| `ppe_detector.CLASSES` update once a new-taxonomy model exists | S4.3 (with D-5) |
| Composite indexes on production Aiven | S7.2, P2 gate |
| Login rate limiting | S2 (S-5) |
| Ruling: storage retention window | S0.6 rulings |
| Ruling: continuous vs schedule-scoped recording | S0.6 rulings |
| Ruling: enable `cleanup_storage.py` on a schedule | S7.3, P2 gate |
| AIserver throughput measurement (Functionality §2.9) | S5.4 |
| Pi deploy, tilt/yaw measurement, threshold calibration, walking-student test | S5 (blocked on hardware) |
| Design redo, new pages (Analytics, Camera health, Student profile, Activity, Settings) | S6 |
| Tunnel verified from outside the LAN | S7.1 |
| Zero automated tests | S1 |

## 7. What's sound and stays as it is

- **The shared-secret machine auth design** (AIserver fails closed with a 503 when the key is
  unset). Harden it under S-8; don't redesign it.
- **Tracklet-based identification and multi-frame confirmation** are the right architecture. D-3
  and D-4 call for bounding them, and D-17 for making them hold onto a walker. None of them calls
  for replacing them.
- **The `UNKNOWN` compliance status** (undetermined isn't compliant), the **re-entry gap dedup**,
  and **schedule overlap rejection** were all hard-won policy decisions. (Unsupervised alerts were
  retired by R-9 on 2026-10-19; see §4b.)
- **The centralised error handler** that keeps raw exceptions from leaking, plus **request
  validation on every route**.
