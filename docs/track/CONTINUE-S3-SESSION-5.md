# Continue: next session (written 2026-11-10 at the end of S3 session 4)

```
Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S3 session 4 table, OPEN RULINGS R-27..R-29) ·
docs/track/TRACK-RULES.md · docs/track/phases/S3-pipeline-correctness.md (S3.8 R-12 / R-9) ·
deploy/server-pc/README.md ("Offline worker on ANOTHER machine") · server/AIserver/app/worker/{status,watcher}.py docstrings ·
server/APIserver/src/services/workerStatus.js. Open with the status line.

User rules: DON'T run production yet; start only what a task needs and stop it after. R-26: on open DESIGN decisions do
what you recommend and inform after; P2/G11 actions (push, production, Pi, server shares/firewall, tunnel, production
migrations, Kaggle uploads) each need their own yes.
Rulings 2026-11-10: R-27 coverall wearers wear steel-toe (steel-toe precision 0.444 on 0081); R-28 the worker runs on
ANOTHER machine, not the server PC (it hosts EngiRent); R-29 PPE_BACKEND=openvino is the default.
Laptop stack (all stopped): tunnel `ssh -N -L 33063:127.0.0.1:3306 unkno@100.73.32.85`; API `PORT=3011 node src/index.js`
with DB_* from tests/e2e/.env.server (NOT bash-sourceable: export only the DB_ lines); dashboards
`NEXT_PUBLIC_API_URL=http://localhost:3011 npx next dev -p 3100|3102` — next dev exits on its own after a few minutes here,
so start the dev servers inside the same command as the suite and warm /login first. Stop servers by task id.
Python: server/AIserver/.venv-test/Scripts/python.exe (pytest 44 -p no:anyio); APIserver node --test (18).
e2e: tests/e2e/run-all.mjs (19 suites; new worker-status-ui). Regressions: scripts/worker_regression.py --work <dir>,
scripts/d23_regression.py --api <url>. Dev DB has migrations s37, s38, s39 (worker_status); production has none of them.
Real footage stays on D: (P1). The laptop host name is non-ASCII: set WORKER_ID for anything user-facing.

1. Ask the user which machine runs the worker (R-28 left it open; the laptop is assumed).
2. Watcher: also require an unchanged segment size between two scans (clock skew over SMB, runbook "Known risks");
   test seen failing first (a growing file with an old mtime must not queue).
3. Steel-toe data for the next Kaggle run (R-27: the model calls almost any shoe improper) — plan only; upload = a yes.
4. S3.8 R-12 / R-9 boxes; S1.2–S1.3; S2 cleanup of Supabase/Aiven leftovers (legacy frame path writes public URLs).
5. D-18 open half: det_size / walkway crop for small backlit faces (34–41 px); measure CPU first.
6. Each its own yes: production migrations (s37, s38, s39), SMB shares + firewall for the remote worker, worker service,
   named tunnel, Pi relay, R-3, production start, push.

Fixture data only for anything committed (P1). Use the Edit/Write tools for TS/TSX/JS (heredocs broke escapes twice).
Check each tsc exit code on its own. A green suite is not a screen PASS: read the screenshots. End with the phase
report, PROGRESS updated, and the next continuation pasted in a code block.
```
