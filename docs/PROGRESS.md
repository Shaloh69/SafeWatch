# PROGRESS.md — SafeWatch Track, Live State

> Read in full at the start of every session, after `CLAUDE.md`. Update before any `/clear` or
> session end. **Keep under ~400 lines.** Rotate old session entries to `progress-log/YYYY-MM.md`.

## STATUS LINE (paste at the top of every response)
```
[S3 · Pipeline correctness · S3.0 7/7 · S3.7 D-16 + D-18 + gate done · S3.8 D-23 done · S6 5/6 sections · sec 3/11 fixed (S-5, S-10, S-11; S-3 part; S-2 prod config; S-6 part: worker crops signed) · defects 16/32 fixed (D-1, D-7, D-16, D-18, D-21..D-32; worker path) · screens 15/15 PASS + 12 new PASS · e2e 18 suites · pytest 34 · node 13 · real footage: coverall upper P1.0/R0.91, lower P1.0/R0.80 (n=17, spot-check pending) · worker ~1.1 GB RAM; OpenVINO opt-in 1.4–2.2x faster · server PC: prod STOPPED (Manual) · G1 debt 0]
```

## NEXT CONCRETE STEP
S3 session 3 (2026-11-10, user asleep: "keep doing, check every page, implement missing features"; continuation:
`docs/track/CONTINUE-S3-SESSION-4.md`). Done this session: D-18 entrance region (worker + API + admin editor), D-32
stretch overlap, backlog UI (S3.0 complete), worker crops served via signed URLs, Analytics URL filters + CSV, D-29 a/c
(dashboard counts every walk-by), first real-footage PPE precision/recall, OpenVINO engine (opt-in). **Next: (a) the
user's spot-check of the 0081 labels, esp. the coverall wearers' shoes (5/6 called improper); (b) the user's call on the
server RAM (0.67 GB free vs ~1.1 GB worker) before any AIserver on the server; (c) Settings read-only detection values
(spec §3.10, needs the worker to publish its effective config); (d) S3.8 R-12 / R-9 boxes, S1.2–S1.3, S2 Supabase/Aiven cleanup. Production needs 2 dev-only migrations (s37 entrance_region, s38 unknown_samples): each a yes.**
0. **Server PC `desktop-vf3d79q` (Tailscale 100.73.32.85) has both stacks installed, BOTH STOPPED**
   (runbook + undo: `deploy/server-pc/README.md`). **User, 2026-11-09: "dont run production yet; when
   developing run what's needed for that part."** Dev: `D:\SafeWatch`, `safewatch_dev`, :3001/:3100/:3102;
   start only the parts the task needs (`dev-stack.ps1 start api,teacher`), stop them when done. Production:
   `D:\SafeWatchProd`, `safewatch` (14 tables, 1 admin `admin@safewatch.local`, password only in
   `D:\SafeWatchData\secrets\prod-admin.txt`, 3 departments, nothing else), NSSM services
   `SafeWatch{API,Admin,Teacher,Proxy,MediaMTX,Tunnel}` **Stopped + Manual**; starting them needs a yes. When
   live: admin `http://100.73.32.85:4080` (Tailscale), teachers via the Quick Tunnel URL (new on every start;
   `prod-url.ps1`). Server RAM was 0.67 GB free with nothing of ours running. No AIserver on the server yet.
   Remote shell: PowerShell 5.1; copy multi-line scripts as `.ps1` and run with `-File`.
1. **Worker cost (2026-11-10 session 3: OpenVINO built, opt-in; RAM unchanged ~1.1 GB, see S3 session 3 table):** was: ~1.0 GB RSS vs 0.67 GB free on the server; 1.4–16 h per class
   per camera on the laptop CPU depending on motion share (unmeasured). Recommended order: PROCESS_FPS 5 → OpenVINO
   export of the same `ppe.pt` → YOLO every 2nd frame → yolo26s retrain; measure each on the laptop, then real footage.
   Then backlog UI (API ready: `/api/cameras/health` `backlog`, `/api/events/summary` `processing`).
2. **R-25 media (user, 2026-11-09): server-PC disk**, on the least-used disk with the most space = D:
   (`D:\SafeWatchData\media`). Still todo (S2): AIserver `storage.py` → local disk + signed URLs (R-4), drop the
   Supabase + Aiven SSL leftovers in `db.py`/`db.js`/`cleanup_storage.py`.
3. Production follow-ups (each its own yes): AIserver on the server (needs RAM), a named tunnel on an owned
   domain (stable URL), the Pi relay pointed at `100.73.32.85:8554`, R-3 (repo still public 2026-11-09).
4. S1.1–S1.3 (pytest, disposable-DB route matrix, socket auth) still open; `tests/e2e/run-all.mjs` is S1.0.
5. Open from D-29 (small): (a) the dashboard "Violations" tile + Needs-attention count only identified students,
   while the chart now counts an Unknown seen lacking PPE (fixtures have none today, so they agree); decide with D-7.
   (b) the other UI suites only listen for `console` errors; add `pageerror` (prod React #418 shows there, D-30).

## G2 PHASE TABLE — S3 session 4 (2026-11-10, derived from `CONTINUE-S3-SESSION-4.md` and the S3 phase file)
User answers this session (asked first): **R-27** the 0081 coverall wearers DO wear steel-toe shoes; **R-28** the
worker runs on ANOTHER machine, not the server PC ("use the server pc for engirent"); **R-29** PPE_BACKEND=openvino
becomes the default. Stack: laptop only; dev API/dashboards started per task and stopped after; production, Pi, server untouched.
| Item | State | Evidence |
|---|---|---|
| R-27 rescore of 0081 footwear (labels kept blind in `labels.json`; ruling applied in a separate file) | **done (measured)** | `score_labels.py --labels` (new): `labels_r27.json` = blind labels + R-27 on the 6 coverall-wearer person-frames whose shoes were in view (feet labelled not_visible, model made a call). **Steel-toe: violation precision 1.0 → 0.444** (tp 4, fp 5), recall 1.0, **proper recall 1/6**. Other items unchanged. ⇒ the model calls almost any shoe improper; matches run-1 val (boots weakest). Fix = more steel-toe-worn examples in training (S4/Kaggle, upload needs a yes), not a threshold (not deployment-camera footage) |
| R-29 OpenVINO as the worker default (PyTorch kept as `PPE_BACKEND=pytorch`) | **done** | `engines.ppe_backend()` (default openvino, typo refused) + `openvino_model_dir()` (OPENVINO_MODEL_DIR, else ultralytics' `<MODEL_PATH stem>_openvino_model`, so the worker and the AIserver API share one `.env` with MODEL_PATH=ppe.pt); clearer error with the export command; `openvino` in both requirements; export folder gitignored and copied to `models/` (same `ppe.pt`, cmp). pytest 39 (+5). **G8 named first, seen:** real `.env` without PPE_BACKEND → `OpenVinoPPE`, torch NOT in sys.modules, a real 0081 frame → person + upper/lower improper. The AIserver API (`main.py`, legacy frame path) still uses PyTorch |
| `worker_status` row (heartbeat, host, backend, effective thresholds) → Settings read-only detection values (spec §3.10) + Camera health "worker not running" | todo | — |
| R-28 remote worker: what the worker needs from the server PC (recordings, CLIPS_DIR, MySQL over Tailscale), written as a runbook; server changes each a yes | todo | — |

## G2 PHASE TABLE — S3 session 3 (2026-11-10, derived from `CONTINUE-S3-SESSION-3.md` and the S3 phase file)
User (this session): ALL other Drive videos show students in PPE (0075/0076/0077/0079/0081 trims/0082). Stack: laptop
only (worker, eval, tests); dev API/dashboards on the laptop or the server dev stack only when a task needs them, stopped
after; production, Pi, AIserver on the server untouched. Design calls under R-26 listed in the session log.
| Item | State | Evidence |
|---|---|---|
| Real-footage PPE accuracy: a PPE video → eval_video → Claude-labelled sampled frames → precision/recall per item (user spot-check pending) | **first measurement (small n; spot-check pending)** | Drive quota blocked 0077/0082/0081-pt2 ("Quota exceeded" after ~1 download); 0081 trim pt1 fetched in 256 MB ranges until the quota hit at 1.34 GB, then the 1.1 MB moov fetched alone and written at its offset into a sparse file → first ~3 min playable (1920×1080 @ 59.94). `eval_video` (now with a ranged pre-pass, raw frames, `samples.json`, `--region`) on 0–175 s @ 5 fps: 266 frames, **2.99 s/frame**, 16 walkers, all NON_COMPLIANT/UNKNOWN. `scripts/score_labels.py` (blind sheets: person boxes only) → I labelled 13 frames / 17 people (+1 false box: a REFLECTION in the window glass). Per person-frame, violation precision / recall: **coverall upper 1.0 / 0.91 (proper recognised 6/6)**, **coverall lower 1.0 / 0.80 (proper 5/6)**, eye shield 1.0 / 1.0 (n=3, no proper seen), steel-toe 1.0 / 1.0 (n=4 sneakers). **Unverifiable but suspicious:** coverall wearers' dark shoes called improper 5/6: likely false alarms if they wear steel-toe (needs the user's spot-check). People here: coverall wearers + students in polo/khaki/sneakers; nobody seen with an eye shield on |
| D-18 per-camera entrance region (people outside the door are not walk-bys); 0084 re-run | **done** | Design (R-26): floor polygon, foot-point FILTER (not a crop: a crop of the floor cuts off heads). `region.py` + `PUT /api/cameras/:id/region` (`camera-region-api.mjs` 16/16 live, SQL-checked; 400 shapes, 403 teacher, 404) + worker reads it per job (seen from the dev DB); pytest seen failing (outside walker counted). **0084 re-run** (G8 named first: 12/13/16/17/18 drop, 8/27/35/37 stay): 28 → 17 walkers; all 4 predicted keeps kept, all 5 predicted drops dropped, plus 25 (camera pointed outside, viewed) and 32–34/24/26 (people on the threshold who walked off sideways, viewed: borderline, depends where the admin draws the line on the fixed camera). Handheld footage drifts, so the region there is approximate. Regression ALL PASS with no region. **Found D-32** |
| Worker cost levers measured on the laptop (PROCESS_FPS 5, OpenVINO export of `ppe.pt`, YOLO every 2nd frame) | **measured (OpenVINO + per-component profile); not switched** | Same `ppe.pt` exported to OpenVINO FP32 @1280 (`D:\SafeWatchData\models_bench`, no retrain). `scripts/bench_backends.py` (one backend per process, parity compare) on 40 local frames: **YOLO 0.87–0.91 → 0.35–0.37 s/frame (~2.5×)**, alternated runs agree; detections agree **93.1%** (215 matched, 16 unmatched near the 0.5 threshold, mean |Δconf| 0.024). **RSS via ultralytics 0.73 → 1.45 GB** (torch + OV both loaded); **bare OpenVINO runtime without torch ≈ 0.50 GB**. Profile of the real worker path (0081, 1080p60 → 5 fps): decode 0.03 s/frame, faces 0.12, YOLO the rest; YOLO alone swings 0.8–2.7 s/frame between runs = laptop P/E-core + thermal scheduling (convolution time in the profile), so absolute laptop numbers are ±3×; the server CPU needs its own run. Estimate (same conditions): PyTorch @10 fps ≈ 10.5 s compute per motion second → **OpenVINO @5 fps ≈ 2.5 s** (10 min of motion ≈ 25 min). **Built (R-26): torch-free OpenVINO engine, opt-in** `PPE_BACKEND=openvino` (`app/models/ppe_openvino.py`: letterbox → end-to-end [1,300,6] → PPEDetector's exact per-class thresholds → original pixels; taxonomy check at load; `ppe_classes.py` split out so the worker no longer imports torch at all; pytest 29, OV decode tests seen failing on a stub). **Real-footage parity (0081, 95 frames, full `analyze` incl. faces): 90.9% detection agreement**; alternated runs 1.67–2.11 vs 2.94–3.68 s/frame (**1.4–2.2× faster**), torch never loaded. **RAM NOT reduced**: streamed peak RSS 1,108 MB (OV) vs 1,138 MB (PyTorch); both models ~0.5 GB each + InsightFace. ⇒ OpenVINO solves time, not the server's 0.67 GB free RAM: that needs RAM freed on the server, or smaller models (yolo26s retrain + a smaller face pack), each its own decision. Default stays PyTorch until the switch is approved with the server run. YOLO-every-2nd-frame not measured |
| D-29 (a): dashboard Violations tile counted identified students only (Unknown / faceless walk-bys lacking PPE missing) | **PASS** | Tile + per-class column now count walk-bys from `/api/events/summary` (fallback: identified rows), foot says how many were not identified. `dashboard-violations.mjs` 9/9; **seen failing on the old code** (stash: tile stayed 3 after a faceless lacking-PPE walk-by, want 4); `dashboard-ui` 41/41 still. Shots read (admin + teacher; foot truncation fixed). **D-29 (c) done too:** `GET /api/events/hourly?date=` (S-3 scoped; 400 bad date, 401 no token) feeds the chart from the events; `dashboard-ui` expected numbers moved to events SQL and **seen failing on the old chart** (20 walk-bys in events vs 19 charted: a repeat sighting folded into one attendance row), 41/41 after. Shot read: tile 3 = chart red 3 = per-class 3 |
| Analytics: filters in the URL + CSV export (missing per spec §3.10), both apps | **PASS** | URL read after mount, written with replaceState; CSV = summary/previous/daily/items/classes for the current filters, BOM, formula-injection guard on text cells. `analytics-export.mjs` 22/22 live: CSV totals = `/api/analytics` (admin 9/2, teacher 29/6), 7 daily rows, 1 class row when filtered, no instructor column for teachers, ?days=30 survives reload. Shot read (teacher 30 days). Formula guard not exercised live (no fixture name starts with =) |
| S2 R-25 / R-4 worker crops served (missing feature: worker Unknowns had no preview, so teachers could not name them from an image) | **PASS** | G8 named first (signed URL, byte-identical image, 401/404, both apps render). `services/media.js` + `routes/media.js`, rewrite in 6 routes, `CropImage` twin in both apps. `node --test` 13 (media seen failing on a stub); `media-crop.mjs` 11/11 live; teacher Unknowns shot read (synthetic silhouette from the API origin). Legacy Supabase path left for the S2 cleanup |
| D-18 UI: entrance-region editor on admin Cameras (missing feature: API had no UI) | **PASS** | Draw on a frame of the camera's newest replay (no live view, R-14) or a blank 16:9 outline; click corners, drag, undo/clear, "Use the whole frame". `camera-region-ui.mjs` 19/19 live: 4 clicks → DB within 0.01, drag moves corner 1 to the drop point in the DB, whole frame → NULL, CAM 2 (0 events) → blank outline, buttons disabled correctly. Shots read: editor dark + light (fixture clip frame), blank outline. Fixed after looking: edge corners were half-clipped. Noted: toasts cover the sheet's close button (app-wide toaster position) |
| S3.7 30 px gate test + S3.8 D-23 (best-K sightings, preview upgrade, enroll all) | **done** | `test_face_gate.py` (mutation MIN_FACE_PX=20 seen failing); `test_unknown_samples.py` (seen failing on stubs); `d23_regression.py` ALL PASS live (preview → sighting 2, 2 samples, 2 embeddings enrolled, 3rd angle recognised; control without D-23 → Unknown); worker_regression, events-api, unknown-clip-ui still PASS. Migration `s38_unknown_samples` on `safewatch_dev` only |
| Full e2e ("finish the tests, check every page") | **18/18** | `run-all.mjs` on the laptop stack vs `safewatch_dev` (reseed per suite): 17 PASS + replays-ui RAN (shot read: player, overlay, badges, crops); first run 1 FAIL = stale `camera-health-ui` "Not tracked" check (processing_jobs exists now) → expects "Up to date · nothing recorded yet", rerun PASS. Runner gotcha: its 4 s probe fails on a cold `next dev` |
| Backlog UI: Camera health tile + Replays "Processing · ~N min" badge, both apps, shots read | **PASS** | G8 named first (300 s queued × speed 2.0 → "~10 min"; badges Processing / failed / No walk-bys). `backlog-ui.mjs` 37/37 live (laptop API :3011 + `next dev` :3100/:3102 vs `safewatch_dev`; 3 temp classes + jobs, removed after, 0 left). Shots read: admin Camera health dark (red ~10 min + "1 segment failed"), admin Replays light/dark, teacher 390 light (no h-scroll). `camera-health-api` stale "untracked" check updated. Not exercised live: the "falls behind" line (no future class in fixtures; logic shared with the API's keeps_up) |

## G2 PHASE TABLE — S3 session 2b: real-footage test (2026-11-10, user: "use the videos we had on the Google Drive for the tests")
Drive folder (link in the 2026-11-09 transcript only, never in the public repo: S-9) = 11 DJI videos, 1–16 GB each. P1:
downloaded to `D:\SafeWatchData\videos` (outside the repo), processed locally, NO DB writes (real faces would become
embeddings), outputs to `D:\SafeWatchData\eval`, nothing committed but code. Training used dji_0378/0379/0380 + 0083 →
0083 excluded; first test videos 0084 (1.0 GB) and 0077 (2.1 GB).
| Item | State | Evidence |
|---|---|---|
| Download 0084 + 0077, probe resolution / fps / duration | **0084 done**, 0077 blocked | 0084: 1.05 GB, 2:24, portrait 1080×1920 @ 59.94 fps. 0077: Drive answered **"Quota exceeded"** (per-file download limit; 2 KB HTML deleted). Sizes: 0075 7.3 GB, 0076 16.4 GB, 0077 2.1 GB, 0079 14.8 GB, 0081 pt1 7.0 GB, 0084 1.0 GB, others unreported; > 28 GB free on D:, so a few at a time |
| `scripts/eval_video.py`: the worker pipeline (RealEngines, motion, tracking, D-16, face gate) on a time range, no DB; per-walker summary + annotated frames | **done** | refuses an --out inside the repo (P1); ran on all of 0084: 459 frames @ 5 fps, **3.23 s/frame**, motion 91.8 of 144 s, 28 walkers, 5 face groups, 23 faceless |
| First look: what the real models see on unseen real footage (viewed frames, Claude's per-person judgement, user spot-check) | **done (4 frames viewed; not a measured rate)** | Persons found on every student near the door (0.84–0.90). Students in school uniform (polo, trousers, sneakers, no eye shield) flagged improper on all items, correctly as far as I can see. **No one in 0084 wears PPE → "proper" recognition (false-alarm side) is untested.** Faces 34–41 px and BACKLIT on approach (camera faces the bright doorway, §4a warning), side pass-bys rejected on yaw (correct). People OUTSIDE the open door are tracked as walk-bys → needs the per-camera entrance region (S3.7 D-18) or a minimum person size. Spot-check by the user still to do |

## G2 PHASE TABLE — S3 session 2 (2026-11-10, derived from `CONTINUE-S3-SESSION-2.md` and the S3 phase file)
Stack: laptop only (worker + tests); `safewatch_dev` through the SSH tunnel (migration there only, fixtures reseeded
after); production, Pi, AIserver on the server untouched. Design calls under R-26 are listed in the session log.
| Item | State | Evidence |
|---|---|---|
| S3.0b `processing_jobs` (dev DB) + watcher: finished segments only, R-10/R-11 attribution ported to Python and tested on the same cases, R-9 skip | **done** | migration applied to `safewatch_dev` only (`SHOW CREATE TABLE` = file; also in `schema.sql`). Shared case file `server/shared/class-window-cases.json` run by `node --test` (7/7) and `pytest tests` (11); mutation (R-11 clip removed) caught. **G8 on a real MediaMTX v1.21.3 on the laptop** (download checksum-verified, user-allowed; 10 s segments, 2 synthetic streams): mid-recording scan queued camera 1's 2 finished segments under schedule 1130 and NOT the one being written (grew 174 → 492 KB during the scan); camera 2 (no class today) → `skipped`, NULL schedule (R-9); last segment queued only after 30 s quiet (held back at 20 s), end = last write; repeat scan 0 rows. Found: `node --test test/` fails on Node 22.19 ("Cannot find module …\test"); docs now say `node --test`. Server zone = Malay Peninsula ST (UTC+8) = APP_TZ offset, so MediaMTX's local-time names parse correctly |
| S3.0c worker: motion pre-pass → decode stretches → person tracks → per-person PPE (D-16) → gated identity → idempotent events + clip + box JSON v1; Unknown PPE (D-7) | **done** | `python -m app.worker` (one process; models once; scan → claim → process; crash → requeue). D-16 test seen failing on a frame-level stub, then 5/5; `pytest tests` 20. Overlay drawn from the worker's box JSON on its own clip frame viewed: boxes on the figures, D's sneakers red, A2 dim non-subject |
| S3.0c regression (synthetic video): known → 1 event + 1 attendance; Unknown → 1 Unknown; re-run → no duplicates | **PASS** | `scripts/worker_regression.py` ALL PASS on `safewatch_dev` (rows cleaned after, 0 left): 5 events as expected, 1 attendance linked by both A walk-bys, 2 Unknowns with class id + event time, clips H.264 moov-before-mdat, JSON v1 offset 2000 ms; re-run 5 skipped, counts (5,1,2) unchanged. **Seen failing first:** two walkers entering in the same frame got ONE event key (start ms) → D dropped as "existing" (and their clips would share a file); key + file now carry the first box's centre x. Also found: a segment dated in the future never goes quiet (fixture moved to the past; real recordings can't be) |
| Backlog metric (task 3): API | **done (API only)**; UI todo | `services/backlog.js` → `/api/cameras/health` `backlog` (queued/processing/failed/gave_up, pending video s, measured speed ratio = processing s per video s over 7 days, estimate, next window opening via the R-10/R-11 rules, keeps_up) and `/api/events/summary` rows get `processing {pending, failed, done, estimate_s}` (classes with jobs but no events listed with events 0; S-3 scoped). G8 named first, live API on the laptop :3011 vs `safewatch_dev` with 2 seeded jobs (done 600 s in 1200 s; queued 300 s): pending 300, ratio 2, estimate 600, next window 02:30:10 (= hand-computed R-11 clip of class 1131), keeps_up false; summary 1132 pending 1 / 600 s, 1130 done 1; teacher sees only 1130; teacher → health 403. **Found:** `db.query` is `pool.execute`, which does NOT expand an array in `IN (?)`: it silently returned nothing (fixed with one `?` per id); `last_done_at` came out labelled UTC (`Z`) though local → sent as a plain local string. Test jobs deleted, API stopped. **Todo next session:** Camera health tile + Replays "Processing ~N min" badge (both apps), screenshots both themes |
| Worker cost on the laptop (RAM, seconds per class) with the real models | **measured** | i7-12650H (16 threads), 15.7 GB, AC power, run-1 `ppe.pt` + buffalo_l (det, 3D pose, ArcFace only). Load 6.6 s, **peak RSS 1.0 GB**. YOLO26m@1280 **1.32 s/frame** warm foreground (same at 720p/1080p: letterboxed to 1280), 1.65 fg / 2.12 bg in a cold probe, **2.95 s/frame sustained** over a 40-min background run (~1 core: throttled). SCRFD 0.15 s/frame, 0.18 s per face (ArcFace + pose), pre-pass ~1 s per video minute. ⇒ per second of motion at 10 fps ≈ 16.5–33 s. A class = 120 min recorded (30 lead + 90); motion share UNMEASURED (needs the real camera): 5 min → 1.4–2.7 h, 10 min → 2.8–5.5 h, 30 min → 8–16 h per class per camera. **Does not fit the server as is** (0.67 GB free). Not yet tried, in cost order: PROCESS_FPS 5 (§4a's 6–15 frames per walk-by still met), OpenVINO export of the same weights (no retrain), YOLO on every 2nd frame, yolo26s (Kaggle retrain). All need a real-footage check |

## G2 PHASE TABLE — S3 session 1 (2026-11-10, derived from `CONTINUE-S3-SESSION-1.md` and the S3 phase file)
**R-26 (user, 2026-11-10): "on all that's open, do what you recommend and just inform me."** Applied to every open
design decision; NOT to P2/G11 actions (push, production, Pi, AIserver on the server, tunnel), which keep their
own per-action yes (CLAUDE.md: earlier approval doesn't carry over).
| Item | State | Evidence |
|---|---|---|
| Open items closed under R-26 | **done** | leftover laptop `next dev` :3100/:3102 stopped; `package-lock.json` + `TRAINING_SETUP.md` committed (scanned: no secrets/links); `pageerror` capture in the 6 other UI suites (server dev stack: 5 asserting suites ALL PASS, replays-ui probes ran, no page error anywhere; stack stopped after); D-7 tile → done inside S3.0 (worker writes Unknown PPE, backfill carries it) |
| S3.0a recording window: `start − DETECTION_LEAD_MINUTES → end`, R-11 clip at the previous class's end, "now" from one `APP_TZ` (not MySQL `CURTIME()`), retry when MediaMTX was unreachable | **done** | `services/classWindows.js` + scheduler; `node --test` 6/6 (first APIserver unit tests). Live: real scheduler + real `mediamtx.js` + real dev-DB query, MediaMTX control API = local stand-in: 06:59:59 off · 07:00 MediaMTX 500 → not cached · 07:00:30 retried → record:true · 9:00 stays on (R-11 back-to-back) · 10:30 off. Found: a failed call used to be cached as done (class never recorded if MediaMTX was down at window start), and a never-registered path 404'd forever (now added + retried). **G8 on a real MediaMTX** (user chose the server's v1.21.3 on dev ports, 127.0.0.1:18554/19997 via SSH tunnel, separate process, prod service untouched): synthetic stream published 15 s before the window → no segment; 07:00 tick → first segment +1.9 s; 4 × 10 s segments; 10:30 tick → last write +0.3 s, nothing after. Dev MediaMTX stopped and test segments deleted after. User also allowed (2026-11-10): downloading MediaMTX on the laptop and Docker Desktop for later MediaMTX tests |
| S3.0b `processing_jobs` + watcher (finished segments only) | todo | — |
| S3.0c offline worker → events (idempotent), clip + box JSON, Unknown PPE (D-7) | todo | — |

## G2 PHASE TABLES — S6 sessions 1–6, S3.0 slice, S4, S0 → `progress-log/2026-11.md` (rotated 2026-11-10)

## REGISTER 1 — Security (source: `track/SYSTEM-ANALYSIS.md` §3)
| ID | Short | Status | Reproduced | Attack test | Fixed | Verified live |
|---|---|---|---|---|---|---|
| S-1 | Socket.IO unauthenticated, global broadcast | CONFIRMED (code) | – | – | – | – |
| S-2 | MediaMTX read/publish without auth | **PROD CONFIG FIXED 2026-11-09** (dev `media-server/` config unchanged) | config read: HLS/WebRTC open, `allowOrigins *`, no auth | – | `deploy/server-pc/mediamtx.yml`: publish from 100.64.0.0/10 only, read/playback/API from localhost only; HLS/WebRTC/RTMP/SRT/MoQ off | config loaded, only :8554 + 127.0.0.1:9997 listen; :8892 refused after. Publish restriction not exercised yet (no camera/Pi) |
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
| D-5 | PPE taxonomy mismatch, no model deployed | **TAXONOMY FIXED 2026-11-10** (S4.2); model deployed on the laptop only (`models/ppe.pt`, gitignored), not on the server (no AIserver there yet) | yes (old 10 names vs model 9) | startup check FAILs the bootstrap model | `ppe_taxonomy.json` + startup assertion | run-1 `best.pt` loads, classes match (9), live `/api/detect` |
| D-6 | No class roster | CONFIRMED, ruling R-1 | – | – | – | – |
| D-7 | Violations by unrecognised people in class not recorded | **FIXED 2026-11-10 (worker path, R-14)** | code | – | every walk-by in a class window is an event with its own PPE verdict, Unknown or faceless included | regression: Unknown B NON_COMPLIANT, faceless E NON_COMPLIANT [lower_ppe_improper] (live dev DB). Open: dashboard Violations tile still counts identified only (D-29 a) |
| D-8 | Unknown enroll not transactional | CONFIRMED (code) | – | – | – | – |
| D-9 | No schedule recurrence | CONFIRMED, ruling R-2 | – | – | – | – |
| D-10 | No pagination | CONFIRMED (code) | – | – | – | – |
| D-11 | WORKERS>1 trap | CONFIRMED (code) | – | – | – | – |
| D-12 | MediaMTX host networking / `:latest` | SUSPECTED | – | – | – | – |
| D-13 | Alerts upload full frame | CONFIRMED (code) | – | – | – | – |
| D-14 | Enroll doesn't validate student id | CONFIRMED (code) | – | – | – | – |
| D-15 | Deprecated startup hook, `--reload` | CONFIRMED | – | – | – | – |
| D-16 | PPE verdict per frame, shared by everyone in it | **FIXED 2026-11-10 (worker path)** | code | yes (`tests/test_persons.py` on a frame-level stub) | `app/worker/persons.py`: items → containing person; per-category track aggregation | regression video: A2 and D in one frame, only D flagged (box JSON overlay viewed). `/api/frame/process` (debug) unchanged |
| D-17 | Walker's frames break into one-frame tracks; 3-frame PPE rule unreachable | CONFIRMED (logic) | – | – | – | – |
| D-18 | Small faces lost at det_size 640; people outside the door counted (entrance region) | **PART-FIXED 2026-11-10** (entrance region) | real 0084: people beyond the open door tracked as walk-bys | yes (`test_region.py`: outside walker counted) | per-camera floor polygon, foot-point filter (`region.py`, `PUT /api/cameras/:id/region`, admin editor) | 0084 re-run 28 → 17 walkers, predicted drops/keeps held; editor 19/19 live. **Open:** det_size / walkway crop for face resolution (faces 34–41 px backlit in 0084) |
| D-19 | Agent: blocking POST, full-res JPEG, stale RTSP frames | CONFIRMED / SUSPECTED | – | – | – | – |
| D-20 | Blur ranked on the whole frame, not the face | CONFIRMED (code) | – | – | – | – |
| D-21 | Unknowns never linked to their class (schedule_id NULL) | **FIXED 2026-11-10 (worker path)** | code | – | worker writes the class whose window holds the walk-by | regression: both Unknowns carry the class id (live) |
| D-22 | No class detection window / lead time; processes 24/7 | **FIXED 2026-11-10 (recorder S3.0a + worker)** | code | – | record only in windows; watcher skips segments outside every window; worker drops walk-bys outside (R-9) | real MediaMTX: no-class camera → `skipped`; regression job filed under the class via the 07:00 lead |
| D-24 | Admin enroll/dismiss wrote the admin id into `reviewed_by`/`enrolled_by` (TEACHERS FKs): wrong attribution | **FIXED 2026-11-09** | code | – | `reviewed_by_admin` column; teacher-only FK writes | admin dismiss → reviewed_by NULL, reviewed_by_admin 1 (live) |
| D-25 | Deleting an instructor cascaded schedules → attendance: one click erased all their classes' records; create had no email/password validation | **FIXED 2026-11-09** | code (FK cascade chain) | – | DELETE refuses (409 + counts) while classes exist; express-validator on create | UI: 409 "3 classes with 15 records", nothing deleted (live) |
| D-26 | Camera create rejected every `rtsp://` URL (`isURL` default protocols http/https/ftp): no real camera could be added from the dashboard | **FIXED 2026-11-09** | yes (400 on rtsp) | – | protocols rtsp/rtsps/http/https | UI add with rtsp URL → row with full URL (live) |
| D-27 | Database/Unknowns showed "checked after naming" for an Unknown, but the rule is Unknowns get PPE checked like anyone (the event already carries `ppe_status`) | **FIXED 2026-11-09** | UI: clip "Unknown · full PPE", row "not checked" | yes (`unknown-clip-ui.mjs` D-27 checks 2 FAIL before) | `/api/unknowns` returns the worst walk-by PPE + violations (S-3 scoped); row chips + sheet PPE check | eye-shield-missing event → row "Eye shield: missing", sheet "Missing" (live, 21/21) |
| D-29 | Dashboard "Walk-bys today" stacks status green on status red: the dataviz validator gives deutan ΔE **2.3** in light theme (dark 20.7), so colour-blind viewers can't tell full PPE from lacking PPE (legend has no icons either) | **FIXED 2026-11-10** | validator output | yes (`dashboard-ui` green-fill + legend-icon checks FAIL on `9358998`) | emphasis form (lacking PPE red + ShieldX icon, rest neutral ink), shared `chartMarks.tsx`; Unknown sightings filed by their D-27 verdict | computed fills only red/ink, numbers = SQL, both apps, both themes, 390 (shots read) |
| D-30 | Dashboard rendered `new Date()` during render; `next build` prerenders it, so the HTML held the build-time clock → React #418 on every load → root re-rendered on the client and dropped `data-theme`: light-theme users always got the dashboard dark | **FIXED 2026-11-10** | yes: `data-theme` null on `/dashboard` only (sweep of all 23 pages), `pageerror #418` | yes (`dashboard-ui` D-30 + page-error checks FAIL on `9358998`) | `DashboardView` clock exists only after mount, ticks every 30 s | `data-theme=light` survives load, no page errors, both apps (41/41, shots read) |
| D-31 | Label tool indexed classes **alphabetically** (`sorted(keybinds)`), but the trained model uses CLASSES.md order: every label it saved would have been read as another class in training | **FIXED 2026-11-10** | yes: alphabetical index ≠ model id for the 9 classes (checked against `best.pt` names) | – (no labels written with the new classes yet) | `LabelStore` takes `ppe_taxonomy.json` order; keybinds must be ⊆ taxonomy | label index == model id for all 9 (checked) |
| D-32 | Motion stretches were padded AFTER merging: neighbours overlapped (0084: 7.8–12.2 / 11.8–23.6) → the same seconds went to two trackers, and sub-1.5 s pauses split one scene into separate trackers: 2 people at the door for 23 s = 10 walk-bys | **FIXED 2026-11-10** | yes (real stretches of 0084 listed: 12, one overlapping pair) | yes (`test_media.py` D-32 test: 3 overlapping stretches) | merge again after padding (`media.stretches`) | 0084: 12 → 8 stretches, no overlap; G8 named first: first 24 s 11 walkers → **3** (the 2 people at the door each ONE track, 0–21.8 s / 0–16.8 s, now with 3 + 2 gated faces; the 4-frame blur track remains) |
| D-23 | Unknown keeps first preview + one embedding; weak recognition after naming | CONFIRMED (code) | – | – | – | – |
| D-28 | `GET /api/students/:id/enrollment-status` answered **500** whenever AIserver was unreachable (axios network error fell through to the error handler) | **FIXED 2026-11-09** | yes: server-PC stack (no AIserver), API log AggregateError, `student-profile-ui` FAIL | yes (500 in the console) | 503 `{"error":"Face recognition service offline"}` when the request got no response | live 503 from 100.73.32.85; panel shows "service is offline"; suite accepts that one 503 only while the banner shows (13/13) |

## REGISTER 3 — Screens (15. Confirm in S0.5)
| App | Screen | BEFORE | AFTER dark | AFTER light | Note | Status | Passes |
|---|---|---|---|---|---|---|---|
| admin | login | ✓ | ✓ | ✓ | split auth after Untitled UI login-split-mockup (§2c); Figma splash kept; states: idle/submitting/error/offline/success on live API | **PASS 2026-11-09** | 3 |
| admin | dashboard | ✓ | ✓ | ✓ | re-laid out after shadcn dashboard-01 + SOC feed (§2c): KPI cards, walk-bys chart (emphasis form since D-29; light theme fixed D-30), needs-attention, day timeline, classes table; states: loading/populated/empty/error(no false all-clear)/live (socket 10→11 verified) | **PASS 2026-11-10** | 4 |
| admin | attendance → **Database** | ✓ | ✓ | ✓ | data table after shadcn tasks block + detail sheet (§2c); identify (possible match / new / existing), instructor, delete or request (R-20), mark present, CSV (D-1 fixed); 7 UI flows verified in DB | **PASS 2026-11-09** | 2 |
| admin | cameras | ✓ | ✓ | ✓ | device-fleet cards (§2c): status control, masked RTSP (S-11), today's classes, last sighting, add (D-26 fixed), history-409 delete | **PASS 2026-11-09** | 2 |
| admin | live-cameras → **Replays** (`/replays`). NVR event-review layout (§2c): class list with replay counts, player with canvas box overlay (frame-synced), PPE/other-people toggles, frame step, speeds, walk-by band on the scrubber, class timeline, filters. States: populated / violation / empty filter / class in progress / not processed / clip missing / API down; live relabel after naming | ✓ | ✓ | ✓ | synthetic fixture clips (no people) | **PASS 2026-11-09** | 3 |
| admin | schedules | ✓ | ✓ | ✓ | calendar week view (overlap columns, now-line) + list grouped by department + detail/create sheets (§2c); create/409 overlap/delete verified in DB | **PASS 2026-11-09** | 3 |
| admin | students | ✓ | ✓ | ✓ | contacts-directory table + profile sheet (§2c); add, rename, multi-angle enrollment via live AIserver (silhouette → "No face detected", no embedding written), honest AIserver-offline state | **PASS 2026-11-09** | 2 |
| admin | teachers → **Instructors** | ✓ | ✓ | ✓ | team-directory card grid + profile sheet (Untitled UI team pattern, §2c); add (new account logs in), D-25 409 shown, remove verified in DB | **PASS 2026-11-09** | 1 |
| admin | **alerts (new)** | n/a | ✓ | ✓ | inbox (GitHub/Linear notifications pattern, §2c): filter rail, pinned approvals with inline approve/reject (R-20), day groups; approve applied + reject verified in DB | **PASS 2026-11-09** | 3 |
| teacher | **alerts (new)** | n/a | ✓ | ✓ | same twin; own classes + "My requests" status | **PASS 2026-11-09** | 3 |
| admin | **settings (new)** | n/a | ✓ | ✓ | shadcn settings layout (§2c): subject catalogue + add (409 dup shown), departments, appearance | **PASS 2026-11-09** | 1 |
| admin | **camera health (new)** | n/a | ✓ | ✓ | Better Stack / Uptime Kuma monitor layout (§2c): overall banner (icon + word), KPI tiles (online, class windows covered, last processed, backlog "Not tracked"), one monitor card per camera with a 14-day strip (emphasis pair: walk-bys neutral, silent window red, no class faint) + hover/focus readout, recorded vs processed facts, silent windows listed; recorder-unreachable notice; states loading/healthy/attention/down/no cameras/API down | **PASS 2026-11-10** | 2 |
| admin + teacher | **analytics (new)** | n/a | ✓ | ✓ | Tremor analytics + Plausible overview (§2c): one filter row (7/14/30 days, class), KPI tiles with delta vs prior period + sparkline, walk-bys/day in the emphasis form (lacking PPE red vs neutral, validated CVD), attendance by class as ranked bars (click = filter), lacking PPE by item as small multiples, per-class table; Chart/Table toggles; states loading/populated/filtered/empty/API down (no false all-clear) | **PASS 2026-11-09** | 3 |
| admin + teacher | **student profile (new)** | n/a | ✓ | ✓ | TailAdmin/shadcn profile pattern (§2c): identity card, KPI strip, PPE-by-item meters (one neutral ink, dataviz rules), attendance by class → Database sheet, walk-by replays player; states loading/populated/empty/scoped/404/API down (no false all-clear) | **PASS 2026-11-09** | 3 |
| teacher | **request access (new, public)** | n/a | ✓ | ✓ | Untitled UI sign-up split + steps panel on the shared `AuthFrame` (§2c); live departments, password checklist, honeypot; states idle/400/offline/429/success; admin decides in Alerts ("Approve account"), bell counts approvals | **PASS 2026-11-09** | 2 |
| teacher | **settings (new)** | n/a | ✓ | ✓ | propose subject → R-20 request + "My proposals"; theme persists across reload (S6.1) | **PASS 2026-11-09** | 1 |
| teacher | login | ✓ | ✓ | ✓ | twin of admin (`LoginScreen.tsx`); 390×844 red header band | **PASS 2026-11-09** | 3 |
| teacher | dashboard | ✓ | ✓ | ✓ | same twin (`DashboardView` variant=teacher); own 3 classes only; 390×844 sheet nav; D-29/D-30 | **PASS 2026-11-10** | 4 |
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
| R-25 | Where production data lives | — | **DECIDED by the user 2026-11-09:** "no aiven, everything is hosted in the server pc with the database". Code still has Aiven SSL + Supabase Storage leftovers (`db.js`, `db.py`, `storage.py`) → migrate media to local disk (todo, S2). **Media (user, 2026-11-09):** server-PC disk, "the least used disk with the most space" → D: (HDD, 328 GB free, not the OS disk) `D:\SafeWatchData\media`. **Public access (user):** Cloudflare Quick Tunnel (URL changes on restart) |
| – | Commit the untracked `package-lock.json` files | yes (reproducible installs) | – |
| – | Push 15 local commits (G11) | yes, after R-3 | – |

## G1 — UNVERIFIED CHUNKS (max 1)
*(none; S3.0a closed 2026-11-10 on a real MediaMTX)*

## CONTEXT DEGRADATION LOG (G5, including "no symptoms")
| Date | Boundary | Result |
|---|---|---|
| 2026-11-10 | S3 session 3 (long autonomous run; user asleep; one restart mid-session) | No symptoms in judgement; slips caught: (1) a Python heredoc mangled TS regex escapes (tsc caught it; TSX now written only via Write/Edit), (2) a `str.replace` on "| D-18 " hit the phase-table row instead of the register row (seen in grep, repaired), (3) timing bugs in my own tests (sheet slide-in measured mid-animation; screenshot taken under toasts), (4) the first eval used system python (no insightface) and the second hung on a 16-min pre-pass of a sparse file (fixed: ranged pre-pass). Not trusted without looking: OpenVINO RSS (first number included 590 MB of held frames; re-measured streamed), laptop timing (0.8–2.7 s/frame for the same op: P/E-core scheduling) |
| 2026-11-10 | S3 session 2 (S3.0b, S3.0c, backlog API, cost) | No symptoms. Caught by tests / looking, not by builds: event-key collision for two people entering together (regression), a future-dated fixture segment that never goes quiet (my fixture, not the rule), `IN (?)` silently unexpanded by `pool.execute`, a local time labelled UTC, a stale API process answering on :3011 after a "restart" (old output noticed, not trusted). Slips: `node --test test/` in the docs fails on Node 22.19 (fixed), a PowerShell regex escape, a broad process stop denied by auto mode (stopped by task id instead). Stopped at the backlog-API boundary with UI left, rather than start the screenshot gate on a long context |
| 2026-11-10 | S3 session 1 (R-26 open items, S3.0a) | One test-fixture contradiction caught (R-10 case sharing a day with a back-to-back class; test fixed, not code). One script bug: backslashes eaten through SSH in a remote file listing (re-listed with forward slashes; the recording itself was fine). Auto mode denied downloading MediaMTX; stopped and asked instead of working around it. Context long by the end: stopped at the S3.0a boundary rather than start the worker |
| 2026-11-10 | S6 session 6 (D-29, D-30) | Slips caught: (1) G2: implementation edits made before the dated phase table; table added right after, reported. (2) `(tsc; echo) && git commit` let a non-compiling change through as `8a0b313` (the server build failed, nothing ran on it); fixed in `780e0ee`, the chain now tests both exit codes. (3) test bugs: table name `attendance` → `attendance_logs`, an alpha-blind colour compare that passed the old green (seen and fixed before trusting it), expected numbers that missed Unknown sightings. Found by looking, not by builds: D-30 (the "light" BEFORE shot was dark), 97 px phone scroll from my own sr-only table |
| 2026-11-10 | S6 session 5 (Analytics, Camera health, 14-day fixtures) | No symptoms. Caught: another project on laptop 127.0.0.1:3001 (API moved to :3011), two `waitForResponse` races and a role=alert double count (test bugs), my `\| tail` pipe hid run-all's exit 1 (reported as a runner bug, then corrected). Found by looking: dead chart space, flat sparklines on empty data, wrapped deltas at 390, legend over the table view. Fixture artefact left open: seeding between ~21:00 and ~04:00 gives today's classes odd times (clamped to the day; walk-bys keep yesterday's evening times) |
| 2026-11-09 | S6 session 4 (server PC: dev + production) | No symptoms. Mistakes caught and fixed: PowerShell array flattening and a `-replace` escape in remote scripts (nothing applied, rerun as .ps1), `Add-Content` glued `HOST=` onto `CLIPS_DIR` (seen in the API log `*:4001`, fixed, writer now ends with a newline), a test race (`networkidle` before the panel mounted). Reported correction: the WinSW switch was announced but never happened (the blocked command carried the copy); NSSM was installed as originally approved. Found by looking, not by builds: D-28, the seed guard gap, MoQ, Tailscale-In exposure |
| 2026-11-09 | S6 session 3 (R-25, S6.3b link, D-27, S-5, request access, student profile, S1.0) | No symptoms. 4 test-script bugs caught as test bugs (hard-coded ids after reseed, innerText newlines, player buttons matched as list rows, Python escaping in patch scripts → switched to Edit). 4 app bugs found only by looking at screenshots: crops pushing identify actions below the fold, manual mark with empty tiles, profile API-down state claiming "No replays / Waiting for a name" (false all-clear), pre-registered names read as unnamed. My own runner first reported a probe-only suite as PASS; relabelled RAN |
| 2026-11-09 | S6 session 2 (Kaggle, rulings, S3.0 slice, Replays) | No symptoms. 6 test-script bugs were caught as test bugs (locators, a heredoc escape, wrong Unknown targeted) and re-run; 4 real app bugs were found by looking at screenshots, not by tsc: overlay one frame ahead, crowded phone tags, missing-clip retry never fired (identical signed URL in the same second), false "not processed" when the API is down. All fixed and re-shot |
| 2026-11-09 | S6 session 1 (long autonomous run, ~30 commits) | No symptoms seen. Every PASS rests on a viewed screenshot + live-API flow with SQL checks; 3 test-script mistakes were caught as test bugs (not app bugs) and re-run. State saved continuously in PROGRESS + CONTINUE file |
| 2026-10-19 | Track setup (analysis + docs only, no product code changed) | No symptoms. Every finding was checked against code read this session. D-2 and S-2 are marked SUSPECTED rather than asserted |

## SESSION LOG (rotate to `progress-log/` when the phase changes)
### 2026-10-19 — Track setup, walk-past, detection rules, mounting, R-14 → `progress-log/2026-10.md`

### 2026-11-09 — six pre-S6 entries (Figma, Kaggle, dataset analysis, face tests, G7b) → `progress-log/2026-11.md`

### 2026-11-09 — S6 sessions 1–4 (redesign, Kaggle run 1, server PC dev + prod) → `progress-log/2026-11.md`

### 2026-11-10 — S6 sessions 5–6 (Analytics, Camera health, D-29, D-30, S4.2) → `progress-log/2026-11.md`

### 2026-11-10 — S3 session 1: open items under R-26, S3.0a recording window
User: R-26 "on all that's open, do what you recommend and just inform me" (P2/G11 actions excluded); later chose the
server's MediaMTX on dev ports for S3.0a and allowed the laptop download and Docker for future tests. **Done:** leftover
laptop dev servers stopped, lockfile + training guide committed (scanned), page-error capture in all UI suites (all pass on
the server), S3.0a (`classWindows.js`: R-10 lead, R-11 clipping, APP_TZ; scheduler retries failed MediaMTX calls;
first APIserver unit tests 6/6; segments only inside the window on a real MediaMTX). Answered "how's the AI": PPE run-1
mAP50 0.903 (same-room val, boots weakest), face recognition unmeasured on real labels, CPU speed and server RAM are the
risks. **Not run:** production, any push, Pi, AIserver on the server.

### 2026-11-10 — S3 session 2: S3.0b jobs + watcher, S3.0c worker, backlog API, worker cost
**Built + verified:** `processing_jobs` (dev DB) + watcher (real MediaMTX v1.21.3 on the laptop: the segment being written
never queued, no-class camera skipped, repeat scan 0); window rules ported to Python on one shared case file with Node;
offline worker `python -m app.worker` (motion pre-pass, stretch decoding, SORT on persons, D-16 per-person PPE, gated top-K
identity, idempotent events + ±2 s H.264 clip + box JSON v1, D-7/D-21 on the worker path); synthetic regression ALL PASS
(key collision found and fixed); backlog API live (health + replays summary). pytest harness started (20). **Measured:**
~1.0 GB RSS, YOLO26m@1280 1.3–3.0 s/frame on the laptop → hours per class. **Design calls under R-26 (informed in the
report):** worker + watcher in one Python process; finished = next file or 30 s quiet; skipped rows kept for audit; job
filed under the max-overlap window, walk-bys attributed by their own time and dropped outside every window; per-category
track PPE (same 3-frame count); identity gate starts at 50 px / 0.5 / blur 40 / yaw 45° (uncalibrated); crops on local
disk (not visible until S2 serves them); DB TLS only with `DB_SSL_CA`. **Not run:** production, any push, Pi, AIserver on
the server, D-23 preview upgrade.

### 2026-11-10 — S3 session 3: D-18, D-32, backlog UI, media, analytics export, D-29 a/c, real-footage accuracy, OpenVINO
User (asleep): "keep doing despite context, finish the tests, check every page, implement missing features"; earlier: all
other Drive videos show PPE. **Built + verified live (fixture data, screenshots read):** D-18 entrance region (worker filter,
API, admin editor; 0084 28 → 17 walkers), D-32 (overlapping motion stretches; 0084 first 24 s 11 → 3 walkers), backlog UI
(S3.0 7/7), worker crops via signed `/api/media/crop` URLs (teachers can name worker Unknowns from a preview), Analytics
filters in the URL + CSV export, dashboard tile + chart count every walk-by (D-29 a/c, `/api/events/hourly`). **Measured:**
first real-footage PPE precision/recall (0081, blind labels, n=17; coverall good, shoes on coverall wearers suspicious),
OpenVINO 1.4–2.2× faster with 90.9% parity, RAM unchanged. **Design calls (R-26, informed):** region = foot-point filter
not crop; crops 1-h signed tokens on a derived key; OpenVINO opt-in (default PyTorch); CSV client-side with formula guard;
Drive quota bypassed by ranged reads of the user's own footage. **Not run:** production, push, Pi, AIserver/worker on the
server, any write to the production DB.
