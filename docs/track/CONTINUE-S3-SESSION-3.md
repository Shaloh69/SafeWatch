# Continue: next session (written 2026-11-10 at the end of S3 session 2)

Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S3 session 2 table, registers) ·
docs/track/TRACK-RULES.md · docs/track/phases/S3-pipeline-correctness.md (S3.0 backlog box, S3.7 gate box, S3.8) ·
`server/AIserver/app/worker/` (module docstrings) · `server/APIserver/src/services/backlog.js`. Open with the status line.

## State (2026-11-10)
- Commits `4311833` (S3.0b), `0427678` (S3.0c), `f74de39` (backlog API); nothing pushed (repo public, R-3).
- **Worker:** `cd server/AIserver && python -m app.worker [--drain] [--fixture-truth <truth.json>] [--no-scan]`.
  Env: DB_*, RECORDINGS_DIR, CLIPS_DIR, MODEL_PATH, APP_TZ, PROCESS_FPS (10), SEGMENT_QUIET_SECONDS (30).
  Regression: `python scripts/worker_regression.py --work <empty scratch dir>` with DB_* from tests/e2e/.env.server
  (refuses any DB but safewatch_dev; cleans its rows). Cost: `python scripts/bench_worker.py --segment <mp4>`.
  Unit tests: `.venv-test/Scripts/python.exe -m pytest tests -q -p no:anyio` (20); APIserver `node --test` (7)
  (NOT `node --test test/`: fails on Node 22.19).
- **Measured cost (laptop i7-12650H):** ~1.0 GB RSS; YOLO26m@1280 1.32 s/frame warm, 2.95 s/frame sustained in the
  background; SCRFD 0.15 s/frame; 0.18 s per face; pre-pass ~1 s per video minute. ⇒ 1.4–16 h per class per camera
  depending on the (unmeasured) motion share. Server has 0.67 GB free: does not fit as is. **Waiting on the user.**
- Backlog API live (`/api/cameras/health` → `backlog`, `/api/events/summary` → `processing`); UI not built.
- Worker crops are written under CLIPS_DIR as relative paths: dashboards can't show them until S2 serves them.
- Everything stopped: no API, no MediaMTX, no worker. Production Stopped + Manual. The laptop SSH tunnel on :33063
  predates the session.

## Real-footage test (started 2026-11-10, user: "use the videos on the Google Drive")
- Drive folder link: ONLY in the 2026-11-09 session transcript (never put it in the repo: public, S-9). 11 DJI videos.
  Download: `curl -L "https://drive.usercontent.google.com/download?id=<ID>&export=download&confirm=t"` into
  `D:\SafeWatchData\videos` (outside the repo); a 2 KB file = Drive "Quota exceeded" (0077 hit it). IDs in the transcript.
- 0083 was TRAINING data (take-2): never test on it. 0084 tested: `scripts/eval_video.py` (no DB, outputs to
  `D:\SafeWatchData\eval\<stem>`). Result: uniforms correctly flagged improper; nobody wears PPE in 0084, so proper
  recognition is untested; faces small + backlit; people outside the door become walk-bys.
- Next: a video WITH students in coveralls / eye shields (ask the user which), then Claude-assisted per-person labels on
  sampled frames + user spot-check → first measured PPE precision/recall per item; entrance region (D-18) to drop
  people outside the door.

## 1. Then, in order
1. If the user picked cost levers: measure each on the laptop with `bench_worker.py` / a worker run (PROCESS_FPS 5,
   OpenVINO export of the same `ppe.pt` (needs `openvino`), YOLO on every 2nd frame with tracking in between, yolo26s).
   Bring RAM + s/frame + h/class; AIserver on the server stays its own yes.
2. Backlog UI: admin Camera health "Processing backlog" tile (queued video, estimate, keeps up / falls behind, failed)
   and the Replays "Awaiting processing" badge → "Processing · ~N min" / "Processing failed" in BOTH apps; real API,
   screenshots 1440 both themes + teacher 390, read them; extend `camera-health-ui.mjs` / `replays-ui.mjs`. Tick the
   S3.0 backlog box.
3. S2 R-25 media: `storage.py` → local disk; APIserver serves CLIPS_DIR crops via signed URLs (like clips, R-4) so
   worker-written Unknowns show a preview; drop the Supabase + Aiven leftovers.
4. S3.7 gate regression ("a 30 px face never identifies"), S3.8 D-23 (repeat sighting upgrades preview, top-K enroll),
   dashboard Violations tile counting Unknown/faceless walk-bys (D-29 a / D-7), S1.2–S1.3.
5. Each its own yes: AIserver/worker on the server, named tunnel, Pi relay → 100.73.32.85:8554, R-3, production, push.
