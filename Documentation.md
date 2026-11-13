# SafeWatch — System Documentation

> **Truth pass 2026-11-13 (S7.4).** Rewritten against the code at `9e03966` (the commit running in production). The
> August 2026 version described a design that no longer exists: Aiven MySQL, Supabase Storage, pm2, Docker MediaMTX,
> live HLS view, and a Raspberry Pi agent that posted frames to AIserver. Where this file and the code disagree, the
> code wins. Status, open items and evidence live in `docs/PROGRESS.md` and `docs/SIGNOFF.md`.

## 1. What SafeWatch is

SafeWatch records a workshop classroom's entrance during scheduled classes. After the recording, it works out
**who walked in** (attendance) and **whether they wore their PPE** (eye shield, coverall upper, coverall lower,
steel-toe shoes). Teachers and admins review the results as **annotated replays** of each walk-by in two web
dashboards.

The design follows four operating rules set by the owner:

1. **Students walk past the camera; they do not stop.** A walker is in view for roughly 1–3 seconds and gives a handful
   of frames, often small, blurred or off-axis. Every pipeline choice is judged against that, never against someone
   posing for the camera.
2. **Detection only inside a class window.** A class from 7:30 to 9:00 is recorded and processed from 7:00 (start minus a
   lead time, `DETECTION_LEAD_MINUTES=30`) to 9:00. With no class scheduled nothing is recorded, processed or stored.
   The old "unsupervised alert" for violations outside a class is retired (R-9).
3. **Every new face starts as Unknown.** Nobody is auto-named. A teacher names an Unknown from its face preview and
   replay clip, and from then on that student is recognised. Unknowns get their PPE checked like anyone else.
4. **Record, then process offline; no live feed** (R-14). The server PC has no GPU and results may arrive hours later.
   A camera's footage is processed at night into one **event** per walk-by: a short clip, per-frame box JSON, the
   identity and the PPE verdict. The dashboards draw the boxes over the clip in the browser.

The people being recorded are students, many of them minors, and the system stores their face embeddings. That drives
the privacy and access rules in §7.

## 2. Architecture

Three machines on one Tailscale network (tailnet), plus one Raspberry Pi per camera:

```
 camera ─RTSP─> Raspberry Pi (relay.sh, ffmpeg -c copy) ─RTSP over Tailscale─> MediaMTX :8554 on the server PC
                                                                                  │ records class windows only
                                                                                  ▼
 SERVER PC (vf, desktop-vf3d79q)      D:\SafeWatchData\media\recordings\camera_<id>\<start>.mp4  (fMP4, kept 7 days)
   MySQL `safewatch` (localhost)                         │ SMB share SafeWatchRec (read-only)
   APIserver :4001 (127.0.0.1)                           ▼
   Admin Console :4100, Teacher Portal :4102   WORKER PC (gk, nights 19:00–06:00)
   proxy.js :8080 / :4080 / :8081                python -m app.worker  (YOLO PPE + InsightFace, OpenVINO, CPU)
   cloudflared Quick Tunnel(s)                    MySQL through an SSH forward; clips + crops written back over
   NSSM Windows services                          SMB share SafeWatchClips → D:\SafeWatchData\media\prod\clips
                                                                                  │
 Teachers ── https://<random>.trycloudflare.com ──> proxy :8080 ─> Teacher Portal + /api + /socket.io
 Admins   ── http://<server tailnet IP>:4080 (Tailscale) ─> proxy :4080 ─> Admin Console + /api + /socket.io
```

**Why the worker runs on another PC (R-28).** The server PC also hosts other projects and had under 1 GB of free RAM;
the worker needs about 1.1 GB. It runs on gk (Ryzen 5 5600GT) as a guest, at night, at below-normal priority, and
yields when gk's own services need the RAM (§6.3). Measured there: 0.87 s per frame at 4 OpenVINO threads.

**Why no live view.** A live feed would need GPU-speed inference and would put minors' faces on the public internet
in real time. Recording only class windows and processing later costs nothing in accuracy (every frame is still
there) and lets the worker take as long as it needs.

## 3. Repository layout

```
SafeWatch/
├── Documentation.md            this file
├── README.md                   short overview
├── CLAUDE.md                   working rules for the AI assistant (hard rules, gates)
├── server/
│   ├── APIserver/              Express REST API + Socket.IO (the only backend the dashboards call)
│   ├── AIserver/               Python: the offline worker (app/worker/) + the legacy FastAPI frame path (app/main.py)
│   ├── database/schema.sql     full schema for a fresh install (17 tables)
│   ├── database/migrations/    dated migrations applied to existing databases (prod-migrate.ps1)
│   └── shared/                 test cases shared by the JS and Python ports (class windows)
├── client/
│   ├── adminConsole/           Next.js 15, admin dashboard
│   └── teacherPortal/          Next.js 15, teacher dashboard (twin components with the admin app)
├── raspi-camera-agent/         Pi side: relay.sh + systemd unit + install.sh (RASPI_SETUP.md)
├── deploy/
│   ├── server-pc/              production on vf: NSSM services, proxy, MediaMTX config, migrations, update scripts
│   ├── prod-worker/            production worker on gk: run script, RAM watchdog, nightly scheduled task
│   ├── dev-hosts/              dev stack spread over the three PCs (nothing runs on the laptop, R-30)
│   └── PHYSICAL-TEST.md        ordered runbook for the first real-camera test
├── tests/e2e/                  end-to-end suites against the live dev API and built dashboards (run on gk)
├── tools/dev-hosts.mjs         laptop driver: sync, test, release, start/stop on the three PCs
├── scripts/                    dataset building, Kaggle training notebook, label tool, calibration
└── docs/                       PROGRESS.md (live state), track/ (phases, rules), specs/, predated/ (superseded)
```

Legacy files kept for history and marked as superseded: `docs/predated/DEPLOYMENT.md` and `docs/predated/SETUP.md` (Render/pm2/Aiven setup),
`ecosystem.config.js` (pm2), `render.yaml`, `media-server/` (Docker MediaMTX for the old live view),
`raspi-camera-agent/capture_agent.py` (the frame-posting agent), `server/AIserver/app/storage.py` and
`server/AIserver/scripts/cleanup_storage.py` (Supabase).

## 4. Components

### 4.1 Recording: MediaMTX + APIserver's recording scheduler

- **MediaMTX v1.21.3** runs on the server PC as the `SafeWatchMediaMTX` service with
  [`deploy/server-pc/mediamtx.yml`](deploy/server-pc/mediamtx.yml): RTSP ingest on :8554 and the control API on
  127.0.0.1:9997 only. HLS, WebRTC, RTMP and SRT are off. Publishing is allowed from the tailnet (100.64.0.0/10) only;
  reading and the API from localhost only (S-2).
- Recordings: `D:/SafeWatchData/media/recordings/camera_<id>/<%Y-%m-%d_%H-%M-%S-%f>.mp4`, fragmented MP4,
  `recordDeleteAfter: 7d` (R-5).
- **`services/recordingScheduler.js`** turns each camera's recording on at the class start minus the lead time and off
  at the class end (`services/classWindows.js`: R-10 lead, R-11 back-to-back classes clipped at the previous end). It
  calls MediaMTX only when the state changes, and only if `MEDIAMTX_RECORD_ROOT` matches the recorder's record path
  (S-13: the dev API must never drive the production recorder).

### 4.2 The offline worker (`server/AIserver/app/worker/`)

One Python process (`python -m app.worker`), models loaded once. It must run as a **single** worker: track state lives
in process memory.

| Step | Module | What it does |
|---|---|---|
| Find finished segments | `watcher.py`, `segments.py` | Scans `RECORDINGS_DIR`. The newest segment counts as finished only when its mtime is 30 s old **and** its size has not changed for 30 s on the worker's own clock (SMB clock skew). Each segment is attributed to the class window it overlaps most → `processing_jobs` row `queued`, or `skipped` outside every window |
| Claim a job | `jobs.py` | Oldest queued job; a crash leaves it `processing` and the next start re-queues it; 3 attempts (`WORKER_MAX_ATTEMPTS`) then `failed` (shown in red on Camera health) |
| Motion pre-pass | `media.py` | Decodes the segment once at 5 fps, 320 px wide; keeps only stretches with motion (padded 1 s, gaps under 1.5 s merged). An empty corridor costs almost nothing |
| Analyse frames | `engines.py` | Decodes each stretch at `PROCESS_FPS` (10) at full resolution. Per frame: the YOLO PPE model (OpenVINO by default, R-29) and InsightFace `buffalo_l` (SCRFD detector + ArcFace 512-d embeddings). Faces are searched inside the upper half of each person box (`FACE_CROP=persons`, D-18), which roughly doubles face pixels for the same CPU |
| Track walkers | `walkby.py`, `../tracking.py` | SORT tracking on person boxes. PPE items and faces are assigned to the person box that contains them (`persons.py`, D-16), so one student's violation is not pinned on the student beside them |
| Entrance region | `region.py` | If the camera has an entrance region (a polygon drawn in the Admin Console), only tracks whose feet enter it are walk-bys; people passing outside the door are ignored (D-18) |
| Identity | `walkby.py`, `process.py` | A face counts only if ≥ 50 px wide, detector score ≥ the minimum, sharp enough on the face crop, and \|yaw\| ≤ 45°. The top 3 faces by quality are averaged (rank-weighted) into one embedding. Cosine distance ≤ 0.40 → known student; ≤ 0.55 → "possible match" shown to the teacher; otherwise Unknown. A walker with no usable face is **faceless** (still gets a PPE verdict) |
| Class | `windows.py` | The walk-by's own time picks the class window (same rules as the API, tested against shared cases). Outside every window it is dropped (R-9) |
| Write | `store.py` | Per walk-by: a clip (start − 2 s to end + 2 s, H.264 faststart), the per-frame box JSON, face and person crops under `CLIPS_DIR`, then **one DB transaction**: the `events` row, attendance for a known student in a class (re-entries within 300 s are the same sighting), or a new / updated pending Unknown (`unknown_detections`, several face samples kept, D-23). Idempotent on `event_key` = camera:segment:start, so re-running a segment adds nothing |
| Heartbeat | `status.py` | Every 30 s writes `worker_status` (state, current job, and the detection values it actually runs with) for Camera health and Settings → Detection |
| Night window | `nightwindow.py` | `WORKER_WINDOW=19:00-06:00`: outside it the worker claims nothing and exits; a running job is finished first |

**PPE classes** (`app/models/ppe_taxonomy.json`, the single source; the worker refuses to start if the model's class
list differs): `eyeshield`, `upper_ppe` (coverall upper), `lower_ppe` (coverall lower) and `steel_toe`, each as
`_proper` / `_improper`, plus `person`. No helmet and no vest (owner, 2026-11-09). Per category the verdict is
COMPLIANT, NON_COMPLIANT, or UNKNOWN when the item could not be seen; UNKNOWN never reads as compliant.

**The model.** YOLO26m trained on Kaggle (private dataset, run 1, 2026-11-09): mAP50 0.903 on a held-out clip from the
training room. On real footage of 17 walkers (clip 0081): coverall upper precision 1.0 / recall 0.91, coverall lower
1.0 / 0.80, steel-toe precision 0.44 (it calls proper steel-toe shoes improper; run 2 with more proper-shoe data is
planned, S4.6). Weights are gitignored.

### 4.3 APIserver (`server/APIserver`)

Node.js, Express, `mysql2`, Socket.IO, JWT, bcrypt. Production listens on 127.0.0.1:4001 behind `proxy.js`; dev on
:3001. Entry point [`src/index.js`](server/APIserver/src/index.js).

**Auth and access.** Two logins (`/api/auth/admin/login`, `/api/auth/teacher/login`) return a JWT. Failed logins are
rate-limited (10 per IP+email, 30 per IP per 15 min, S-5). Every other route needs the JWT, except the public
access-request form and the machine-key bridge. Ownership is enforced server-side in
[`services/access.js`](server/APIserver/src/services/access.js): a teacher acts only on their own classes, the
Unknowns of their own classes, and students they enrolled or the camera saw in their classes (S-3, S-4, S-12). Hiding
a button in a dashboard is never the access control.

**Routes** (57, each covered by `tests/e2e/route-matrix-api.mjs` for 401 / 403 role / 403 owner / 400 / success):

| Area | Routes |
|---|---|
| Auth | `POST /api/auth/admin/login`, `POST /api/auth/teacher/login` |
| Students | `GET /api/students`, `GET /:id`, `POST /`, `PATCH /:id/name`, `POST /:id/enroll-face`, `GET /:id/enrollment-status`, `GET /:id/embeddings`, `DELETE /:id/embeddings/:embeddingId` |
| Schedules + class lists | `GET /api/schedules`, `GET /:id`, `POST /`, `DELETE /:id`, `GET /:id/students`, `PUT /:id/students` |
| Attendance | `GET /api/attendance`, `GET /export` (CSV, with ABSENT rows when a class list exists), `GET /summary/:schedule_id` (present / absent / not on the list), `POST /manual`, `DELETE /:id` |
| Events (replays) | `GET /api/events`, `GET /summary`, `GET /hourly`, `GET /:id` (boxes + signed clip URL), `GET /:id/clip?token=` (MP4, Range) |
| Unknowns | `GET /api/unknowns`, `POST /:id/enroll` (name it; backfills that class's attendance, R-12), `POST /:id/dismiss`, `POST /:id/instructor` |
| Cameras | `GET /api/cameras`, `GET /health`, `POST /`, `PUT /:id/status`, `PUT /:id/region`, `DELETE /:id` |
| Teachers | `GET /api/teachers`, `POST /`, `DELETE /:id` (refused while they have classes, D-25) |
| Teacher requests (R-20) | `GET/POST /api/requests`, `POST /:id/approve`, `POST /:id/reject` |
| Access requests | `POST /api/access-requests` (public, rate-limited), `GET /`, `GET /departments`, `POST /:id/approve`, `POST /:id/reject` |
| Other | `GET /api/subjects`, `GET /subjects/departments`, `POST /subjects`, `GET /api/analytics`, `GET /api/system/detection`, `GET /api/alerts` (admin history of retired alerts), `GET /api/media/crop/:token` (signed crop), `POST /api/internal/events` (machine key, legacy bridge) |

**Media.** Clips and crops are served from `CLIPS_DIR` through short-lived signed tokens (R-4), with a path check
that refuses anything outside that folder. Naming an Unknown relabels every past clip, because the label is read from
the DB when the replay is opened (R-15).

**Real time** ([`services/realtime.js`](server/APIserver/src/services/realtime.js)). The Socket.IO handshake needs the
JWT, and each event goes only to admins and the teacher who owns that class (S-1): `attendance:marked`,
`unknown:detected`, `unknown:enrolled`, `request:created`, `request:reviewed`. The worker writes straight to MySQL and
does not push events; the dashboards show its results when they load.

**CORS** is an allowlist (`CORS_ORIGINS`); production is same-origin behind the proxy, so it never applies there (S-8).

### 4.4 Database (MySQL 8.4 on the server PC)

`safewatch` (production) and `safewatch_dev` (fixtures). 17 tables:

| Table | Holds |
|---|---|
| `admin_users`, `teachers` | logins (bcrypt) |
| `students` | starts as an Unknown placeholder until named; enrolling teacher; first camera |
| `face_embeddings` | several 512-d embeddings per student (multi-angle); never sent to a browser (S-10) |
| `departments`, `subjects` | catalogue (R-22) |
| `schedules` | one-off class sessions: teacher, subject, date, start/end, cameras (no recurrence: R-2 was decided but not built) |
| `schedule_students` | the class list of each session (R-1); a new session of the same class copies the latest list |
| `cameras` | RTSP URL (masked in the UI), status, entrance region polygon |
| `events` | one row per walk-by: camera, class, time span, student or Unknown, the attendance row it wrote, overall PPE status + violations, clip path, box JSON path, crops |
| `attendance_logs` | present rows (camera or manual), PPE status, violations |
| `unknown_detections` | pending / enrolled / dismissed Unknowns with face samples, possible match, crops |
| `processing_jobs` | one row per recording segment: queued / processing / done / skipped / failed |
| `worker_status` | worker heartbeat + effective detection values |
| `admin_requests` | teacher actions waiting for admin approval (R-20) |
| `access_requests` | public "request access" sign-ups (admin approves) |
| `unsupervised_alerts` | history only (R-9 retired the feature) |

Camera foreign keys from the audit tables are `RESTRICT`: a camera with history cannot be deleted, only disabled.
Times are local wall-clock in `APP_TZ` (Asia/Manila). Migrations: `server/database/migrations/` (r20, r22, s30, s64,
s30b, s37, s38, s39, r1), applied with `deploy/server-pc/prod-migrate.ps1` (dry run by default, `-Apply -Only <id>`,
`-Rollback <id>` refuses to drop tables that hold rows).

### 4.5 Admin Console (`client/adminConsole`) and Teacher Portal (`client/teacherPortal`)

Next.js 15 (App Router), React 18, Tailwind 3, Recharts, Socket.IO client. The two apps share twin components
(`DatabaseView`, `ScheduleView`, `DashboardView`, the replay player and others are kept identical and take a `role`).
Colours come from tokens in `globals.css`; dark is the default, light via `data-theme`. Layouts were rebuilt from
public templates (Untitled UI, shadcn blocks, Tremor, Better Stack) in the Figma project's colours and fonts.

| Page | Admin | Teacher |
|---|---|---|
| Login | ✓ | ✓ (+ public Request access) |
| Dashboard: KPI cards, walk-bys chart, needs-attention, day timeline | all classes | own classes |
| Replays: class list, clip player with boxes drawn on a canvas, PPE / other-people toggles, frame step | all | own |
| Database (attendance): roll with absentees, Mark present, Unknowns to name, CSV | all; delete / dismiss | own; delete / dismiss go to admin approval |
| Schedules: week calendar + list; class-list editor in the session sheet | create, delete, edit lists | read only |
| Students + student profile (PPE per item, attendance by class, replays) | all; Saved faces with Remove | own students in full, others name only |
| Unknowns | (inside Database) | own classes' Unknowns |
| Cameras: add (RTSP), status, entrance-region editor | ✓ | – |
| Camera health: recorder, publishing, class windows, worker state and backlog | ✓ | – |
| Instructors | ✓ | – |
| Alerts (inbox: approvals, requests) | ✓ | own requests |
| Analytics | all | own |
| Settings: subjects, departments, appearance; Detection (worker values, retention) | ✓ | propose a subject, theme |

`/live-cameras` redirects to `/replays` in both apps (R-18).

### 4.6 Raspberry Pi (`raspi-camera-agent/`)

Relay only (R-14). [`relay.sh`](raspi-camera-agent/relay.sh) runs `ffmpeg -c copy` (no re-encode) from the camera's
RTSP URL to `rtsp://<server tailnet IP>:8554/camera_<id>`, with a 10 s input timeout so a dead camera makes it exit and
systemd restart it. `install.sh` installs it as `safewatch-camera-relay@<id>` and retires the old frame-posting agent.
The Pi holds no API key. Setup: [`RASPI_SETUP.md`](raspi-camera-agent/RASPI_SETUP.md).

### 4.7 The legacy frame path (`server/AIserver/app/main.py`)

The original FastAPI service (`/api/frame/process`, `/api/faces/enroll`, …) and `capture_agent.py` are not the
production path and are not started in production. Its writers for unsupervised alerts are removed (R-9). APIserver
still calls it for one feature: **enrolling a face from an uploaded photo** (Students → Add face). With no AIserver
running, that button returns 503 and the dashboard says the service is offline. Naming an Unknown does not need it:
the embedding is copied inside the database.

## 5. A class, end to end

1. **Admin** adds the camera (RTSP URL) and draws its entrance region, adds the teacher, and creates the class session
   in Schedules, then sets the **class list** in the session sheet.
2. At class start minus 30 min the API tells MediaMTX to record that camera; the Pi has been relaying all along.
   Recording stops at the class end. Camera health shows the window as "in session".
3. At 19:00 the scheduled task on gk starts the worker: SSH tunnel to MySQL, SMB shares, worker. It processes each
   finished segment into walk-by events, clips and crops, and writes attendance for recognised students.
4. Next morning the **teacher** opens the Teacher Portal: Database shows the roll (present, absent, seen but not on the
   list) with PPE per student; Replays plays each walk-by with boxes. Unknowns are named from the face preview and
   clip; naming fills that class's attendance (R-12) and makes the student recognisable at the next walk-by.
5. Either side exports the class as CSV (present rows plus ABSENT rows).

## 6. Deployment

### 6.1 Server PC (vf, production)

Windows services under NSSM ([`prod-services.ps1`](deploy/server-pc/prod-services.ps1)):

| Service | What | Listens |
|---|---|---|
| `SafeWatchAPI` | APIserver (`D:\SafeWatchProd`) | 127.0.0.1:4001 |
| `SafeWatchAdmin` | Admin Console (`next start`) | 127.0.0.1:4100 |
| `SafeWatchTeacher` | Teacher Portal | 127.0.0.1:4102 |
| `SafeWatchProxy` | `proxy.js`: one origin per audience | 127.0.0.1:8080 public (teacher + API, admin login refused), 0.0.0.0:4080 tailnet (admin + API), 127.0.0.1:8081 public-admin |
| `SafeWatchMediaMTX` | recorder | :8554 (tailnet publish), 127.0.0.1:9997 |
| `SafeWatchTunnel` | cloudflared Quick Tunnel → :8080 (teachers) | outbound |
| `SafeWatchTunnelAdmin` | **temporary** second Quick Tunnel → :8081 for the owner's testing; `-Action public-admin-off` removes it | outbound |

The Quick Tunnel URL changes whenever its service restarts; `prod-url.ps1` prints the current one. A named tunnel on
an owned domain would fix the URL. Dashboards are built with an empty API URL (same origin), so a new URL needs no
rebuild. Updates: `node tools/dev-hosts.mjs release vf --yes-production` (committed HEAD only), then
`prod-update.ps1 -Restart` (npm ci, both builds, services restarted). Runbook:
[`deploy/server-pc/README.md`](deploy/server-pc/README.md).

### 6.2 Development

Nothing runs on the developer laptop (R-30). `node tools/dev-hosts.mjs` syncs the working tree to three PCs: vf (dev
MySQL `safewatch_dev`, dev API :3001), gk (dev dashboards, e2e runner, Playwright), the kiosk PC (dev worker, pytest).
Runbook: [`deploy/dev-hosts/README.md`](deploy/dev-hosts/README.md).

### 6.3 Production worker (gk)

Scheduled task `SafeWatchProdWorker` (S4U, daily at 19:00) runs
[`gk-prod-worker-run.ps1`](deploy/prod-worker/gk-prod-worker-run.ps1): SSH forward to vf's MySQL, the two SMB shares
as the `swprod` account (recordings read-only, clips read-write), the worker with `OV_THREADS=4` at below-normal
priority, and a RAM watchdog. The watchdog stops the worker below 3.2 GB of free RAM on gk; the run script then waits
inside the window for 4.5 GB free held for 5 minutes and resumes (at most 6 times a night). Everything is torn down
when the window closes at 06:00. Runbook: [`deploy/prod-worker/README.md`](deploy/prod-worker/README.md).

## 7. Privacy and security

- The repository is **public**. No real student's frame, crop, name or embedding is ever committed; screenshots and
  tests use seeded fixture students (`server/APIserver/scripts/seed-dev-data.js`).
- Recordings are kept 7 days; event clips for the term (R-5). Recording happens only in class windows (R-6).
- Face crops and clips are served only through signed, short-lived URLs to users allowed to see that class.
- Embeddings never leave the database in an API response.
- Production MySQL, the API and both dashboards bind to localhost; only the admin proxy (:4080) and MediaMTX publish
  (:8554) are reachable, and only over Tailscale. Teachers reach only the teacher origin through the tunnel.
- Security findings and their fixes are in `docs/PROGRESS.md` Register 1 and `docs/SIGNOFF.md`.

## 8. Testing

| Layer | Suite | Where it runs | Count (2026-11-13) |
|---|---|---|---|
| Dashboards + API end to end | `tests/e2e/*.mjs` (`run-all.mjs`), against the live dev API with SQL checks and Playwright screenshots | gk | 30 suites, 28 asserting PASS + replays probe |
| APIserver unit | `server/APIserver/test/*.test.js` (`node --test`) | gk / vf | 30 |
| Worker + AIserver | `server/AIserver/tests/` (pytest) | kiosk PC | 60 |
| Worker regression | `kiosk-regression.ps1`: a synthetic walk-by video through the whole worker into the dev DB | kiosk PC | ALL PASS |

Every screen was accepted only after its Playwright screenshot was viewed in both themes (and the Teacher Portal at
phone width).

## 9. Known limits (details in `docs/SIGNOFF.md`)

- **No threshold is calibrated on the real deployment camera.** Face match 0.40 / 0.55, `MIN_FACE_PX=50`, blur,
  yaw, PPE confidence 0.5 and the motion settings are starting values. They move only with `calibrate_*.py` output on
  footage from the installed camera (S5.3).
- The physical test (camera + Pi + a real class) has not been run yet.
- Steel-toe detection is weak (precision 0.44 on real footage) until the model's run 2.
- Schedules are one-off rows; recurring classes (R-2) are not built.
- Face enrollment from an uploaded photo needs AIserver, which production does not run.
- The worker runs on a guest PC at night only, so results arrive the next morning, and a busy night on gk can delay
  them further.
- The teacher URL is a Quick Tunnel and changes on every restart.
