# Continue: next session (written 2026-11-10 at the end of S3 session 3)

Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S3 session 3 table, registers) ·
docs/track/TRACK-RULES.md · docs/track/phases/S3-pipeline-correctness.md (S3.7 gate box, S3.8) ·
docs/track/phases/S2-security-and-privacy.md (S2.5 crop box PART) · `server/AIserver/app/worker/` docstrings
(region.py, ppe_openvino via app/models) · `server/APIserver/src/services/media.js`. Open with the status line.

## State (2026-11-10, end of S3 session 3)
- Commits this session (nothing pushed; repo public, R-3): D-18 region (`60a89de`, `2eff7d6`), D-32 (`6c8b990`),
  backlog UI (`22bc90b`), region editor (`cb848d2`), media crops (`2df6e69`), analytics export (`92e8e00`),
  D-29 a (`62c290b`), D-29 c (`8466aff`), eval tooling (`44751c9`), OpenVINO engine (`f4177ba`), docs.
- Dev DB `safewatch_dev` got migrations `2026-11-10_s37_entrance_region.sql` and `2026-11-10_s38_unknown_samples.sql`
  (production NOT migrated: each needs a yes). Later commits: S3.7 gate test (`93f4f43`), D-23 (`fd9a0c0`).
- Laptop stack used this session (stop it if still running): API :3011 (`PORT=3011 node src/index.js` with DB_* from
  tests/e2e/.env.server), `next dev` admin :3100 / teacher :3102 with `NEXT_PUBLIC_API_URL=http://localhost:3011`,
  SSH tunnel :33063. A broad node kill is denied: stop by task id.
- e2e: 18 suites in `tests/e2e/run-all.mjs` (new: camera-region-api/ui, backlog-ui, media-crop, analytics-export,
  dashboard-violations). The runner's 4 s probe fails on a cold `next dev`: open /login once first.
- Python: use `server/AIserver/.venv-test/Scripts/python.exe` for the worker, eval and tests (system python has no
  insightface). pytest 29 (`-p no:anyio`), `node --test` 13 in APIserver.

## Real footage (P1: outputs stay on D:, nothing committed)
- Drive videos (IDs only in the 2026-11-09 transcript, never in the repo): every video except 0083/0084 shows PPE
  (user, 2026-11-10). Drive answers "Quota exceeded" after about one download; ranged GETs (`range_dl.sh` idea: 256 MB
  chunks) worked until the quota covered them too. 0081 trim pt1 is partial (first ~3 min) + its moov written at the
  right offset into a sparse file: `D:\SafeWatchData\videos\DJI_20261013150455_0081_D_trim_pt1.mp4`.
- Eval: `.venv-test/Scripts/python.exe scripts/eval_video.py --video <file> --start S --dur D --fps 5 [--region JSON]`
  → `D:\SafeWatchData\eval\<name>` (summary.json, frames/, raw/, samples.json). Score:
  `scripts/score_labels.py sheet|score --run <dir>` (labels.json is hand-written from label/*.jpg).
- 0081 result (13 frames, 17 people, blind labels by Claude): coverall upper P 1.0 / R 0.91 (proper 6/6), lower
  P 1.0 / R 0.80 (proper 5/6), eye shield 3/3, sneakers 4/4. **Coverall wearers' dark shoes called improper 5/6:
  unverifiable on the frames; ask the user.** One false person box = a reflection in the window glass.

## 1. Then, in order
1. Ask the user (one question each, when relevant): (a) spot-check the 0081 labels/frames, esp. do the coverall
   wearers wear steel-toe shoes; (b) server RAM: the worker needs ~1.1 GB (PyTorch or OpenVINO) vs 0.67 GB free:
   free RAM on the server / smaller models (yolo26s Kaggle retrain + smaller face pack) / another machine;
   (c) switch the default to PPE_BACKEND=openvino (1.4–2.2x faster, 90.9% parity) for the server.
2. Settings: read-only effective detection values (spec §3.10). Needs the worker to publish its config (e.g. a
   `worker_status` row: heartbeat + thresholds + backend), which also lets Camera health say "worker not running".
3. (S3.7 gate test and S3.8 D-23 are DONE: `test_face_gate.py`, `scripts/d23_regression.py --api <url>`.) Next:
   S3.8 R-12 / R-9 boxes, S1.2–S1.3; S2 cleanup of the Supabase/Aiven leftovers (legacy frame path still writes public Supabase URLs).
4. D-18 open half: det_size / walkway crop for face resolution (faces 34–41 px, backlit); measure CPU first.
5. Each its own yes: production migrations (s37 entrance_region, s38 unknown_samples), AIserver/worker on the server, named tunnel, Pi relay,
   R-3, production start, push.
