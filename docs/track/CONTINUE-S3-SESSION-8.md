# Continue: S3 session 8 (written 2026-11-11 at the end of S3 session 7)

```
Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S3 session 7 table, G1, OPEN RULINGS) ·
deploy/PHYSICAL-TEST.md (steps 1-8 done; §3-4 next) · deploy/prod-worker/README.md (incl. "Gotchas") ·
docs/track/TRACK-RULES.md · deploy/dev-hosts/README.md. Open with the status line.

State (2026-11-11): PRODUCTION RUNNING on vf (code 0bcdc71, 16 tables, 6 services; admin :4080 over Tailscale, teachers via
the Quick Tunnel: prod-url.ps1, URL changes on every restart). Session 7: the owner ran vf-prod-access.ps1 + the env copy;
3 GHOST dev SMB block rules on vf (active store only, undeletable by netsh/COM: 0x2) were cleared with the owner's yes
(stored copy with the same ID, then Remove-NetFirewallRule -PolicyStore PersistentStore). Seen from gk as swprod:
SafeWatchRec read-only, SafeWatchClips write+delete; gk + kiosk reach vf:445. gk production checkout 624f262; scheduled task
SafeWatchProdWorker (S4U, DESKTOP-GKLHCRI\transfer) Ready, daily 19:00, window 19:00-06:00, OV_THREADS 4.
G1 = 1: the FIRST scheduled run is unseen. Check (read-only) on gk:
  ssh transfer@100.122.239.125 "powershell -NoProfile -ExecutionPolicy Bypass -File E:\SafeWatch\prod\deploy\prod-worker\gk-prod-worker.ps1 status"
  and the tail of E:\SafeWatch\logs\prod-worker*.log: tunnel up, both shares mounted (S4U + explicit net use creds is the
  risk), worker started, heartbeat, idle (no recordings yet). Then production Camera health (:4080): worker running inside
  the window, "AI worker off until 19:00" after 06:00. If net use fails under S4U: fix in gk-prod-worker-run.ps1, release gk
  (approved), report. Closes G1.

User rules: NOTHING runs on the laptop (R-30): editing, git, ssh only. R-26: open DESIGN decisions = do what you
recommend, inform after. P2/G11 (production changes, push, Pi, vf shares/firewall/keys, tunnel, prod migrations, Kaggle,
real footage on a shared PC): each its own explicit yes. Already approved: release gk + schedule-install (gk night worker).
Rulings: R-27 steel-toe; R-28 PRODUCTION worker = gk nights; R-29 OpenVINO; R-30 dev split; R-31 dev SMB shares.
gk's per-user Python stays 3.12.10.

Tools: `node tools/dev-hosts.mjs` sync/api/dash/test (23 suites)/pytest (58)/worker/on/push and
`release <vf|gk> --yes-production` (committed HEAD only). Production on vf: D:\SafeWatchProd\deploy\server-pc\
{prod-update,prod-migrate,prod-services,prod-url}.ps1. gk: gk-prod-worker.ps1 status|start|stop|schedule-install|schedule-remove.
Traps: write remote PowerShell scripts with the Write tool (Bash heredocs collapse `\\`); pass one value per -File arg
(a comma list arrives as one string); over OpenSSH gk's USERDOMAIN is WORKGROUP; PowerShell vars are case-insensitive;
PS 5.1 strips inner double quotes for native exes; never the python.org installer on gk; auto mode refused a manual
Start-ScheduledTask on gk (ask the owner, or wait for 19:00). The repo has no root memory.md (CLAUDE.md says read it).

1. Close G1 (above).
2. The physical test (PHYSICAL-TEST §3-4): camera added + entrance region drawn on the PRODUCTION admin, Pi per
   raspi-camera-agent/RASPI_SETUP.md (owner), a schedule, consenting volunteers first (S5.5). Camera health: publishing,
   window in session. Next morning: replays, Unknowns named (R-12 backfills attendance).
3. Calibration on that footage only (S5.3 calibrate_*.py: SIMILARITY_THRESHOLD, MIN_FACE_PX (most found faces are
   under 50 px), PPE per-class, presence frames, motion). Record every number moved.
4. Later: steel-toe run 2 (S4.6; uploads = yeses), S2 Supabase/Aiven leftovers, S1.2 route matrix, named tunnel.

Fixture data only for anything committed (P1). Edit/Write tools for code. Parse-check every .ps1 and `bash -n` every .sh.
A green suite is not a screen PASS. End with the phase report, PROGRESS updated, and the next continuation pasted in a
code block.
```
