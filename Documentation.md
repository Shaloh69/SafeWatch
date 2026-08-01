# SafeWatch — System Documentation

## 1. What SafeWatch Is

SafeWatch is a **camera-based attendance and PPE (Personal Protective Equipment) compliance
monitoring system** for a shop/workshop-style classroom (e.g. a TVET/industrial-arts lab where
students must wear safety gear — helmet, eye shields, safety vest, safety trousers, steel-toe boots).

Cameras watch the room during scheduled class sessions. For every video frame sent to the system,
SafeWatch does two things simultaneously:

1. **Detects PPE compliance** — runs a custom-trained YOLO26m object-detection model to check
   whether each visible person is wearing every required safety item correctly. A frame's overall
   status is `COMPLIANT`, `NON_COMPLIANT`, or `UNKNOWN` (a required item couldn't be determined —
   e.g. occluded — kept distinct from an actual violation so it doesn't silently read as either).
2. **Recognises who is in the room** — runs InsightFace facial recognition to identify students
   from a face-embedding database, logs them present, and stores their PPE status alongside the
   attendance record.

Faces that don't match any enrolled student are **not discarded** — they are flagged as "unknown,"
a clip is saved, and the assigned teacher reviews it in the Teacher Portal, types in the student's
name, and the system enrolls them from that same frame. From then on, that student is recognised
automatically.

A non-compliant sighting with **no active schedule covering it** (after hours, a scheduling gap) is
not silently dropped either — it's recorded as an **unsupervised alert**, since someone unsupervised
and out of compliance is a more important safety signal than one during a supervised session, not a
less important one.

Cameras can also be watched live — a Live Cameras view in both dashboards streams each camera via
HLS, with recording scoped to when a schedule is actually covering that camera (not continuous).

The intended real-world outcome: an admin schedules a class, the teacher never has to manually
call roll, and there is an automatic paper trail of who was present and whether they were safe to
be in the room, exportable as CSV for compliance/reporting.

---

## 2. High-Level Architecture

Everything runs on one dedicated host PC, reached two different ways for two different jobs — full
detail in §6:

```
                    ┌───────────────────────────────────────────────────────────┐
                    │                    Host PC                                 │
                    │                                                             │
                    │  AIserver :8000 (FastAPI, pm2/start.bat)                    │
                    │    - YOLO26m PPE detector · InsightFace face recognizer     │
                    │  APIserver :3001 (Express + Socket.IO, pm2) ────┐           │
                    │  Admin Console :3000 (Next.js, pm2)             │           │
                    │  Teacher Portal :3002 (Next.js, pm2)            │           │
                    │  MediaMTX :8888/8554/9997 (Docker Compose) ─────┤           │
                    │                                                  │           │
                    │  cloudflared ── outbound tunnel ─────────────────┼──► Cloudflare Edge
                    │  tailscaled  ── private mesh (admin only) ───────┼──► your devices
                    └───────────────────────────────────────────────────────────┘
                                              │                        │
                                     Public Internet            Tailscale (private)
                          (ai/api/admin/teacher/media.your-domain.com)   │
                                              │                          ▼
                          ┌───────────────────┴──────────────┐   git pull, logs,
                          ▼                                   ▼   terminal on the host PC
                    Aiven MySQL                        Supabase Storage
              (students, schedules, attendance,     (unknown-clips bucket,
               cameras, embeddings, admins,           attendance bucket —
               teachers, unsupervised_alerts)         thumbnails/clips)

              ┌─────────────────────────┐
              │  Raspberry Pi (per camera) │
              │  capture_agent.py — pulls RTSP, posts frames to AIserver │
              │  relay.sh (ffmpeg) — pushes RTSP to MediaMTX over Tailscale │
              └─────────────────────────┘
```

**Why one host PC, not split across free-tier clouds (the original design):** the AI inference
(YOLO + InsightFace) needs a real GPU/CPU and was always local; APIserver and both Next.js apps
moved off Render onto the same PC (§6) once free-tier constraints stopped being worth the added
complexity of a split deployment, using the same Cloudflare Tunnel mechanism already in place for
AIserver rather than a second hosting account. MySQL (Aiven) and file storage (Supabase) stay
managed/external either way — self-hosting either on a machine that's also doing PPE inference
would add availability/backup burden without a stated requirement to fully self-host.

---

## 3. Repository Layout

```
SafeWatch/
├── Documentation.md             This file — system reference
├── DEPLOYMENT.md                 Host-PC process management (pm2/Docker Compose) + Tailscale SSH
├── AUDIT_LOG.md                  Running history of audit-mode sweeps
├── render.yaml                   SUPERSEDED — kept for reference, see DEPLOYMENT.md
├── ecosystem.config.js           pm2 process definitions (APIserver, Admin Console, Teacher Portal)
├── cloudflare/                   Cloudflare Tunnel config + guides (5 hostnames, one tunnel)
├── raspi-camera-agent/           Raspberry Pi: frame-capture agent + RTSP relay to MediaMTX
├── media-server/                 MediaMTX (RTSP ingest → HLS/recording), Docker Compose
├── scripts/                      Dataset prep + YOLO26m training pipeline (offline, run manually)
├── server/
│   ├── database/schema.sql       MySQL schema (run once against Aiven)
│   ├── AIserver/                 FastAPI inference service (PPE + face)
│   │   └── scripts/cleanup_storage.py   Supabase Storage retention cleanup
│   └── APIserver/                Express REST API + Socket.IO
└── client/
    ├── adminConsole/             Next.js — admin-facing dashboard
    └── teacherPortal/            Next.js — teacher-facing dashboard
```

---

## 4. Component Breakdown

### 4.1 AIserver (`server/AIserver`) — the computer-vision brain

**Stack:** Python, FastAPI, Ultralytics YOLO, InsightFace, OpenCV, `mysql-connector-python`,
Supabase Python client, `httpx`. Runs on `localhost:8000`, exposed publicly through the Cloudflare
Tunnel at `ai.your-domain.com`.

Core files:
- [`app/main.py`](server/AIserver/app/main.py) — all HTTP endpoints, the real-time event bridge to APIserver
- [`app/models/ppe_detector.py`](server/AIserver/app/models/ppe_detector.py) — YOLO26m PPE detection wrapper
- [`app/models/face_recognizer.py`](server/AIserver/app/models/face_recognizer.py) — InsightFace wrapper
- [`app/db.py`](server/AIserver/app/db.py) — direct MySQL access (embeddings, attendance, unknowns, alerts, active-schedule resolution)
- [`app/storage.py`](server/AIserver/app/storage.py) — Supabase Storage uploads
- [`scripts/cleanup_storage.py`](server/AIserver/scripts/cleanup_storage.py) — Storage retention cleanup (dry-run by default)

**Auth:** every route except `/health` requires an `x-internal-key` header matching
`INTERNAL_API_KEY` — the same shared secret used for the AIserver→APIserver event bridge below and
for APIserver's own calls to MediaMTX's control API. AIserver is reachable over the public internet
(camera-ingestion agents need to reach it from outside the local network), so this isn't optional.

**Endpoints:**

| Method | Path | Purpose |
|---|---|---|
| GET | `/` | Service info |
| GET | `/health` | Health check (the one route exempt from the internal-key check) |
| GET | `/api/stats` | Whether models are loaded, device, cached student count |
| POST | `/api/detect` | PPE detection only, no face recognition or DB writes |
| POST | `/api/frame/process` | **Main pipeline** — full PPE + face + attendance/alert logging (see below) |
| POST | `/api/faces/enroll` | Enroll a face image against a `student_id` |
| POST | `/api/faces/refresh-cache` | Force-reload the in-memory embedding cache from MySQL |

**`/api/frame/process` pipeline**, given an uploaded frame + `camera_id` + optional `schedule_id`:
1. Runs YOLO26m PPE detection → `COMPLIANT` / `NON_COMPLIANT` / `UNKNOWN` (a required category that
   couldn't be determined from the frame) plus the specific violation list.
2. Runs InsightFace to detect every face and extract a 512-dim embedding per face.
3. For each face, computes cosine distance against the in-memory embedding cache:
   - **Match** (distance ≤ threshold) → known student.
   - **No match** → checked against the *pending* `unknown_detections` queue first (so a face still
     in view across many frames doesn't get a new clip/row every frame); if genuinely new, the frame
     is uploaded to Supabase's `unknown-clips` bucket and a row inserted with the raw embedding.
4. Resolves the active schedule for that camera (explicit `schedule_id` from the caller is honored
   first; otherwise falls back to a deterministic camera+time lookup). Then:
   - **Schedule active** → every known student is logged into `attendance_logs` (re-entries within
     a short gap window are treated as the same sighting, not a new row) with their PPE status and
     a Supabase-hosted thumbnail.
   - **No active schedule, and the frame is `NON_COMPLIANT`** → recorded as an `unsupervised_alerts`
     row instead of being dropped (same re-sighting dedup logic).
5. Either way, a matching event (`attendance:marked` or `safety:unsupervised_alert`, plus
   `unknown:detected` for new unknown faces) is pushed to APIserver's internal event bridge so
   connected dashboards update live, with retry-with-backoff since the DB write already succeeded
   independent of whether this push lands.

**PPE classes** (10 total, `*_improper` = violation): `person`, `head`, `eyeshield_proper` /
`eyeshield_improper`, `torso_proper` / `torso_improper` (vest), `legs_proper` / `legs_improper`
(trousers), `steel-toe_proper` / `steel-toe_improper` (boots).

**Face recognition:** InsightFace `buffalo_l` model (auto-downloaded ~500MB on first run),
512-dimensional L2-normalised embeddings matched by cosine distance. Embeddings are stored as JSON
in MySQL and cached in memory — shared across *all* cameras, so a student enrolled from one camera
is instantly recognised by every other camera.

**Real-time event bridge:** AIserver has no Socket.IO of its own — after a DB write it calls
`POST {API_SERVER_URL}/api/internal/events` on APIserver (same shared secret), which does the
actual `req.io.emit(...)`. See §4.2.

**Storage retention:** `scripts/cleanup_storage.py` deletes Supabase objects past a configurable
retention window (default: 90 days after review for `unknown-clips`, 365 days for attendance
thumbnails — pending/unreviewed unknowns are never touched). Dry-run by default; not wired into any
automatically-running service — see `DEPLOYMENT.md` and `AUDIT_LOG.md`.

---

### 4.2 APIserver (`server/APIserver`) — the REST + real-time backend

**Stack:** Node.js, Express, MySQL (`mysql2`), Socket.IO, JWT auth, bcrypt, Supabase JS client,
`json2csv`, `express-validator`, `winston`. Runs on `localhost:3001` under pm2, exposed publicly at
`api.your-domain.com`. This is the only backend the two frontend apps talk to directly.

Entry point: [`src/index.js`](server/APIserver/src/index.js). Attaches a Socket.IO server to every
request (`req.io`) so route handlers can emit real-time events, and registers a centralized error
handler last (`middleware/errorHandler.js`) so unexpected failures return a generic message to the
client while the full error is still logged server-side.

**Auth** ([`src/routes/auth.js`](server/APIserver/src/routes/auth.js),
[`src/middleware/auth.js`](server/APIserver/src/middleware/auth.js)):
- Two separate login endpoints: `POST /api/auth/admin/login` and `POST /api/auth/teacher/login`,
  each checking bcrypt hashes against their own table (`admin_users` / `teachers`).
- Successful login returns a JWT (`role: 'admin'` or `'teacher'`, 8h expiry by default).
- `requireAuth(['admin','teacher'])` middleware validates the `Authorization: Bearer <token>`
  header and enforces role-based access — every route except the two login endpoints and the
  internal event bridge requires it.

**Input validation** (`middleware/validate.js` + `express-validator` chains on each route): every
`:id`-style URL param is checked as a positive integer, and every mutating route's required body
fields are validated before reaching a query — added as part of the first full audit
(`AUDIT_LOG.md`), not present when the routes were first built.

**Routes:**

| Route file | Endpoints | Notes |
|---|---|---|
| `routes/auth.js` | admin/teacher login | Issues JWTs |
| `routes/students.js` | list, get, create, rename/enroll, `POST /:id/enroll-face` | enroll-face proxies the uploaded image to AIserver's `/api/faces/enroll` |
| `routes/teachers.js` | list, create, delete | Admin-only |
| `routes/cameras.js` | list, create, update status, delete | Admin-only writes; create/delete also register/remove the camera's MediaMTX path; delete is blocked (409) if the camera has attendance/detection history |
| `routes/schedules.js` | list (teacher sees only their own), get, create, delete | Admin-only writes; rejects two schedules sharing a camera with an overlapping time window (409) |
| `routes/attendance.js` | list (filterable), `/export` (CSV), `/summary/:schedule_id` | Joined with student/camera/schedule names |
| `routes/unknowns.js` | list pending, `POST /:id/enroll`, `POST /:id/dismiss` | Enroll creates/updates a student, copies the embedding into `face_embeddings`, tells AIserver to refresh its cache, emits `unknown:enrolled` |
| `routes/alerts.js` | list unsupervised alerts | Non-compliant sightings with no covering schedule |
| `routes/internal.js` | `POST /api/internal/events` | The only bridge between AIserver's DB writes and Socket.IO — shared-secret auth (`x-internal-key`), not JWT, since the caller is AIserver itself |

**Services:**
- `services/mediamtx.js` — calls MediaMTX's control API (`addPath`, `removePath`, `setRecording`).
- `services/recordingScheduler.js` — polls every 30s, turns a camera's recording on/off to match
  whether a schedule currently covers it (schedule-scoped, not continuous), only calling MediaMTX
  when the state actually changes.

**Socket.IO events** (real-time push to connected dashboards, all emitted from `routes/internal.js`
after AIserver's push, except `unknown:enrolled` which is emitted directly):
- `unknown:detected` — new unrecognised face flagged
- `unknown:enrolled` — a teacher just named an unknown person
- `attendance:marked` — a student was logged present, enriched with `student_name` and `ppe_status`
- `safety:unsupervised_alert` — a non-compliant sighting outside any active schedule

---

### 4.3 Database (`server/database/schema.sql`) — Aiven MySQL

Eight tables:

| Table | Purpose |
|---|---|
| `cameras` | name, location, RTSP `stream_url`, online/offline/error status |
| `admin_users` | admin login accounts |
| `teachers` | teacher login accounts |
| `students` | starts as a placeholder (`name = 'Unknown'`) until named; `is_enrolled` flag; tracks enrolling teacher and first-seen camera |
| `face_embeddings` | one-to-many per student — multiple embeddings/angles improve recognition |
| `schedules` | admin-created class sessions: teacher, class name, date, start/end time, JSON array of active camera IDs |
| `attendance_logs` | one row per student-camera-schedule appearance; `ppe_status` is `COMPLIANT`/`NON_COMPLIANT`/`UNKNOWN`, plus a JSON `violations` list and a thumbnail URL |
| `unknown_detections` | pending/enrolled/dismissed queue of unrecognised faces, storing clip URL + raw embedding |
| `unsupervised_alerts` | non-compliant sightings with no active schedule covering them — `student_id` nullable (may be an unidentifiable person) |

**Foreign keys are deliberately not uniform.** `attendance_logs`/`unknown_detections`/
`unsupervised_alerts` → `cameras` are `RESTRICT`, not `CASCADE` — these tables *are* the compliance
audit trail, so deleting a camera with history is blocked rather than silently erasing it (disable
the camera instead, via `PUT /api/cameras/:id/status`). Other relationships (student → embeddings,
teacher → schedules) still cascade, since deleting the parent record there genuinely should remove
the dependent rows.

**Composite indexes** `attendance_logs.idx_student_schedule` and
`unsupervised_alerts.idx_camera_student` back the two hottest per-frame lookup queries (added during
the first audit — see `AUDIT_LOG.md`; not yet applied to the production Aiven database, only to
fresh installs via this schema file).

---

### 4.4 Admin Console (`client/adminConsole`) — Next.js, port 3000

Runs under pm2, exposed publicly at `admin.your-domain.com`. The **school/facility administrator's**
view — setting up the environment teachers and cameras operate within. Denser, calmer-motion design
than the Teacher Portal (a back-office tool used in short focused sessions).

Pages (all under the `(dashboard)` route group, sharing a persistent shell —
[`src/app/`](client/adminConsole/src/app)):
- `login` — glassmorphic card over an animated background, inline + toast error states
- `dashboard` — stat tiles (cameras online, students enrolled, today's sessions) + today's schedule
- `schedules` — create/delete class schedules; assign teacher, date, time range, active cameras
- `teachers` — create/delete teacher accounts
- `cameras` — create/update-status/delete cameras
- `students` — list/create students
- `attendance` — pick a schedule, view the PPE-color-coded attendance table, export CSV
- `live-cameras` — one HLS-streamed tile per camera (via `hls.js`), offline state per tile if a
  relay isn't reachable

**Design system:** near-black canvas + safety-orange accent (tying into the product's own PPE
subject matter) + teal-gray secondary, with COMPLIANT/NON_COMPLIANT/UNKNOWN kept as their own
reserved colors rather than reusing the accent. `DashboardShell` (collapsible sidebar, Cmd/Ctrl+K
command palette, live Socket.IO toasts) persists across navigation via `(dashboard)/layout.tsx`;
`PageTransition` + `FrozenRouter` (a `motion`/AnimatePresence + frozen-router-context pattern, *not*
the more commonly-blogged `template.tsx` variant — that one doesn't actually animate, see the git
history for why) handle route-change animation. Sonner for toasts (PPE violations require explicit
dismissal, everything else auto-dismisses). Skeleton loading states, not full-page spinners, for
anything short of an initial load or the login→dashboard transition.

---

### 4.5 Teacher Portal (`client/teacherPortal`) — Next.js, port 3002

Runs under pm2, exposed publicly at `teacher.your-domain.com`. The **teacher's** working view during
and around a class session — lighter chrome, more prominent live-alert surface, since this is the
app left open in the background during class rather than stared at.

Pages (same `(dashboard)` shell pattern as Admin Console —
[`src/app/`](client/teacherPortal/src/app)):
- `login`
- `dashboard` — pending-unknowns alert, today's schedules
- `unknowns` — the core review workflow: grid of unrecognised-face clips → "Name" → enter full name
  (+ optional student number) → `POST /api/unknowns/:id/enroll`, instantly recognisable afterward.
  The persistent nav shows a live pending-unknowns count badge, updated via Socket.IO, not just on
  the dashboard page.
- `schedule` — the teacher's own schedule (filtered server-side by `routes/schedules.js`)
- `students` — student list
- `attendance` — same schedule-scoped table + CSV export as the admin console
- `live-cameras` — same HLS tile grid as the admin console

Same design system as Admin Console (§4.4), same shell/transition/toast machinery, tuned per-app
(e.g. the pending-unknowns badge is Teacher-Portal-specific).

---

### 4.6 raspi-camera-agent (`raspi-camera-agent/`) — Raspberry Pi frame capture

Runs on a Raspberry Pi per camera, not on the host PC. Two independent pieces:
- **`capture_agent.py`** — pulls frames from the camera's RTSP stream (OpenCV/FFmpeg backend, hard
  read timeout + exponential reconnect backoff) and POSTs them to AIserver's `/api/frame/process` at
  a configured interval, with the shared `INTERNAL_API_KEY`.
- **`relay.sh`** + `systemd/safewatch-camera-relay@.service` — a separate, lightweight `ffmpeg -c
  copy` stream copy (no re-encoding) pushing the same RTSP feed into MediaMTX (§4.7) over Tailscale,
  so the Live Cameras view has something to display. Kept as a second process rather than folded
  into `capture_agent.py`, since one is a periodic still-frame POST and the other is a continuous
  stream copy — different failure modes, different restart cadence.

`systemd/safewatch-camera-agent@.service` and `install.sh` set both up as auto-restarting systemd
services; `RASPI_SETUP.md` documents the full per-Pi setup, including adding a second camera.

**Ingest transport:** RTSP from each Pi's relay to MediaMTX runs over **Tailscale**, not the
Cloudflare Tunnel — Cloudflare's non-HTTP ingress needs a client-side `cloudflared` proxy on the Pi
too, which Tailscale avoids since the Pi is already a fully-administered device on the tailnet, same
as the host PC's own Tailscale SSH use case (§4.9).

---

### 4.7 media-server (`media-server/`) — MediaMTX

Docker Compose service (`media-server/docker-compose.yml`) running MediaMTX, which:
- Ingests RTSP from each Pi's relay (over Tailscale, §4.6).
- Serves HLS (standard, not low-latency — LL-HLS's session-cookie mechanism conflicts with the
  wildcard CORS the dashboards need) to both Next.js apps' Live Cameras views.
- Records to local disk only while `recordingScheduler.js` (§4.2) has that camera's schedule active,
  auto-deleting recordings after 30 days (`mediamtx.yml`'s `recordDeleteAfter`).
- Exposes a control API (port 9997) that `services/mediamtx.js` calls to add/remove a camera's path
  and toggle recording — `network_mode: host` on the real (Linux) deployment target so this API call
  genuinely arrives from `127.0.0.1` as MediaMTX sees it, matching its own unauthenticated-localhost
  default without needing a separate API credential configured/rotated for an internal-only channel.

Exposed publicly at `media.your-domain.com` for HLS/API traffic only — RTSP ingest is the separate
Tailscale path above, never through the public tunnel.

---

### 4.8 Cloudflare Tunnel (`cloudflare/`)

One tunnel, five `ingress` hostnames, not five separate tunnels — exposes every public-facing
service without port forwarding:

| Hostname | Local port | Service |
|---|---|---|
| `ai.your-domain.com` | 8000 | AIserver |
| `api.your-domain.com` | 3001 | APIserver |
| `admin.your-domain.com` | 3000 | Admin Console |
| `teacher.your-domain.com` | 3002 | Teacher Portal |
| `media.your-domain.com` | 8888 | MediaMTX HLS/API (not RTSP ingest) |

[`config.yml`](cloudflare/config.yml) (gitignored — contains the real tunnel ID + credentials path)
holds the actual routing; [`DIRECTIONS.md`](cloudflare/DIRECTIONS.md) and
[`SETUP.md`](cloudflare/SETUP.md) document setup (create tunnel → edit config → create one DNS
record per hostname → run tunnel), with a temporary `*.trycloudflare.com` fallback when no domain
is available yet. Can run as an auto-starting Windows service.

---

### 4.9 Tailscale — remote administration (not part of the public app)

Separate network from the Cloudflare Tunnel, doing a separate job: your own remote access to the
host PC itself (`git pull`, tailing logs, restarting a service), never the app's public traffic.
Tailscale SSH (`tailscale up --ssh` on the host) gives key-managed SSH from any other device on the
same tailnet, addressed by MagicDNS name — no public SSH port, no separate key management. Full
setup in [`DEPLOYMENT.md`](DEPLOYMENT.md).

---

### 4.10 Model Training Pipeline (`scripts/`)

Unchanged from earlier phases — the offline pipeline that produces
`server/AIserver/models/ppe.pt`, the custom PPE detection model AIserver loads. Not run at deploy
time; a one-time (or occasional retrain) manual process documented in
[`scripts/TRAINING_SETUP.md`](scripts/TRAINING_SETUP.md).

1. **[`scripts/exrtract_Frames/extract_frames.py`](scripts/exrtract_Frames/extract_frames.py)** —
   batch-extracts still frames from raw `.MP4` footage for labelling.
2. **Manual labelling in Roboflow** — bounding-boxed by hand across the 10 PPE classes, exported in
   YOLOv8 format into `scripts/dataset/1/`, `2/`, `3/`.
3. **[`scripts/prepare_dataset.py`](scripts/prepare_dataset.py)** — merges all three dataset
   versions, splits 70/15/15, writes a `data.yaml` for Ultralytics.
4. **[`scripts/yoloTraining/train.py`](scripts/yoloTraining/train.py)** — fine-tunes `yolo26m.pt`,
   outputs to `runs/train/safewatch_ppe_yolo26m/weights/best.pt`, manually copied to
   `server/AIserver/models/ppe.pt`.

---

## 5. End-to-End Flow (Typical Class Session)

1. **Admin** logs into the Admin Console, adds cameras, adds teacher accounts, creates a schedule
   (teacher + class name + date/time + which cameras are active — rejected if it overlaps an
   existing schedule on a shared camera).
2. Each camera's Raspberry Pi runs `capture_agent.py` (posting frames to AIserver) and `relay.sh`
   (pushing the live stream to MediaMTX) independently and continuously.
3. For each frame during a session: PPE is checked, faces are matched or flagged unknown, attendance
   is logged for recognised students with their PPE compliance status. Outside any active schedule,
   a non-compliant sighting is recorded as an unsupervised alert instead of dropped.
4. **Teacher** opens the Teacher Portal, sees the live pending-unknowns count, goes to `/unknowns`,
   and names them — instantly enrolling them for recognition on every camera going forward.
5. Either dashboard can open `/live-cameras` to watch any camera's current feed, or `/attendance` to
   pick a schedule, see who was present and their PPE compliance, and export CSV. Non-compliant or
   unsupervised events push a live toast to whoever's connected, via Socket.IO.

---

## 6. Deployment Model

Full detail in [`DEPLOYMENT.md`](DEPLOYMENT.md); summary here.

| Piece | Where it runs | How it's kept running |
|---|---|---|
| AIserver | Host PC | `start.bat`, boot-persisted via Windows Task Scheduler or NSSM |
| APIserver | Host PC | pm2 (`ecosystem.config.js`) |
| Admin Console | Host PC | pm2 |
| Teacher Portal | Host PC | pm2 |
| MediaMTX | Host PC | Docker Compose (`media-server/docker-compose.yml`) |
| cloudflared | Host PC | Windows service (`cloudflared service install`) |
| MySQL | Aiven (kept, not self-hosted) | Managed, free-tier + SSL |
| File storage | Supabase Storage (kept, not self-hosted) | Managed, free-tier |
| raspi-camera-agent | One Raspberry Pi per camera | systemd services (`install.sh`) |

Aiven and Supabase were deliberately kept rather than self-hosted on the same host PC that's also
running five other services and doing PPE inference — an explicit judgment call (see
`DEPLOYMENT.md`), not an oversight.

`render.yaml` is **superseded**, kept in the repo for reference only — see its own top comment.

---

## 7. Current State / Gaps Worth Knowing

- **No automated test suite.** Every phase of this system's build-out was verified through
  extensive manual/scripted checks (real browser sessions, real HTTP requests, real query plans)
  but none of it is a runnable, repeatable suite checked into the repo — flagged explicitly in
  `AUDIT_LOG.md`, and re-flagged on every audit pass until addressed, specifically because this is
  exactly the logic (attendance/compliance dedup, schedule resolution) a school needs to trust most.
- **The two new composite DB indexes (`AUDIT_LOG.md`) haven't been applied to the production Aiven
  database yet** — only to fresh installs via `schema.sql`. The exact migration is in that audit
  entry.
- **No rate limiting on the login endpoints** — noticed during the first audit, not yet addressed;
  picking a strategy (per-IP vs per-account, lockout duration) is its own small decision.
- **The storage retention cleanup script (§4.1) is not scheduled to run automatically** — built and
  verified in dry-run mode; enabling it on a schedule is left to the user, since deleting storage
  objects isn't reversible.
- **2.9 (measuring AIserver's actual sustained frame-processing throughput and setting camera
  agents' `FRAME_INTERVAL_SECONDS` accordingly)** was deferred until the camera agent existed
  (`SAFEWATCH_FUNCTIONALITY_REVAMP.md` §2.9) and hasn't been revisited with a real measurement since
  — the agent's default interval is a reasonable starting guess, not a measured one.
- **No physical Raspberry Pi/camera hardware was available to verify `raspi-camera-agent/` and the
  live-view pipeline against** during development — verified as thoroughly as possible without it
  (a real Docker MediaMTX instance, real RTSP push via `ffmpeg`, curl + MediaMTX's own logs as
  evidence the HLS pipeline works end-to-end), but a literal Pi-to-camera-to-dashboard run hasn't
  happened yet.
- **The AIserver is a single point of scaling limitation** — designed to run on one PC, so the whole
  system's real-time throughput is bounded by that machine's inference speed (see 2.9, above).
- **First admin account must be seeded manually** via a raw SQL `INSERT` with a bcrypt hash — no
  self-serve admin signup, by design (single authority provisions all accounts).
