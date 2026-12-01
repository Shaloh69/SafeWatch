# Commit id map (2026-12-01)

Before the first push of this work, the 213 unpushed commits were rewritten to remove real people's names and live Quick
Tunnel hostnames from Markdown files (P1: the repo is public). Only those Markdown lines changed; code is identical.
The docs still cite the OLD short ids (e.g. production 'at 6f35890'): look them up here.

| old | new | subject |
|---|---|---|
| 33265d2 | b4a77be | feat: add bootstrap PPE dataset merge + training scripts |
| ecec7c8 | b505186 | feat: add PPE labeling tool (SAFEWATCH_MODEL_TRAINING.md Part B) |
| 4c1f0a9 | 2ea0205 | feat: multi-photo face enrollment with angle tracking + quality checks |
| 97ea175 | 08049d9 | feat: add similarity threshold calibration script + confirm buffalo_l |
| 06fc275 | 7365231 | feat: tracklet-based face recognition (SORT tracker + quality scoring) |
| 4b8f1fe | 83628a9 | feat: add confidence tier (possible match) to unknown-face review |
| bb4206d | 2496e7d | feat: multi-frame confirmation for person-presence and PPE violations (Detection Reliability Fix 1) |
| 9257fd6 | 49509e1 | feat: per-class PPE confidence threshold infrastructure (Detection Reliability Fix 3) |
| f6ca234 | 61d8a51 | feat: explicit false-positive action in the labeling tool (Detection Reliability Fix 4) |
| 0abb9d8 | 40bef3f | feat: adaptive burst sampling for camera agent on motion (Track 2 step 8) |
| 0b2914f | 3be1281 | feat: manual "mark present" path for teachers (Track 2 step 9) |
| b7ce19d | e9bbd3d | feat: face + person crop thumbnails via a shared component (Track 2 step 10, C1b) |
| f341b2a | c401227 | feat: one-command local dev stack (start.bat) + fix train_bootstrap.py resume |
| 580a211 | 7e9e9d1 | fix: hydration mismatch causing the dev-mode "1 Issue" badge (DESIGN.md redo, immediate fix 1) |
| 7c34fa7 | e3d0776 | fix: empty-state message for the New Schedule Cameras field (DESIGN.md redo, immediate fix 2) |
| 4724572 | b9e0b4b | chore: ignore zip archives (Figma exports, datasets) |
| 2e7c089 | 38c6b9d | docs: add the SafeWatch track (CLAUDE.md, docs/track, PROGRESS, gates) |
| 8e5eebb | 1cfbac1 | feat: Kaggle PPE training package (dataset builder + notebook) |
| ee893b9 | 5614b7d | docs: Kaggle CLI runbook + check run 1 at the start of next session |
| 1cc2aed | 9b4826c | chore: always ignore rendered Figma frames (some show real classmates) |
| d5bdc76 | 64b8151 | test(s0.3): BEFORE screenshots on fixture data + fixture seed |
| c0ea144 | 6f53c68 | feat(s6): Figma tokens in both apps + redesigned login (PASS) |
| 2d2e202 | eb79e33 | feat(api): R-22 departments + subjects with EDP codes |
| f0b8dd4 | 3487390 | feat(s6): template shell + live dashboard in both apps (PASS) |
| abffd15 | 6618d9f | feat(api): R-20 admin approvals, instructor outcome; fix S-10, D-24, scope S-3 lists |
| 2833c20 | 7f6f722 | feat(s6): Database + Unknowns pages on the live API (PASS); fix D-1, S-3 export/manual |
| 78ea73d | 1dec35e | feat(s6): Schedules week calendar + department list on the live API (PASS) |
| 4c3ece1 | 2338e56 | feat(s6): Instructors directory + profile sheet (PASS); fix D-25 cascade delete |
| 59fea05 | 9128bda | feat(s6): Alerts inbox with inline R-20 approvals in both apps (PASS) |
| c272ab5 | 290a5a4 | feat(s6): Settings with subject catalogue and teacher proposals (PASS) |
| c314b33 | d04db3e | feat(s6): Students directory + profile with live face enrollment (PASS) |
| 260c66f | 6c4289a | feat(s6): Cameras fleet page (PASS); fix S-11 credential leak and D-26 RTSP rejection |
| b4e0f6c | 120dec4 | feat(s6): Replays page replaces Live Cameras (R-14/R-18); clip player blocked on S3.0 |
| ba7256a | 59c66b6 | chore(s0.1): land the remaining pre-session design WIP |
| 4dfbba4 | 47ac384 | docs: SYSTEM-ANALYSIS edits from the 2026-11-09 analysis sessions (dataset §4d, face test §4e) |
| 92b9ae7 | 80ec2b6 | docs: S6 session 1 wrap-up (PROGRESS, phase boxes, continuation) |
| 85c498c | c00f0ac | chore(security): ignore .env.* variants, certs/ and *.pem/*.key |
| 3af2181 | 494967d | docs(s4): Kaggle run 1 complete (mAP50 0.903); record rulings R-1..R-15 decided |
| 239a42c | bed673b | feat(s3.0): events table + authenticated events/clip API; synthetic fixture clips |
| 2b86918 | d5eb21a | feat(s6.3b): Replays clip player with canvas box overlay (both apps); Replays PASS |
| 2e59cbb | 89f1280 | test(s1): check in the events API matrix and Replays UI scripts (seed of S1) |
| 987100e | be3c016 | docs: S6 session 2 wrap-up (PROGRESS, continuation) |
| e56893d | 469e3ce | docs: record R-25 (no Aiven; production data lives on the server PC); S6 session 3 phase table |
| fec2725 | 9b5f1fd | feat(s6.3b): Unknowns and Database sheets play the walk-by replay clip (both apps) |
| ed3d5a3 | 416e6f8 | fix(d-27): show an Unknown's walk-by PPE result instead of 'checked after naming' |
| 8eed96f | 6f44e20 | fix(s-5): throttle failed logins (429 + Retry-After) and say so on the login page |
| 0269554 | 1b0b90a | feat(s6.4): Request-access API (public, rate-limited) with admin approve/reject |
| 59a8b49 | c118d9b | feat(s6.4): Request-access page (Teacher Portal) and admin approval in Alerts |
| b7254dd | 7b757c1 | feat(s6.4): Student profile page (both apps) with PPE-by-item, class history and replays |
| 8213f25 | 2fcffe9 | test(s1): one-command e2e suite with setup/teardown (tests/e2e/run-all.mjs) |
| be73b4c | 9842d58 | docs: S6 session 3 wrap-up (PROGRESS, continuation, S2.5 S-5 box) |
| af604e4 | 0321a5f | docs: server PC is up; record hosting decisions (dev + prod there, bundle over SSH, admin account) |
| d508380 | 597c3ab | docs: fix a mangled key-file path (control character) in PROGRESS and the continuation |
| 02f0650 | 506ae0d | docs: restore the backslash in the administrators_authorized_keys path |
| d1f5c89 | b27305f | docs: server PC inventory (SSH works); no MySQL/Docker/pm2 there yet, so R-25's production DB doesn't exist |
| 84b0682 | b1cb9ce | docs: server PC MySQL 8.4 set up (empty safewatch + safewatch_dev, 127.0.0.1 only); record state and remote-shell gotchas |
| 25d7ea8 | 7a19ad0 | build(admin): add the optional platform entries missing from package-lock |
| 8046bab | 229c272 | fix(api): enrollment-status answers 503, not 500, when AIserver is unreachable (D-28) |
| ece3ef5 | dd47a8a | test(e2e): run the suite against the server-PC dev stack; record the server setup |
| 3305a2d | 6012d3b | fix(seed): refuse to seed a production DB (P2) |
| cbb9adf | f26648d | feat(deploy): server-PC production scripts (front proxy, NSSM services, MediaMTX, Quick Tunnel) |
| 90725d9 | 79761ea | fix(deploy): prod API on 127.0.0.1 only; MediaMTX MoQ off |
| 8ffc5c2 | 529f17e | docs: server PC dev + production up (R-25); S-2 prod config, D-28; rotate October log |
| d32795c | 5e5fa96 | docs: continuation for S6 session 5 (server PC stacks, e2e against the server, Analytics next) |
| 6272547 | 4f0986c | chore(deploy): production stopped (Manual) during development; dev stack starts only the parts named |
| be2a38b | b0ede7e | test(fixtures): 13 days of synthetic class history; events-api counts from the DB |
| 4955835 | 1831a24 | feat(analytics): S6.4 Analytics page in both apps on GET /api/analytics |
| 9358998 | 7798f04 | feat(cameras): S6.4 Camera health page on GET /api/cameras/health |
| e1590ac | a602ae4 | test(e2e): replays-ui and unknown-clip-ui hold up with 14 days of fixtures |
| 6da5bb0 | 925bf92 | docs: S6 session 5 (S6.4 done, server-PC full e2e run, D-29) and continuation |
| 4d13a30 | de59eaf | fix(dashboard): D-29 emphasis walk-bys chart, D-30 hydration mismatch drops the theme |
| 8a0b313 | 197b952 | fix(dashboard): Unknown walk-bys charted by their PPE verdict; sr-only table no longer widens phones |
| 780e0ee | d7721ce | fix(dashboard): type the PPE bucket helper (8a0b313 did not compile) |
| 8466922 | 05987bd | docs(progress): D-29 and D-30 fixed and PASS (S6 session 6) |
| 8e539c4 | a95d882 | feat(ppe): S4.2 one PPE taxonomy + startup assertion (D-5, D-31) |
| 72ec77d | 2051e3c | docs: S6 session 6 (D-29, D-30, S4.2/D-31) and continuation |
| 31faba3 | f343173 | docs(continue): correct the unpushed-commit count |
| 7a3a58c | 3290335 | chore: commit APIserver package-lock.json and scripts/TRAINING_SETUP.md |
| e9264c3 | 7f83514 | feat(recording): S3.0a class windows with R-10 lead and R-11 clipping; retry failed MediaMTX calls |
| 06b7a2c | 7c55651 | docs(progress): page-error capture run on the server dev stack, all pass |
| 84ffab2 | 5356db1 | docs(s3): S3.0a recording window verified on a real MediaMTX; tick the box |
| 9132e6a | b2cf1d5 | docs: S3 session 1 (R-26 open items, S3.0a) and continuation |
| 4311833 | 03fea67 | feat(worker): S3.0b processing_jobs + watcher that queues finished segments only |
| 0427678 | efe9a13 | feat(worker): S3.0c offline worker -> idempotent walk-by events, per-person PPE (D-16) |
| f74de39 | 8fadf15 | feat(api): S3.0 processing backlog from processing_jobs (health + replays summary) |
| 0c0f542 | 3c6e267 | docs: S3 session 2 (jobs, worker, backlog API, worker cost) and continuation |
| 9b01f05 | 90ed71d | feat(eval): run the worker pipeline on real footage with no DB (P1); first look at Drive video 0084 |
| 9f60d7c | 1c1a20f | docs: continuation carries the real-footage test (Drive videos, 0084 result) |
| 60a89de | 0844c6b | feat(worker,api): D-18 per-camera entrance region filters walk-bys by foot point |
| 2eff7d6 | 444b1a2 | docs(S3.7): D-18 verified on real footage 0084 (28 -> 17 walkers, predicted drops/keeps hold) |
| 6c8b990 | 983bad6 | fix(worker): D-32 merge motion stretches after padding (no double-decoded seconds) |
| 22bc90b | 5ac978e | feat(ui): S3.0 processing backlog on Camera health + Replays badges (both apps) |
| cb848d2 | 6e11f84 | feat(admin): entrance-region editor on Cameras (D-18 UI) |
| 2df6e69 | f44512d | feat(media): serve worker crops through signed URLs (S2 R-25 / R-4) |
| 92e8e00 | 28d14c4 | feat(analytics): filters kept in the URL + CSV export (both apps) |
| 62c290b | f766f75 | fix(dashboard): D-29 a Violations tile counts every walk-by lacking PPE |
| 8466aff | 14c7c23 | fix(dashboard): D-29 c walk-bys chart counts events, not attendance rows |
| 44751c9 | 312b4c0 | feat(eval): real-footage scoring + backend benchmark; ranged motion pre-pass |
| f4177ba | f98b538 | feat(worker): torch-free OpenVINO PPE engine (opt-in, PPE_BACKEND=openvino) |
| d06f23f | b51d33f | docs: S3 session 3 wrap-up (18/18 e2e, PROGRESS rotated, continuation) |
| 93f4f43 | f10f730 | test(worker): S3.7 a 30 px face never identifies or previews |
| fd9a0c0 | 6a104c9 | feat(worker,api): D-23 Unknowns keep their best sightings; naming enrolls all |
| 3f67759 | 5c200b5 | docs: status line + continuation after the gate test and D-23 |
| 4dbc2f2 | 1719d92 | feat(eval): score a user-ruled copy of the blind labels (R-27 footwear) |
| 2cf2004 | 8de6725 | feat(worker): OpenVINO is the default PPE backend (R-29) |
| 82b71bc | 39cd5ea | feat(worker,api): worker_status heartbeat + effective detection values |
| 603265e | 923315d | feat(admin): Settings Detection values + Camera health worker line (spec 3.10) |
| 25ca5c8 | 8b55f4b | docs: R-28 remote-worker runbook, rulings R-27..R-29, session 4 wrap-up |
| 87b60e2 | 7442b20 | fix(aiserver): drop the '+cpu' tag from torch/torchvision in requirements-cpu.txt |
| 6906a7b | cc57554 | infra(dev): no dev servers on the laptop; spread over three PCs (R-30) |
| 021423f | b498e9a | fix(dev-hosts): swworker description under Windows' 48-char limit |
| c1719d5 | d124790 | fix(dev-hosts): SMB block rule as exact CIDRs + -Profile Any, netsh fallback |
| 282e9f2 | c61d012 | fix(dev-hosts): tunnel keys could run commands on vf; force a no-op command |
| ba115fa | 045455d | fix(e2e): remote calls work from the UniThrift server (Windows ssh traps) |
| 389c467 | 996f95c | infra(dev-hosts): worker proven on the kiosk PC; RAM cap counts the real interpreter |
| dfe98d9 | ccecd54 | docs: S3 session-5 continuation rewritten for the dev hosts (R-30) |
| 724dc9c | 050d27b | fix(worker): newest segment must also hold its size (SMB clock skew) |
| 58945ad | 8f82e07 | feat(api): naming an Unknown backfills that class's attendance (R-12) |
| a51553a | 0ffa706 | infra(dev-hosts): R-28 measured on gk (0.87 s/frame at 4 threads); NuGet Python |
| b1b13f4 | c8cdeb9 | feat: retire unsupervised (outside-class) alerts end to end (R-9) |
| 3ca3cb7 | df06eb6 | perf(d-18): measure face-detector cost per det_size on the kiosk |
| 9c73b79 | a57097a | docs: S3 session 5 report, continuation for session 6 |
| 0b4eaf3 | 432c989 | docs(s4): R-27 steel-toe data plan for run 2 (S4.6) |
| bdaa93a | 0c92b92 | docs: S3 session 5 full e2e on gk, 20/20 asserting suites pass |
| 3ad8776 | 8a86661 | fix(security): authenticate Socket.IO and scope every event (S-1) |
| 4662320 | d9ad6e8 | feat(worker): nightly WORKER_WINDOW; Camera health knows "off until" (R-28) |
| 45b85e0 | 5731d7a | feat(pi): relay-only Pi install (R-14), proven against a real MediaMTX |
| a3231cf | a39eb63 | feat(deploy): production path for the physical test (scripts only, not run) |
| 816dda3 | 4799573 | test(d23): re-run on the kiosk after R-12/S-1; rule S3.8 legacy leftovers |
| 54cfb18 | c72bbd5 | feat(worker): FACE_CROP=persons face detection on the walkers (D-18), off |
| 579e1dd | 9ef60c7 | docs: S3 session 6 report and the session-7 continuation |
| 0bcdc71 | 83401d2 | fix(deploy): prod-update checks .env.production.local (what prod-env.ps1 writes) |
| 8a74def | f6b9dd3 | docs: production started with the owner's yes (code, 4 migrations, services), full e2e 22/22 |
| 2b320d4 | 344905d | feat(worker): FACE_CROP=persons is the default, measured on real footage (D-18) |
| c854140 | aedd056 | docs: S3 session 6 close-out (production running, D-18 default, G1 = 1) |
| 0087ed8 | 36e1496 | docs: rotate PROGRESS (388 -> 240 lines) into progress-log/2026-11 |
| 0b0d19f | a026043 | fix(deploy): delete the old SMB block rules through the firewall COM API when netsh fails |
| 624f262 | ac112b7 | fix(deploy): gk schedule-install registers the task as the token's account and fails loudly |
| 37fbf94 | 21b2412 | docs: S3 session 7 close-out (gk production worker installed, vf ghost firewall rules cleared) |
| 0568547 | 037fbf4 | fix(api): scope teacher actions to own classes and students (S-3, S-4) |
| 0f607f3 | 21f229a | test(e2e): camera-health suites no longer assume no class is in session |
| ad871b9 | 4d1b7ad | docs: S-3/S-4 fix deployed to production (0f607f3, owner yes) |
| bb7667c | 7dc2e57 | docs: G1 closed, first gk production worker run seen (S4U shares, engines, heartbeat) |
| 5ddb7b0 | 0aea35d | fix(security): CORS allowlist and constant-time machine-key compare (S-8) |
| 0586404 | 463626b | docs: S3 session 8 close-out (G1 closed, S-3/S-4 in production, S-8 fixed in dev) |
| 8af7f06 | 2b5c8af | docs: S3 session 9 table (gk worker alive mid-window, S-8 production deploy approved) |
| 11112e4 | f6c28a0 | docs: S-8 deployed to production (8af7f06, owner yes): evil.example preflight ACAO * -> none |
| 87715da | cb44bd5 | feat(students): admin Saved faces list with Remove (S2.3 undo path in the UI) |
| 327ddde | de65e2b | docs: S3 session 9 close-out (S-8 in production, Saved faces UI in dev, continuation 10) |
| d1badf9 | 626bdbe | fix(students): S-12 teachers get face thumbnails only for their own students |
| 260949e | d1a1fcf | fix(server-pc): S-13 dev API drove the production recorder; dev-stack killed prod API |
| def6946 | 05bd988 | test(api): S1.2 route matrix for all 55 routes; login 400, enroll-face 503 |
| 618bdeb | 2275541 | docs: S3 session 10 close-out (S-12, S-13, prod-API incident, S1.2 matrix, worker never reaches 06:00) |
| 6c1128d | 17e0218 | feat(server-pc): optional public Admin Console URL (second Quick Tunnel, per-visitor limiter) |
| 3ee8e91 | be58c07 | docs: 6c1128d deployed to production (owner yes) + temporary public admin URL; G8 seen |
| 730cd4b | 272774d | docs: continuation 11 updated (production 6c1128d, temporary public admin URL) |
| 660a063 | 13e2c8b | fix(prod-worker): resume the night worker after a RAM stop, inside the window |
| a5e1a3b | 29d6f30 | docs: worker resume released to gk (660a063, owner yes); G1 = first live night |
| 152dc31 | b31480e | docs: continuation 11 push note |
| 4232de6 | d4df70b | feat(roster): R-1 class list per session; summary counts absentees (D-6) |
| f4e2f8a | a99d668 | feat(roster): class roll + class-list editor in both dashboards (R-1, D-6) |
| 9e03966 | 2f3f69f | docs: R-1 production deploy row (owner yes x2), G8 named first |
| bb387a7 | 141d3fe | docs: R-1 roster deployed to production (owner yes x2, 9e03966); continuation 12 |
| 446f23b | bdbebbc | docs(s7): sign-off truth pass: Documentation.md, README, SIGNOFF, rulings |
| 3b1be82 | a84746f | docs: post-reset check (prod intact), tunnels restarted (owner yes), G1 gk resume closed |
| 5db56b6 | 31a3759 | fix(worker): same-sighting rule looks both ways (two cameras) |
| cfddfc8 | b2b4ccc | feat(relay): Windows PC camera relay (DJI + webcam), EcoCharge off on gk |
| 2d0c565 | eb780c0 | docs: S7 session 2 next step + continuation 3 |
| d348631 | 7c2cda3 | feat(relay): MJPEG input + Quick Sync encoder; relay PC live to production |
| c040f6e | 76fba6b | feat(recorder): 5-minute recording segments (owner) so replays trail by minutes |
| 3f9fc47 | 8a466dd | feat(live): Replays Live | Recordings bar, HLS through the API (R-14 amended) |
| 848d3fa | 1598f3b | docs: live view deployed to production (owner yes); relay stall found |
| 4070bb1 | 7c9d2a1 | docs: continuation S7 session 4 |
| b71f913 | a5fe28c | fix(relay): stall watchdog; ENCODER=copy option; Pocket 3 notes |
| d34e480 | 1da5fcf | feat(worker): no face, no record (owner ruling 2026-11-17) |
| e9059ed | 30d9db2 | docs: camera 2 + faceless cleanup in production (owner yes/instruction) |
| a924a9a | 4a6bcf1 | docs: continuation S7 session 5 |
| 8c4e3ec | 80e9b49 | fix(prod-worker): keep each run's worker logs (rotate, keep 10) instead of overwriting |
| 6752b3d | 5132ff2 | fix(worker): survive a dropped recordings share; restart after crashes and reboots |
| feec303 | 75ae49a | perf(worker): newest recording first; OpenVINO threads from env (owner: 8) |
| 39cfd44 | 0195e80 | feat(worker): log why a walker gave no usable face, and its widest face |
| 54bfbf1 | 0a3f7f5 | docs: no detections = camera placement (no face ever detected), evidence + fix |
| 9644cf1 | 66eb0bc | feat(recordings): raw footage of a class in Replays (admin + own-class teacher) |
| 2c77cfe | cba3313 | feat(worker): WORKER_CAMERAS splits the work between two workers by camera |
| e69f1fa | ca8b71d | feat(worker): second worker on the SafeWatch server (installer); health allows a camera split |
| 9ac14e7 | ded8008 | docs: second worker goes to vf (owner) |
| 59b0b0a | 0a8f1fe | docs: second production worker on vf live (camera 1), gk camera 2 |
| c8c2930 | 15573f1 | docs: status line for 2026-11-18 (two workers, raw footage, live) |
| 3460c24 | 1f61b3c | fix(worker): gk crash restart backs off and survives a long DB outage |
| d1a9518 | 3a3b5c8 | docs: vf reboot recovery (services auto-start, worker login cause, gk backoff live) |
| b6d60d4 | ba244b2 | docs: continuation prompt for S7 session 6 |
| 9c50020 | 75027d6 | feat(replays): camera filter for the two perspectives |
| 89d35f5 | ae3f4e9 | feat(deploy): prod-update -DashboardsOnly keeps the tunnel URLs |
| e8d5df9 | e24f034 | docs: camera filter in production, same tunnel URLs |
| 2464fe3 | 2e87070 | feat(worker): shared job queue, the faster PC takes more (dynamic split) |
| 7d2ec8d | 1a8ac50 | fix(worker): shared queue re-queues orphaned jobs while running |
| b9d6e3a | 2f72393 | docs: shared queue live on both workers |
| f1a07b3 | 9eee8f1 | docs: status line, shared queue |
| 77d4ffa | fb1b899 | docs: continuation prompt refreshed (shared queue, camera filter) |
| cd54d8e | 9b4b8f5 | fix(worker): PPE verdict per item by majority, re-score script |
| d2bb5df | 5a4e7b0 | fix(database): detail sheet PPE check follows the walk-by in the replay |
| a1ff8e2 | 9563ed2 | docs: majority PPE rule + sheet fix rows (dev evidence) |
| 46c5f18 | ba15fd3 | docs: majority PPE re-score applied, sheet fix live |
| 597c248 | 37df1ea | docs(report): defence report generator for the PPE model |
| 2109793 | 541ec69 | fix(database): sheet shows each PPE item as seen on the walk-by |
| ea9f0ed | 51b4a6e | fix(proxy): close the API connection when the browser hangs up |
| 5fe07af | 82a07cc | docs: proxy leak fixed in production, memory recovered |
| a89e2d8 | 9e1a6d7 | docs: status line + continuation prompt (session 7) |
| eef172b | 592de75 | feat(students): delete a student completely (admin + own-class teacher) |
| 98c517c | 89ba53a | feat(schedules): repeat on weekdays until a date or the end of the semester |
| e826acb | 01acff7 | feat(replays): every box label shows the detector's confidence |
| 6f35890 | 257f8eb | feat(classes): several classes can share the entrance camera at once |
| 9bc8cb4 | 72be569 | docs: four features live in production (6f35890) |
