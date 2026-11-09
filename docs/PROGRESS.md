# PROGRESS.md — SafeWatch Track, Live State

> Read in full at the start of every session, after `CLAUDE.md`. Update before any `/clear` or
> session end. **Keep under ~400 lines.** Rotate old session entries to `progress-log/YYYY-MM.md`.

## STATUS LINE (paste at the top of every response)
```
[S6 · Design + pages · 4/6 sections · sec 3/11 fixed (S-5, S-10, S-11; S-3 part) · defects 5/27 fixed (D-1, D-24, D-25, D-26, D-27) · screens 15/15 PASS + 6 new PASS (request access, student profile) · S1.0 e2e suite 7 · G1 debt 0]
```

## NEXT CONCRETE STEP
S6 session 3 finished 2026-11-09 (continuation: `docs/track/CONTINUE-S6-SESSION-4.md`).
0. **Server PC is UP (user, 2026-11-09):** `desktop-vf3d79q`, Tailscale 100.73.32.85, Windows 10 22H2. Port 22
   (OpenSSH) open; 3306/3001/3389/5985 closed from outside. User decisions: run the dev servers THERE
   (save laptop memory), set up **dev stack + production** (every production step still its own yes, P2),
   code goes over SSH as a git bundle (no push; repo public), SSH as an **admin** account. **Blocked on the
   user:** the admin username + the laptop key (`~/.ssh/id_ed25519.pub`) appended to
   `C:\ProgramData\ssh\administrators_authorized_keys` (Batch-mode SSH refused 2026-11-09).
   **UPDATE 2026-11-09: key SSH works** (`ssh unkno@100.73.32.85` → DESKTOP-VF3D79Q). Read-only inventory:
   Win10 Pro 19045, Ryzen 7 5700X, 15.9 GB RAM (**1.4 GB free**: it's also a desktop with Discord/Steam),
   AMD RX 6700 XT (not CUDA), C: 321 GB / D: 328 GB free. Node 24.14, npm 11, Git 2.53, Python 3.12,
   cloudflared 2025.8.1 (an old tunnel credential JSON from 2026-04-19, no config.yml, no service),
   Tailscale, sshd, Cloudflare WARP running. **NOT present: MySQL (no service, binary or :3306), Docker,
   pm2, ffmpeg, no SafeWatch folder.** So R-25's "production MySQL on the server PC" does not exist yet:
   there is no production database to migrate; it has to be installed first.
   **DONE 2026-11-09 (user: start empty, native MySQL, two DBs/two users, production builds):** MySQL 8.4.8
   (binaries were already installed) initialised at `D:\SafeWatchData\mysql\data`, service `MySQL84`
   Running/Automatic, `127.0.0.1:3306` only (unreachable over Tailscale, checked), UTC, utf8mb4. DBs
   `safewatch` (user `sw_prod`) + `safewatch_dev` (user `sw_dev`); `sw_dev` → `safewatch` = ERROR 1044 (checked).
   Passwords generated on the server, only in `D:\SafeWatchData\secrets\mysql.env` (Admins+SYSTEM ACL).
   Both DBs are EMPTY (no schema yet). Undo: `Stop-Service MySQL84; sc.exe delete MySQL84`, remove
   `D:\SafeWatchData\mysql`. Next: code via git bundle → `C:\SafeWatch` (or D:), schema + fixtures into
   `safewatch_dev`, schema into `safewatch` (yes per step), APIserver + `next build/start` there.
   Remote shell gotchas: the SSH shell is PowerShell 5.1 (`;` not `&`); multi-line scripts must be copied
   as `.ps1` and run with `-File` (stdin mode breaks here-strings).
1. **Ask the user (P2):** apply the 4 dev-only migrations (r22, r20, s30 events, s64 access_requests)
   to the **production MySQL on the server PC** (R-25: no Aiven). Each needs its own yes; schema dump first.
2. **R-25 follow-up:** AIserver still uploads crops to Supabase (`storage.py`) and `db.py`/`db.js` carry
   Aiven SSL. Confirm with the user that media moves to local disk (served like the event clips, R-4).
3. Next work: S6.4 **Analytics** and **Camera health** (template-first, real API, dataviz rules: one axis,
   status colour only with icon + word, hover layer) → S4.2 taxonomy → S3.0 worker (R-10 lead window).
4. S1.1–S1.3 (pytest, disposable-DB route matrix, socket auth) still open; `tests/e2e/run-all.mjs` is S1.0.

## G2 PHASE TABLE — S6 session 4 (2026-11-09, derived from the continuation + the server inventory)
User yes (2026-11-09, this session): dev-stack steps 1–3 on the server PC; media → the least-used disk
with the most space (checked: D: = Seagate HDD, 328 GB free, not the OS disk; C: = NVMe, OS + games,
319 GB) → `D:\SafeWatchData\media`; production (step 4) asked only after the dev stack passes.
| Item | State | Evidence |
|---|---|---|
| 0a.1 bundle → clone `D:\SafeWatch` + `.env` from `mysql.env` (sw_dev) | **done** | clone at HEAD; `.env` keys only printed; JWT/internal keys generated there; dashboards `NEXT_PUBLIC_API_URL=http://100.73.32.85:3001` |
| 0a.2 npm ci + schema/fixtures into `safewatch_dev` + synthetic clips (`CLIPS_DIR` on D:) | **done** | npm 11 refused the admin lockfile (missing optional platform entries) → regenerated, additions only. **`schema.sql` already contains all 4 migrations** (14 tables; the migration files are only for upgrading existing DBs, so a fresh DB needs schema.sql alone). Seeds OK; the 10 synthetic clip files copied to `D:\SafeWatchData\media\dev\clips\fixtures` |
| 0a.3 build + run API :3001 / admin :3100 / teacher :3102, firewall Tailscale-only, e2e from the laptop | **PASS** | `next build` 68 s / 72 s; `D:\SafeWatchData\run\dev-stack.ps1 start\|stop\|status\|restart-api` (WMI-launched, survives SSH logout; logs `D:\SafeWatchData\logs\dev`); rule "SafeWatch dev (Tailscale only)" 3001/3100/3102 from 100.64.0.0/10, no node.exe app rules exist; tunnel `-L 33063` as sw_dev → `@@hostname` DESKTOP-VF3D79Q / `safewatch_dev`, `safewatch.*` denied. `run-all.mjs` server mode: **7/7** (6 PASS + replays RAN); shots read (admin profile, teacher replays 390 light, admin alerts). Found D-28 |
| S6.4 Analytics | todo | — |
| S6.4 Camera health | todo | — |

## G2 PHASE TABLE — S6 session 3 (2026-11-09, derived from the phase file and the repo)
| Item | State | Evidence |
|---|---|---|
| S6.3b Unknowns → replay clip link (both apps) | **PASS** | `event_ids` live (admin 3 unknowns, teacher 2; schedule-less Unknown in another teacher's class → `[]`); `tests/e2e/unknown-clip-ui.mjs` 19/19; shots read: admin 1440 ×2, teacher 1440 ×2 + 390 ×2, deep link, 2 walk-bys, manual (no clip), API down |
| S6.4 Request access (public page, rate-limited POST, R-20 queue, account on approve) | **PASS** | `access_requests` (dev DB; `SHOW CREATE TABLE` = migration); `/api/access-requests` matrix 24/24 live with DB checks. Design (Claude, 2026-11-09): requester picks the password (bcrypt at once, cleared on review), same 202 for every case (no enumeration), honeypot, 5/h per IP, 100 pending cap. UI: `tests/e2e/request-access-ui.mjs` 18/18 (login link → submit → DB → admin approves in Alerts → new instructor logs in; reject; 400; offline; real 429); shots read |
| S6.4 Student profile page | **PASS** | `/students/[id]` both apps; `/api/events?student_id=` (S-3: teacher gets none for a student seen only in another teacher's class, live); `tests/e2e/student-profile-ui.mjs` 13/13; shots read (admin 1440 ×2, teacher 1440 ×2 + 390 ×2, empty, scoped, 404, API down). Found by looking: API-down showed "No replays yet / Waiting for a name" (false all-clear) and pre-registered names read "Waiting for a name"; both fixed |
| S6.4 Analytics page | todo | — |
| S6.4 Camera health page | todo | — |
| S1 checked-in e2e suite with setup/teardown | **done** (S1.0 only) | `tests/e2e/run-all.mjs --own-api`: 7 suites, reseed per suite, own API restart for the limiter; first full run: 6 PASS + replays-ui RAN (probe-only). S1.1 pytest / S1.2 disposable-DB route matrix / S1.3 sockets still todo |

## G2 PHASE TABLE — S6 (2026-11-09, derived from the phase file and the repo)
Stack for screenshots: dev MySQL `safewatch-dev-mysql` :33062 + `seed-fixtures.js`; APIserver :3001;
dashboards on **:3100 admin / :3102 teacher** (:3000/:3002 are taken by ArchieShoppe dev servers).
Figma frames: `design/figma/*.png` (gitignored). Page order (user): login → dashboard → database →
schedules → instructors → alerts → settings → camera/replays → teacher pages → missing pages.
| Section | State | Evidence |
|---|---|---|
| S6.0 Figma intake | **done** | R-18..R-22 decided; tokens sampled from PDF vectors (#101010/#1a1a1a/#2b2b2b/#ff3030/#00ff26/#ffe900), fonts by eye (Outfit app, Poppins login) → both `globals.css`/tailwind/layout; DESIGN.md rewrite todo |
| S6.1 Foundation | part (shell done: grouped template sidebar `ShellFrame` twin, phone sheet, header search/bell/theme) | Figma tokens in both apps; `ThemeToggle` + pre-paint boot script (persists, `sw-theme`) on login, shell todo; `pin-dark`, `hazard-stripes` utilities; lucide-react 0.468 |
| S6.2 Existing 15 screens | **15/15 PASS** | Replays PASS 2026-11-09 (session 2) on the S3.0 events API |
| S6.3 Home + schedules table | **done** | dashboards PASS; schedules week/list + detail sheet PASS |
| S6.3b Replays (R-14/R-18/R-21) | **part** (player + Unknowns link PASS) | clip player + canvas overlay + live relabel PASS; Unknowns→clip link PASS (session 3); backlog estimate todo (worker) |
| S6.4 New pages | **part** | Alerts (+approvals) and Settings PASS in both apps; Analytics / Camera health / Student profile page todo |
BEFORE observations: mobile sidebar never collapses (takes ~half of 390 px); D-2 visible on both dashboards and Unknowns.

## G2 PHASE TABLE — S3.0 slice (2026-11-09, S6 session 2; derived from the phase file and the repo)
Scope this session: the **events contract** the worker will write and the Replays player reads. The
worker itself waits for S4.2 (no deployed PPE model). Fixture events = synthetic clips (coloured
blocks, no people, P1) generated by a script, not by the worker.
| Item | State | Evidence |
|---|---|---|
| `events` table (idempotent `event_key`, clip + box JSON paths, links to attendance/unknown) | **done** (dev DB) | `SHOW CREATE TABLE events` matches the migration; 20 fixture rows, 20 distinct keys |
| APIserver `GET /api/events`, `/:id` (annotations + live label), signed clip URL (R-4) + Range stream; S-3 scoped | **done** | live matrix 20/20: admin 20 / teacher 17, 403 foreign, 206 Range, token misuse 401/403, rename → label changes (MySQL `enrolled`, student 206) |
| Fixture clip generator (ffmpeg via `imageio-ffmpeg`, H.264 faststart) + seeded events | **done** | 5 clips (h264 1280×720 15 fps, 4.5 s), frame viewed: block figure + "SYNTHETIC FIXTURE" watermark |
| Recording lead window (R-10), `processing_jobs`, worker, backlog metric, regression video | todo (after S4.2) | — |
| `GET /api/events/summary` (class list counts, pending unknowns only) | **done** | live matrix 22/22 (`tests/e2e/events-api.mjs`) |

## G2 PHASE TABLE — S4 (2026-11-09, derived from the phase file and the repo)
| Section | State | Evidence |
|---|---|---|
| S4.1 Dataset build | **done 2026-11-09** | `scripts/kaggle/build_dataset.py` → `C:/SafeWatchData/kaggle/safewatch-ppe-v1.zip`; counts equal source totals |
| S4.2 Taxonomy unification | todo | `ppe_detector.py:9` still old 10 classes; `keybinds.json` helmet/vest |
| S4.3 Bootstrap/production | todo | `runs/train/safewatch_ppe_bootstrap` stopped at epoch 32/60 |
| S4.3b Kaggle | **run 1 COMPLETE 2026-11-09** | yolo26m @1280, early stop ep 104 (best 64), 1.95 h. Val 59 frames (`dji_0378`): **mAP50 0.903 / mAP50-95 0.507**. `best.pt` in `C:/SafeWatchData/kaggle/run1/output/` (not copied: S4.2 first) |

Run 1 per class (P / R / mAP50): eyeshield_proper .755/.864/.890 · eyeshield_improper .876/.742/.859 ·
upper_proper .871/.946/.934 · upper_improper .822/.887/.933 · lower_proper .829/.868/.927 ·
lower_improper .900/.875/.932 · steel_toe_proper .868/**.659**/.894 · steel_toe_improper .843/.732/**.779** ·
person .951/.977/.979. Weak spot: boots (40% of steel_toe_proper missed as background). Same-room val
clip, so optimistic; not deployment-camera evidence.
| S4.5 Annotation | todo | rulebook draft in CLASSES.md §6 unconfirmed; Drive videos not downloaded (D: full) |
| S4.4 Licence | todo | — |
| Face test (§4e) | waiting on the user | naming sheets at `C:/SafeWatchData/face_naming/` (3 sheets, 24 groups, 150 faces) |

## G2 PHASE TABLE — S0 (2026-10-19, derived from the phase file and the repo)
| Section | State | Evidence |
|---|---|---|
| S0.1 Land WIP | todo | `git status`: 34 M, 13 ?? (2026-10-19). `tsc` clean in both apps |
| S0.2 SUSPECTED items | todo | D-2, S-2, S-6, D-12, D-4 open |
| S0.3 BEFORE shots | **done 2026-11-09** | 44 PNGs in `design/before/` (15 screens × dark/light + teacher 390×844), all viewed, fixture-only (P1) |
| S0.4 Doc hygiene | partly done | specs moved and the continuation doc archived 2026-10-19. README/SETUP/Documentation still to do |
| S0.5 Registers | partly done | skeletons below, filled from SYSTEM-ANALYSIS. S0.2 results pending |
| S0.6 Rulings | todo | R-1 to R-8 not asked yet |

---

## REGISTER 1 — Security (source: `track/SYSTEM-ANALYSIS.md` §3)
| ID | Short | Status | Reproduced | Attack test | Fixed | Verified live |
|---|---|---|---|---|---|---|
| S-1 | Socket.IO unauthenticated, global broadcast | CONFIRMED (code) | – | – | – | – |
| S-2 | MediaMTX read/publish without auth | SUSPECTED | – | – | – | – |
| S-3 | Teacher routes not scoped to own schedules | **PART-FIXED 2026-11-09** | yes (teacher saw all 17 rows) | – | GET attendance/unknowns scoped; requests, instructor, export, manual ownership-checked (GET /schedules/:id, enroll still open) | 403 on other-teacher row, live |
| S-4 | Unknown-enroll can relabel any student | CONFIRMED (code) | – | – | – | – |
| S-5 | No login rate limiting | **FIXED 2026-11-09** | yes (12 wrong passwords → 12 × 401, live) | `tests/e2e/auth-ratelimit.mjs` 3 FAIL before | `middleware/rateLimit.js`: failed attempts only, 10 per IP+email / 30 per IP per 15 min, both login routes; `TRUST_CF_CONNECTING_IP=1` behind the tunnel; login page "locked" state | 10 × 401 then 429 + Retry-After 900; valid logins never throttled; UI message (1440 + 390, both themes) |
| S-6 | Public Supabase crop URLs | CONFIRMED (code), bucket TBD | – | – | – | – |
| S-7 | Public repo vs closed licence | CONFIRMED, ruling R-3 | – | – | – | – |
| S-8 | CORS `*`, one shared machine key | CONFIRMED | – | – | – | – |
| S-10 | `GET /api/unknowns` returned `ud.*` incl. 512-float **face embeddings** to every browser | **FIXED 2026-11-09** | yes (code + response) | – | explicit column list | `embedding` absent from live response |
| S-11 | `GET /api/cameras` returned `stream_url` (RTSP credentials) to every logged-in user incl. teachers | **FIXED 2026-11-09** | yes (SELECT *) | – | teachers get no stream_url; admins get the password masked | teacher response has no field; admin sees `viewer:****@` (live) |
| S-9 | Student footage likely public: Roboflow project `<roboflow-workspace>/datasets-take-2-annotate-vid-4` (README: CC BY 4.0, Universe URL) and the Drive video folder listable by anyone with the link | CONFIRMED (Drive listing works without login); Roboflow visibility to check | – | – | – | – |

## REGISTER 2 — Defects (source: `track/SYSTEM-ANALYSIS.md` §4)
| ID | Short | Status | Reproduced | Test seen failing | Fixed | Verified live |
|---|---|---|---|---|---|---|
| D-1 | CSV export sends no auth header | **FIXED 2026-11-09** | code | – | blob download with auth (`useDatabaseData.exportCsv`) | UI download → 7-line CSV (live) |
| D-2 | Schedule match timezone | **REPRODUCED 2026-11-09** (UI) | admin dashboard "Today's sessions 0 / No schedules today" with 4 schedules dated today (local) at 20:57Z; Unknowns cards show local 04:30 rows as 12:45 PM (+8h): pool `timezone:'+00:00'` reads local wall-clock as UTC. **Also: the DB mixes two conventions**: detection times are local wall-clock, `created_at`/`reviewed_at` (CURRENT_TIMESTAMP/NOW()) are real UTC. UI reads them with `dbWall` vs `dbUtc` (format.ts) until S3 fixes the source | – | – | – |
| D-3 | Attendance only when tracklet ends | CONFIRMED (code) | – | – | – | – |
| D-4 | Unbounded tracklet memory | CONFIRMED (code) | – | – | – | – |
| D-5 | PPE taxonomy mismatch, no model deployed | CONFIRMED (code) | – | – | – | – |
| D-6 | No class roster | CONFIRMED, ruling R-1 | – | – | – | – |
| D-7 | Violations by unrecognised people in class not recorded | CONFIRMED (code) | – | – | – | – |
| D-8 | Unknown enroll not transactional | CONFIRMED (code) | – | – | – | – |
| D-9 | No schedule recurrence | CONFIRMED, ruling R-2 | – | – | – | – |
| D-10 | No pagination | CONFIRMED (code) | – | – | – | – |
| D-11 | WORKERS>1 trap | CONFIRMED (code) | – | – | – | – |
| D-12 | MediaMTX host networking / `:latest` | SUSPECTED | – | – | – | – |
| D-13 | Alerts upload full frame | CONFIRMED (code) | – | – | – | – |
| D-14 | Enroll doesn't validate student id | CONFIRMED (code) | – | – | – | – |
| D-15 | Deprecated startup hook, `--reload` | CONFIRMED | – | – | – | – |
| D-16 | PPE verdict per frame, shared by everyone in it | CONFIRMED (code) | – | – | – | – |
| D-17 | Walker's frames break into one-frame tracks; 3-frame PPE rule unreachable | CONFIRMED (logic) | – | – | – | – |
| D-18 | Small faces lost at det_size 640 | SUSPECTED | – | – | – | – |
| D-19 | Agent: blocking POST, full-res JPEG, stale RTSP frames | CONFIRMED / SUSPECTED | – | – | – | – |
| D-20 | Blur ranked on the whole frame, not the face | CONFIRMED (code) | – | – | – | – |
| D-21 | Unknowns never linked to their class (schedule_id NULL) | CONFIRMED (code) | – | – | – | – |
| D-22 | No class detection window / lead time; processes 24/7 | CONFIRMED vs requirement | – | – | – | – |
| D-24 | Admin enroll/dismiss wrote the admin id into `reviewed_by`/`enrolled_by` (TEACHERS FKs): wrong attribution | **FIXED 2026-11-09** | code | – | `reviewed_by_admin` column; teacher-only FK writes | admin dismiss → reviewed_by NULL, reviewed_by_admin 1 (live) |
| D-25 | Deleting an instructor cascaded schedules → attendance: one click erased all their classes' records; create had no email/password validation | **FIXED 2026-11-09** | code (FK cascade chain) | – | DELETE refuses (409 + counts) while classes exist; express-validator on create | UI: 409 "3 classes with 15 records", nothing deleted (live) |
| D-26 | Camera create rejected every `rtsp://` URL (`isURL` default protocols http/https/ftp): no real camera could be added from the dashboard | **FIXED 2026-11-09** | yes (400 on rtsp) | – | protocols rtsp/rtsps/http/https | UI add with rtsp URL → row with full URL (live) |
| D-27 | Database/Unknowns showed "checked after naming" for an Unknown, but the rule is Unknowns get PPE checked like anyone (the event already carries `ppe_status`) | **FIXED 2026-11-09** | UI: clip "Unknown · full PPE", row "not checked" | yes (`unknown-clip-ui.mjs` D-27 checks 2 FAIL before) | `/api/unknowns` returns the worst walk-by PPE + violations (S-3 scoped); row chips + sheet PPE check | eye-shield-missing event → row "Eye shield: missing", sheet "Missing" (live, 21/21) |
| D-23 | Unknown keeps first preview + one embedding; weak recognition after naming | CONFIRMED (code) | – | – | – | – |
| D-28 | `GET /api/students/:id/enrollment-status` answered **500** whenever AIserver was unreachable (axios network error fell through to the error handler) | **FIXED 2026-11-09** | yes: server-PC stack (no AIserver), API log AggregateError, `student-profile-ui` FAIL | yes (500 in the console) | 503 `{"error":"Face recognition service offline"}` when the request got no response | live 503 from 100.73.32.85; panel shows "service is offline"; suite accepts that one 503 only while the banner shows (13/13) |

## REGISTER 3 — Screens (15. Confirm in S0.5)
| App | Screen | BEFORE | AFTER dark | AFTER light | Note | Status | Passes |
|---|---|---|---|---|---|---|---|
| admin | login | ✓ | ✓ | ✓ | split auth after Untitled UI login-split-mockup (§2c); Figma splash kept; states: idle/submitting/error/offline/success on live API | **PASS 2026-11-09** | 3 |
| admin | dashboard | ✓ | ✓ | ✓ | re-laid out after shadcn dashboard-01 + SOC feed (§2c): KPI cards, walk-bys bar chart, needs-attention, day timeline, classes table; states: loading/populated/empty/error(no false all-clear)/live (socket 10→11 verified) | **PASS 2026-11-09** | 3 |
| admin | attendance → **Database** | ✓ | ✓ | ✓ | data table after shadcn tasks block + detail sheet (§2c); identify (possible match / new / existing), instructor, delete or request (R-20), mark present, CSV (D-1 fixed); 7 UI flows verified in DB | **PASS 2026-11-09** | 2 |
| admin | cameras | ✓ | ✓ | ✓ | device-fleet cards (§2c): status control, masked RTSP (S-11), today's classes, last sighting, add (D-26 fixed), history-409 delete | **PASS 2026-11-09** | 2 |
| admin | live-cameras → **Replays** (`/replays`). NVR event-review layout (§2c): class list with replay counts, player with canvas box overlay (frame-synced), PPE/other-people toggles, frame step, speeds, walk-by band on the scrubber, class timeline, filters. States: populated / violation / empty filter / class in progress / not processed / clip missing / API down; live relabel after naming | ✓ | ✓ | ✓ | synthetic fixture clips (no people) | **PASS 2026-11-09** | 3 |
| admin | schedules | ✓ | ✓ | ✓ | calendar week view (overlap columns, now-line) + list grouped by department + detail/create sheets (§2c); create/409 overlap/delete verified in DB | **PASS 2026-11-09** | 3 |
| admin | students | ✓ | ✓ | ✓ | contacts-directory table + profile sheet (§2c); add, rename, multi-angle enrollment via live AIserver (silhouette → "No face detected", no embedding written), honest AIserver-offline state | **PASS 2026-11-09** | 2 |
| admin | teachers → **Instructors** | ✓ | ✓ | ✓ | team-directory card grid + profile sheet (Untitled UI team pattern, §2c); add (new account logs in), D-25 409 shown, remove verified in DB | **PASS 2026-11-09** | 1 |
| admin | **alerts (new)** | n/a | ✓ | ✓ | inbox (GitHub/Linear notifications pattern, §2c): filter rail, pinned approvals with inline approve/reject (R-20), day groups; approve applied + reject verified in DB | **PASS 2026-11-09** | 3 |
| teacher | **alerts (new)** | n/a | ✓ | ✓ | same twin; own classes + "My requests" status | **PASS 2026-11-09** | 3 |
| admin | **settings (new)** | n/a | ✓ | ✓ | shadcn settings layout (§2c): subject catalogue + add (409 dup shown), departments, appearance | **PASS 2026-11-09** | 1 |
| admin + teacher | **student profile (new)** | n/a | ✓ | ✓ | TailAdmin/shadcn profile pattern (§2c): identity card, KPI strip, PPE-by-item meters (one neutral ink, dataviz rules), attendance by class → Database sheet, walk-by replays player; states loading/populated/empty/scoped/404/API down (no false all-clear) | **PASS 2026-11-09** | 3 |
| teacher | **request access (new, public)** | n/a | ✓ | ✓ | Untitled UI sign-up split + steps panel on the shared `AuthFrame` (§2c); live departments, password checklist, honeypot; states idle/400/offline/429/success; admin decides in Alerts ("Approve account"), bell counts approvals | **PASS 2026-11-09** | 2 |
| teacher | **settings (new)** | n/a | ✓ | ✓ | propose subject → R-20 request + "My proposals"; theme persists across reload (S6.1) | **PASS 2026-11-09** | 1 |
| teacher | login | ✓ | ✓ | ✓ | twin of admin (`LoginScreen.tsx`); 390×844 red header band | **PASS 2026-11-09** | 3 |
| teacher | dashboard | ✓ | ✓ | ✓ | same twin (`DashboardView` variant=teacher); own 3 classes only; 390×844 sheet nav | **PASS 2026-11-09** | 3 |
| teacher | attendance → **Database** | ✓ | ✓ | ✓ | same twin `DatabaseView` role=teacher; requests instead of delete/dismiss; scoped (S-3) | **PASS 2026-11-09** | 2 |
| teacher | live-cameras → **Replays** | ✓ | ✓ | ✓ | same twin, own classes only (S-3); 390×844 compact tags; Unknown named via API → open clip relabelled live | **PASS 2026-11-09** | 3 |
| teacher | schedule | ✓ | ✓ | ✓ | same twin, read-only, own classes; phone defaults to agenda list | **PASS 2026-11-09** | 3 |
| teacher | students | ✓ | ✓ | ✓ | same twin; rename verified in DB | **PASS 2026-11-09** | 2 |
| teacher | unknowns | ✓ | ✓ | ✓ | `DatabaseView` pre-filtered to Unknown; MY STUDENT / NOT MY STUDENT / INSTRUCTOR | **PASS 2026-11-09** | 2 |

## REGISTER 4 — Endpoints (cases: 401 · 403 role · 403 owner · 400 · happy)
APIserver (28): `POST /api/auth/admin/login` · `POST /api/auth/teacher/login` ·
`GET /api/students` · `GET /api/students/:id` · `POST /api/students` · `PATCH /api/students/:id/name` ·
`POST /api/students/:id/enroll-face` · `GET /api/students/:id/enrollment-status` ·
`GET /api/attendance` · `GET /api/attendance/export` · `GET /api/attendance/summary/:schedule_id` ·
`POST /api/attendance/manual` · `GET /api/schedules` · `GET /api/schedules/:id` · `POST /api/schedules` ·
`DELETE /api/schedules/:id` · `GET /api/cameras` · `POST /api/cameras` · `PUT /api/cameras/:id/status` ·
`DELETE /api/cameras/:id` · `GET /api/unknowns` · `POST /api/unknowns/:id/enroll` ·
`POST /api/unknowns/:id/dismiss` · `GET /api/teachers` · `POST /api/teachers` · `DELETE /api/teachers/:id` ·
`POST /api/internal/events` · `GET /api/alerts` · `GET/POST /api/requests` · `POST /api/requests/:id/approve|reject` · `POST /api/unknowns/:id/instructor` · `DELETE /api/attendance/:id` · `GET /api/subjects` · `GET /api/subjects/departments` · `POST /api/subjects` (R-22, 5 cases verified 2026-11-09) · `GET /api/events` · `GET /api/events/:id` · `GET /api/events/:id/clip?token=` (S3.0, 20 cases 2026-11-09)
AIserver (7 + health): `GET /` · `GET /api/stats` · `POST /api/detect` · `POST /api/frame/process` ·
`POST /api/faces/enroll` · `GET /api/faces/enrollment-status/:id` · `POST /api/faces/refresh-cache`
*(S0.5 turns this into a per-route table with the five cases each.)*

---

## OPEN RULINGS (ask in S0.6, each with a recommendation)
| ID | Question | Recommendation | Answer |
|---|---|---|---|
| R-1 | Roster model | `schedule_students` keyed per class, so "absent" means something | **DECIDED 2026-11-09** (as recommended) |
| R-2 | Schedule recurrence | weekly recurrence rule + generated sessions | **DECIDED 2026-11-09** (as recommended) |
| R-3 | Repo visibility | **private** (minors' biometrics, "closed" licence) | **DECIDED 2026-11-09**: private. The user flips it on GitHub; until an anonymous `ls-remote` fails, treat the repo as public (P1 unchanged) |
| R-4 | Crop delivery | private buckets + signed URLs (short TTL) | **DECIDED 2026-11-09** (as recommended) |
| R-5 | Retention window | ask. Crops doubled the volume | **DECIDED 2026-11-09:** raw recordings 7 days; event clips + box JSON kept for the term |
| R-6 | Recording | schedule-scoped (privacy, disk) | **DECIDED 2026-11-09** (as recommended) |
| R-7 | Enable cleanup schedule | yes, after one reviewed dry run | **DECIDED 2026-11-09** (as recommended) |
| R-8 | Live-view auth | MediaMTX JWT auth checked against APIserver | **DECIDED 2026-11-09** (as recommended) |
| R-9 | Detect only in class windows; retire unsupervised alerts | — | **DECIDED by the user 2026-10-19** |
| R-10 | Lead time before class start | 30 min global default (`DETECTION_LEAD_MINUTES`), optional per-schedule override | **DECIDED 2026-11-09** (as recommended) |
| R-11 | Back-to-back classes on one camera | clip the lead window at the previous class's end; attribute by roster once R-1 exists | **DECIDED 2026-11-09** (as recommended) |
| R-12 | Naming an unknown backfills that class's attendance | yes | **DECIDED 2026-11-09** (as recommended) |
| R-13 | User added a YOLO `face` class (not in the repo yet, likely Roboflow) | remove it: identity uses SCRFD + landmark alignment, and person association already uses containment. If kept, add it to `CLASSES` (D-5) | **DECIDED 2026-11-09** (as recommended) |
| R-14 | Record → process offline → annotated replays; no live feed; no GPU, latency OK | — | **DECIDED by the user 2026-10-19** |
| R-15 | Draw boxes in the browser from JSON vs burn them into the video | browser overlay (names update after an Unknown is named, one stored copy) | **DECIDED 2026-11-09** (as recommended) |
| R-5b | Retention: full recordings vs event clips | recordings ≈7 days, event clips for the term (ask) | **DECIDED 2026-11-09** (same as R-5) |
| R-16 | Figma is the design source of truth; build only what Figma lacks; Claude-viewed Playwright gate | — | **DECIDED by the user 2026-11-09** |
| R-17 | Train on Kaggle first; Claude-assisted annotation of new videos | — | **DECIDED by the user 2026-11-09** |
| Q1–Q3 | Class questions | **ANSWERED 2026-11-09:** no vest (coverall upper/lower), no helmet, head = attendance, rulebook yes | final taxonomy + draft rulebook in `track/CLASSES.md` (❓ confirm) |
| R-18 | Figma Camera page shows LIVEFEED vs R-14 no live feed | latest replays + event list in the Camera layout | **DECIDED 2026-11-09:** replays in the Camera layout; nav renamed Replays |
| R-19 | Figma self sign-up vs admin-provisioned accounts | admin-provisioned, or sign-up only with admin approval | **DECIDED 2026-11-09:** admin-provisioned; sign-up frames are drafts. **Amended 2026-11-09:** a "Request access" page (name, email, department) → admin approval in the R-20 queue; the account exists only after approve |
| R-20 | Which teacher actions need admin approval (Figma "waiting for admin approval") | delete, dismiss, add subject | **Backend done 2026-11-09** (`/api/requests`, 24-case matrix live; dev DB only). **DECIDED 2026-11-09:** teacher delete / dismiss-unknown / add-subject → admin request (Notifications); naming stays immediate |
| R-21 | Who uses the per-subject protection view (Desktop 9–12, phone frames) | ask | **DECIDED 2026-11-09:** Teacher Portal per-class Replays/compliance page (phone-first); no student logins |
| R-22 | Departments, subjects + EDP codes, shifts, "Instructor" outcome in the data model | add them (needed by the Figma schedules and DB pages) | **DECIDED 2026-11-09:** add departments, subjects + EDP code, shift (derived from start), INSTRUCTOR outcome. Dev DB only; Aiven needs its own yes (P2). **Backend done 2026-11-09**: `migrations/2026-11-09_r22_departments_subjects.sql` applied to dev DB only; `/api/subjects` (+`/departments`), schedules join subject/EDP/department; verified 401/403/400/409/201 live. **Aiven NOT migrated (needs yes)** |
| R-23 | Where to put the Drive videos | — | **Resolved 2026-11-09:** user approved deleting the raw SH17 download (`scripts/bootstrap/sources/sh17`, 27 GB, can be re-downloaded from Kaggle); D: now 28 GB free. Videos can go to `D:\SafeWatchData\videos` |
| R-24 | S6 design before S2/S3 | — | **DECIDED by the user 2026-11-09** (keep pages redoable) |
| R-25 | Where production data lives | — | **DECIDED by the user 2026-11-09:** "no aiven, everything is hosted in the server pc with the database". Code still has Aiven SSL + Supabase Storage leftovers (`db.js`, `db.py`, `storage.py`) → migrate media to local disk (todo, S2) |
| – | Commit the untracked `package-lock.json` files | yes (reproducible installs) | – |
| – | Push 15 local commits (G11) | yes, after R-3 | – |

## G1 — UNVERIFIED CHUNKS (max 1)
*(none)*

## CONTEXT DEGRADATION LOG (G5, including "no symptoms")
| Date | Boundary | Result |
|---|---|---|
| 2026-11-09 | S6 session 3 (R-25, S6.3b link, D-27, S-5, request access, student profile, S1.0) | No symptoms. 4 test-script bugs caught as test bugs (hard-coded ids after reseed, innerText newlines, player buttons matched as list rows, Python escaping in patch scripts → switched to Edit). 4 app bugs found only by looking at screenshots: crops pushing identify actions below the fold, manual mark with empty tiles, profile API-down state claiming "No replays / Waiting for a name" (false all-clear), pre-registered names read as unnamed. My own runner first reported a probe-only suite as PASS; relabelled RAN |
| 2026-11-09 | S6 session 2 (Kaggle, rulings, S3.0 slice, Replays) | No symptoms. 6 test-script bugs were caught as test bugs (locators, a heredoc escape, wrong Unknown targeted) and re-run; 4 real app bugs were found by looking at screenshots, not by tsc: overlay one frame ahead, crowded phone tags, missing-clip retry never fired (identical signed URL in the same second), false "not processed" when the API is down. All fixed and re-shot |
| 2026-11-09 | S6 session 1 (long autonomous run, ~30 commits) | No symptoms seen. Every PASS rests on a viewed screenshot + live-API flow with SQL checks; 3 test-script mistakes were caught as test bugs (not app bugs) and re-run. State saved continuously in PROGRESS + CONTINUE file |
| 2026-10-19 | Track setup (analysis + docs only, no product code changed) | No symptoms. Every finding was checked against code read this session. D-2 and S-2 are marked SUSPECTED rather than asserted |

## SESSION LOG (rotate to `progress-log/` when the phase changes)
### 2026-10-19 — Track setup
Read the whole system at `7c34fa7`. Wrote `CLAUDE.md`, `docs/track/*`, and this file, modelled on
EngiRent's `docs/redesign/` package with its gates. Moved the six spec docs to `docs/specs/` and
archived `SAFEWATCH_CONTINUATION.md`. Added the gates hook and `tools/phase-report.mjs`.
**Run:** both dashboards `tsc --noEmit` (exit 0), a secret sweep (clean), anonymous `ls-remote`
(the repo is public). **Not run:** any server, any DB query, any browser.

### 2026-10-19 — Walk-past constraint (user)
User: students **walk past** the camera; they don't stop to be scanned. Re-analysed the AI pipeline
against that and added SYSTEM-ANALYSIS §2a (the AI stack) and §4a (walk-past analysis), defects
D-16 to D-20, S3.7 and S5.5. D-3 reframed: it hits people who linger, not walkers. Placement
(walking toward the camera at a choke point) added as a ruling in S5.2. Code read only; nothing
run.

### 2026-10-19 — Detection rules (user)
User rules: every new face starts Unknown; detect only in a class window (e.g. from 7:00 for a
7:30–9:00 class); unknowns get PPE checked; teachers name them from a preview so they're recognised
next time. Added SYSTEM-ANALYSIS §4b, D-21 to D-23, rulings R-9 (decided) to R-12, and S3.8.
Found that `unknown_detections.schedule_id` is always NULL (D-21). Code read only.

### 2026-10-19 — Face cropping and camera mounting (user)
User: added a face class to the AI model (not found in any repo `data.yaml` or keybinds, so
probably Roboflow); camera is beside the entrance, facing it; students walk toward it, then pass by.
Added SYSTEM-ANALYSIS §4a mounting (a recognition zone at about 2.5–5 m; pass-by is profile),
§4c (cropping and alignment are built in; zooming adds no information; quality gate; crop the region
at full resolution), R-13, S3.7 quality-gate and region boxes, and the S5.2 zone check. Pixel
numbers are estimates until S5.2.

### 2026-10-19 — Architecture switch to record → process → replay (R-14, user)
No GPU; latency is acceptable; no live feed. Dashboards show annotated replay clips per walk-by. The
Pi relay and schedule-scoped MediaMTX recording already exist (`relay.sh`,
`recordingScheduler.js`). Missing: lead time, the offline worker, events, clips, box JSON, the
Replays UI. Added SYSTEM-ANALYSIS §1a, S3.0, S6.3b, and a rewritten S2.4. RULED as superseded: S3.7
D-17 ×2 and D-19, S3.8 D-22 frame gating, S5 Pi-side frame picking (G9: kept with their
rulings, not deleted).

### 2026-11-09 — Figma, Playwright gate, Kaggle, dataset analysis (user)
Rules added: Figma is the source of truth (TRACK-RULES §2b, S6.0); no page passes without a
Claude-viewed Playwright screenshot (§3); train on Kaggle first (S4.3b, private datasets, G11);
Claude-assisted annotation (S4.5); dataset images may be sent to Claude (§2a). Dataset analysis in
SYSTEM-ANALYSIS §4d. **Run:** label statistics over all 4 datasets; viewed 2 frames plus 1 with
its labels drawn (a scratchpad copy only, nothing committed). Key finding: `torso` marks the
coverall top, not a vest, so the A0 rename plan may be wrong (CLASSES.md Q1).

### 2026-11-09 — Answers, Figma inventory, take-2 dataset, Drive folder
User answers: no vest, no helmet, head = attendance. Final taxonomy written in CLASSES.md (upper/
lower PPE, face_front/back; R-13 reversed: face_front becomes the full-resolution crop region for
SCRFD). **Run:** extracted `Thesis UI.zip` (107 PDFs) and the take-2 COCO zip into the scratchpad,
rendered and viewed all 107 frames, computed take-2 stats (100 portrait frames, one clip, random
split leaks), listed the public Drive folder (11 videos, nothing downloaded). Added `*.zip` to
.gitignore. The two take-2 zips have the same file list but differ in content. Used the first;
not investigated. Wrote FIGMA-INVENTORY.md, S-9, R-18 to R-23.

### 2026-11-09 — Face recognition feasibility test (SYSTEM-ANALYSIS §4e)
**Run:** buffalo_l on 156 take-2 Face_front boxes (scratchpad only). Detection 96% on crops; median
face 50 px; 25% pass the ≥60 px / yaw ≤30° gate; clusters looked clean (no mixed person seen) but one
person splits into several groups; ≈4 s per frame on CPU. Recognition rate NOT measured: it needs
the user to name the clusters (ground truth). Next: a cluster-naming sheet, then match rates at
0.40/0.45/0.50.

### 2026-11-09 — Kaggle package built; face-naming sheets; next session = S6
**Run:** `build_dataset.py` (421 imgs → 362 train / 59 val; val = `dji_0378`, chosen because take-2
part a has 0 proper examples and part b has all of them). Counts verified; 2 converted frames viewed.
Notebook smoke-tested by executing its own cells on CPU (caught a `
` bug). Stray val plots
written to `runs/detect/` were removed. Face-naming sheets built and sheet 1 viewed (loose 0.5
grouping, so some groups are probably mixed: the user marks them). **Not run:** any Kaggle upload
(G11), any GPU training. Take-2 is filmed in the real workshop (blue floor, backlit door).
Next session: `docs/track/CONTINUE-S6-SESSION-1.md`.

### 2026-11-09 — Kaggle run 1 launched; D: freed; commit; rule G7b
User: (1) "you do it" → uploaded the private dataset and pushed the private notebook (status
RUNNING); (2) yes → deleted `scripts/bootstrap/sources/sh17` (27 GB), D: 1.3 → 28 GB free;
(3) "go" → committed the track docs and Kaggle code (not pushed; pushing is G11, public repo).
New rule **G7b**: every session ends with the continuation prompt pasted in the conversation.
The Kaggle CLI 2.2.5 lives in the scratchpad venv (`pip install kaggle six`). It mangles `C:/` paths,
so run it from inside `C:/SafeWatchData/kaggle` with relative `-p`.

### 2026-11-09 — Face recognition rate test (placeholder labels)
User: "for testing just name them randomly". Claude labelled 91 of 150 faces it could identify by
eye (Test Student A–I) and left 59 out as unsure, because random names would only test the clustering
against itself. Enrolled the 3 best faces per person and tested the remaining 68. Front-ish faces:
53% correct at 0.40 → **89% at 0.50, 0 wrong-person**. Not calibration evidence: same clip, Claude
labels, DJI camera (SYSTEM-ANALYSIS §4e). In production the assigned teacher names Unknowns on the
Unknowns page (the Figma "THIS IS … ?" frame), as planned in §4b and D-23.

### 2026-11-09 — S6 session 1: rulings, BEFORE shots, full redesign on the live API (autonomous)
User asleep; ran autonomously. Rulings R-18..R-22 decided (all as recommended). New rules (§2c):
all Figma layouts count as bland → re-lay out every page from real online templates; test every page
against the real APIserver. **Built + verified (Playwright shots read by Claude, UI flows checked in
MySQL):** login, dashboards, Database/Unknowns, Schedules, Instructors, Students, Cameras PASS;
new Alerts (+R-20 approvals) and Settings pages PASS; Replays FAILED (blocked on S3.0).
**Backend:** R-22 departments/subjects/EDP, R-20 `admin_requests` + approve/reject, instructor
outcome (dev DB only; Aiven not migrated). **Found + fixed:** S-10 (face embeddings sent to browsers),
S-11 (RTSP credentials to teachers), S-3 part, D-1, D-24, D-25 (instructor delete wiped attendance),
D-26 (rtsp URLs rejected). D-2 reproduced (two time conventions in the DB). Dashboards run on
:3100/:3102 (ArchieShoppe holds :3000/:3002). **Not run:** any Aiven/Supabase/Pi write, any push.

### 2026-11-09 — S6 session 2: Kaggle run 1, rulings, S3.0 events API, Replays PASS
Kaggle run 1 COMPLETE (mAP50 0.903; boots weakest), numbers in the S4 table. User answered (all as
recommended): Aiven migrations YES (blocked: no credentials on this machine), Request-access sign-up,
rulings R-1..R-8, R-10..R-13, R-15 decided, retention 7 d raw / clips for the term. **Built + verified
live:** `events` table + `/api/events` (+summary, signed clip URL on a derived key, Range), synthetic
fixture clips (no people), `ReplayPlayer` canvas overlay, Replays PASS in both apps (screens 15/15),
live relabel after naming. Security hygiene: `.env.*`, `certs/`, `*.pem` now gitignored. Scripts
promoted to `tests/e2e/`. **Not run:** any Aiven/Supabase/Pi write, any push, the offline worker.
Flag: `memory.md` (CLAUDE.md reading list item 4) does not exist at the repo root.

### 2026-11-09 — S6 session 3: R-25, Unknown clips, S-5, Request access, Student profile, S1.0
User answers: **R-25: there is no Aiven**, "everything is hosted in the server pc with the database"
(CLAUDE.md, hook and memory updated); stop stale session processes (yes, twice); repo stays public, no push.
**Built + verified live (screenshots read, DB checked):** S6.3b Unknown/Database sheets play the walk-by
clip with deep links both ways; D-27 (Unknown PPE hidden) fixed; **S-5 fixed** (failed-login throttle,
seen failing first); Request access (public Teacher Portal page → admin approves in Alerts → account from
the requester's own password; no enumeration, honeypot, 5/h per IP); Student profile page (both apps);
S1.0 `tests/e2e/run-all.mjs` (7 suites, reseed per suite). New migration `s64_access_requests` (dev only).
**Not run:** any server-PC MySQL / Supabase / Pi write, any push, the offline worker, Analytics/Camera health.
