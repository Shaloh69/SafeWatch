# Continue: next session (written 2026-11-10 at the end of S3 session 1)

Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S3 session 1 table, registers) ·
docs/track/TRACK-RULES.md · docs/track/phases/S3-pipeline-correctness.md (S3.0 boxes, S3.7 D-16, S3.8) ·
docs/track/SYSTEM-ANALYSIS.md §1a, §4a, §4b · `server/AIserver/scripts/make_fixture_clips.py` header (box-JSON
contract v1) · `server/database/migrations/2026-11-09_s30_events.sql`. Open with the status line.

## State (2026-11-10)
- **R-26 (user):** on open design decisions, do what Claude recommends and inform after. NOT for P2/G11 actions
  (push, production, Pi, AIserver on the server, tunnel): those still need their own yes.
- **S3.0a done:** `server/APIserver/src/services/classWindows.js` (window = start − DETECTION_LEAD_MINUTES → end, end
  exclusive; R-11 lead clipped at the previous class's end per camera; "now" from APP_TZ, default Asia/Manila).
  `recordingScheduler.tick({at, load, apply})` is injectable; it caches only states MediaMTX confirmed.
  Unit tests: `cd server/APIserver && node --test test/` (6). The Python worker needs the SAME window rules
  (port `windowsFor`/`windowAt` and test both against the same cases).
- Real-MediaMTX test recipe (no prod service touched): server binary `D:\SafeWatchData\mediamtx\v1.21.3\mediamtx.exe`
  with `D:\SafeWatchData\run\dev\mediamtx-dev.yml` (127.0.0.1:18554 RTSP / :19997 API, 10 s segments →
  `D:\SafeWatchData\media\dev\recordings`), run in the foreground of
  `ssh -L 18554:127.0.0.1:18554 -L 19997:127.0.0.1:19997 unkno@100.73.32.85 "<exe> <yml>"`; publish a synthetic
  stream from the laptop with imageio-ffmpeg (`server/AIserver/.venv-test/.../ffmpeg-win-x86_64-v9.0.2.exe`,
  `-f lavfi -i testsrc2 ... -f rtsp -rtsp_transport tcp rtsp://127.0.0.1:18554/camera_1`). In remote PowerShell use
  forward slashes in paths (backslashes get eaten through SSH). The user also allowed downloading MediaMTX on the
  laptop and Docker Desktop for these tests.
- PPE model: Kaggle run-1 `best.pt` at `server/AIserver/models/ppe.pt` on the laptop (gitignored); taxonomy file
  `server/AIserver/app/models/ppe_taxonomy.json`; AIserver refuses a mismatched model. Local AIserver:
  `cd server/AIserver && DB_HOST= MODEL_PATH=./models/ppe.pt .venv-test/Scripts/python.exe -m uvicorn app.main:app --port 8011`.
- Everything stopped at session end: server dev stack, dev MediaMTX, local AIserver. Production Stopped + Manual.
  Repo public (R-3), nothing pushed.

## 1. Then, in order
1. **S3.0b** `processing_jobs` (segment path, camera, schedule, state, attempts, error; migration on `safewatch_dev`
   only) + a watcher that enqueues FINISHED segments only (a segment is finished when MediaMTX has moved on to the next
   file or the path stopped recording; never the file being written). Attribute each segment to the class window it
   falls in (R-11), skip segments outside every window (R-9).
2. **S3.0c worker** (single process, models loaded once, AIserver's single-worker rule): motion pre-pass → decode the
   motion stretches at ≈10–15 fps → person detection + tracking → per-PERSON PPE (D-16: item boxes inside the person
   box) → best-frame identity (quality gate §4c) → one `events` row per walk-by (idempotent `event_key`), clip ±2 s
   (H.264 faststart) + box JSON v1; Unknowns get their PPE stored (D-7), so the dashboard "Violations" tile can count
   every walk-by lacking PPE, identified or not (R-26 decision; naming backfill R-12 carries the verdict into attendance).
   Regression video: synthetic only (no real students). **Measure RAM and seconds per class** on the laptop: that number
   decides whether AIserver fits the server (0.67 GB free) or needs yolo26s/n; ask the user with the numbers.
3. Then the backlog metric (Camera health tile + Replays estimate stop saying "not tracked").
4. S2 R-25 media (storage.py → D:\SafeWatchData\media + signed URLs, drop Supabase/Aiven), S1.1–S1.3.
5. Each its own yes: AIserver on the server, named tunnel, Pi relay → 100.73.32.85:8554, R-3, production, push.

## E2E against the server dev stack (unchanged)
```
ssh -o BatchMode=yes -N -L 33063:127.0.0.1:3306 unkno@100.73.32.85     # background (may already be open)
ssh unkno@100.73.32.85 "powershell -NoProfile -ExecutionPolicy Bypass -File D:\SafeWatchData\run\dev-stack.ps1 start api,admin,teacher"
cd tests/e2e && node --env-file=.env.server run-all.mjs [--only a,b | --no-ui]
```
