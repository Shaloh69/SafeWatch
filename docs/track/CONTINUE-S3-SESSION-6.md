# Continue: S3 session 6 (written 2026-11-11 at the end of S3 session 5)

```
Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S3 session 5 table, OPEN RULINGS R-27..R-31) ·
docs/track/TRACK-RULES.md · docs/track/phases/S3-pipeline-correctness.md (S3.7 D-18, S3.8) · deploy/dev-hosts/README.md
(incl. "gk as the worker host"). Open with the status line.

User rules: NOTHING runs on the laptop (R-30): editing, git, ssh only. DON'T run production. Start only what a task needs
and stop it after. R-26: on open DESIGN decisions do what you recommend and inform after; P2/G11 actions (push,
production, Pi, server shares/firewall/keys, tunnel, production migrations, Kaggle uploads, real footage onto a shared
PC) each need their own yes.
Rulings: R-27 coverall wearers wear steel-toe; R-28 PRODUCTION worker = gk (UniThrift server), NIGHTS only, guest
(below-normal, OV_THREADS=4; measured 0.87 s/frame); R-29 PPE_BACKEND=openvino; R-30 dev split: vf = dev DB + API,
gk = dashboards + e2e + Playwright (+ the worker venv on E:), kiosk = dev worker + pytest; R-31 SMB shares (done).

Dev stack via `node tools/dev-hosts.mjs` (syncs the working tree, checks the sha): api start|stop|restart (vf) ·
dash start|stop (gk) · rebuild after dashboard changes: `on gk -- '& .\deploy\dev-hosts\gk-setup.ps1 bg build'` ·
test [--only a,b] [--no-ui] (21 suites ON gk; READ the screenshots) · pytest (kiosk, 49) · worker start|stop|status
(kiosk) · on <vf|gk|kiosk> -- <PowerShell> · push <host> <local> <dir>. Worker regression: worker stop, then
`on kiosk -- '& .\deploy\dev-hosts\kiosk-regression.ps1'`. node --test runs ON vf (`on vf -- 'Set-Location
server\APIserver; node --test *> D:\SafeWatchData\logs\node-test.out; Get-Content ... -Tail 9'`, 20).
Guests: gk and the kiosk belong to other projects. On-demand only, stop by OUR PIDs/ports, below-normal, yield RAM.
NEVER run the python.org installer on gk (it upgraded UniThrift's per-user Python in place on 2026-11-11): use
`kiosk-setup.ps1 nuget -Root E:\SafeWatch`. PowerShell 5.1 strips inner double quotes passed to native exes: put
remote scripts in a file and pass `"$(cat file)"`. Suites: `process.exitCode`, not `process.exit()` right after fetch.

0. ASK the owner: gk's per-user Python was upgraded 3.12.9 -> 3.12.10 in place by my installer run (UniThrift's
   bridge venv base; bridge venv verified starting; live bridge pid untouched). Keep 3.12.10 (recommended) or roll back?
1. D-18 accuracy: walkway crop @640 vs whole frame @640 on the 0084 frames (cost already measured: crop @640 doubles
   face px for 0 extra CPU). Real footage: ask where it may run (gk E: = a yes). Then build it behind an env switch
   (region bbox extended upward for heads), test seen failing first. MIN_FACE_PX=50 stays until calibrated.
2. S2: AIserver storage.py Supabase -> local disk + signed URLs (R-4/R-25); legacy frame path still writes public URLs;
   drop the Aiven SSL leftovers (db.js, db.py, cleanup_storage.py).
3. S1.2-S1.3 (disposable-DB route matrix, socket auth = S-1: Socket.IO still unauthenticated, global broadcast).
4. S3.8 leftovers on the legacy frame path (D-22 lead in get_active_schedule, D-21, D-7 preview card): rule them
   superseded by R-14 like D-17/D-19, or do them; decide under R-26 and record.
5. Re-run scripts/d23_regression.py (its cleanup now deletes R-12's backfilled attendance; not re-run in session 5).
6. Steel-toe run 2 (S4 phase file §S4.6): plan written; footage onto gk + private Kaggle upload + notebook = yeses.
7. R-28 production on gk: design the night window (start/stop) + what it needs (prod migrations s37-s39, shares on
   vf for prod, tunnel key): write it up; every step its own yes.
8. Housekeeping (owner-run): SMB block rule exists 4x on vf.

Fixture data only for anything committed (P1). Edit/Write tools for code. Parse-check every .ps1. A green suite is not
a screen PASS. End with the phase report, PROGRESS updated, and the next continuation pasted in a code block.
```
