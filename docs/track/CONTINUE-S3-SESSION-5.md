# Continue: next session (rewritten 2026-11-11 after the dev-hosts work, R-30)

```
Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, DEV-HOSTS table, OPEN RULINGS R-27..R-31) ·
docs/track/TRACK-RULES.md · docs/track/phases/S3-pipeline-correctness.md (S3.8 R-12 / R-9) · deploy/dev-hosts/README.md.
Open with the status line.

User rules: NOTHING runs on the laptop (R-30): editing, git, ssh only. DON'T run production. Start only what a task needs
and stop it after. R-26: on open DESIGN decisions do what you recommend and inform after; P2/G11 actions (push,
production, Pi, server shares/firewall/keys, tunnel, production migrations, Kaggle uploads) each need their own yes.
Rulings: R-27 coverall wearers wear steel-toe (steel-toe precision 0.444 on 0081); R-28 the worker is NOT on the server
PC; R-29 PPE_BACKEND=openvino default; R-30 dev split: vf = dev DB + API, gk = dashboards + e2e + Playwright, kiosk =
worker + pytest; R-31 yes to the worker's SMB shares (done).

Dev stack, all through `node tools/dev-hosts.mjs` (it syncs the working tree first and checks the sha):
  api start|stop|restart (vf) · dash start|stop admin|teacher|all (gk, 127.0.0.1:32000/32002, rebuild with
  `on gk -- '& .\deploy\dev-hosts\gk-setup.ps1 bg build'` after dashboard changes) · test [--only a,b] [--no-ui] (run-all
  ON gk, screenshots copied back: READ them) · pytest (ON the kiosk, 44) · worker start|stop|status (ON the kiosk) ·
  on <vf|gk|kiosk> -- <PowerShell> · push kiosk <local> <dir> (chunked, sha256; its Wi-Fi drops long scp).
  Worker regression ON the kiosk: worker stop, then `on kiosk -- '& .\deploy\dev-hosts\kiosk-regression.ps1'`.
Guests: gk and the kiosk belong to other projects (the kiosk runs UniThrift's LIVE kiosk). On-demand processes only,
stop by OUR PIDs/ports (never a name/command-line search on gk), below-normal, yield RAM first. Long remote steps: `bg`.
Windows ssh traps (README): give ssh FILE handles, never pipes; keep long remote output in a file on the far side.

1. Ask R-28 for PRODUCTION: the kiosk i3 measured 8.95 s/frame (fine for dev, too slow for real classes). Options:
   gk (Ryzen 5, ~4-6 GB free, shared), lower PROCESS_FPS / lighter model, or another machine. Recommend one.
2. Watcher: also require an unchanged segment size between two scans (clock skew over SMB: the worker now really reads
   vf's recordings over SMB); test seen failing first (a growing file with an old mtime must not queue).
3. Steel-toe data for the next Kaggle run (R-27) — plan only; upload = a yes.
4. S3.8 R-12 / R-9 boxes; S1.2–S1.3; S2 cleanup of Supabase/Aiven leftovers (legacy frame path writes public URLs).
5. D-18 open half: det_size / walkway crop for small backlit faces (34–41 px); measure CPU on the kiosk first.
6. Housekeeping (owner-run, harmless): the SMB block rule exists 4x on vf; vf-dev-access.ps1 now prints netsh's delete
   output, so a re-run shows why de-dup failed.
7. Each its own yes: production migrations (s37, s38, s39), worker service for production, named tunnel, Pi relay,
   R-3 (repo public), production start, push.

Fixture data only for anything committed (P1). Use the Edit/Write tools for code (Python heredoc edits mangled \r, \n,
\b, \v four times). Parse-check every .ps1 with the PowerShell parser. A green suite is not a screen PASS. End with the
phase report, PROGRESS updated, and the next continuation pasted in a code block.
```
