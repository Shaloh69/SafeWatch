Read: CLAUDE.md · docs/PROGRESS.md (status line, NEXT CONCRETE STEP, S7 session 2 + 1b tables, registers) ·
docs/SIGNOFF.md · camera-relay-pc/README.md · deploy/PHYSICAL-TEST.md · docs/track/TRACK-RULES.md.
Open with the status line. DEADLINE IS NEAR: build what the thesis demo needs first.

State (2026-11-17 ~02:40): PRODUCTION RUNNING on vf at 9e03966, untouched by the "server reset" (vf never rebooted; 17
tables, all migrations). Both Quick Tunnels died at Cloudflare (NXDOMAIN) → restarted with the owner's yes: teacher
<quick-tunnel-url>, public admin
<quick-tunnel-url> (change on any tunnel restart: prod-url.ps1). G1 gk resume
CLOSED (11-15: resumed after RAM stop (2/6), clean 06:00 exit). Owner switched the camera side from the Pi to a NEW
Windows PC (on Tailscale) with TWO cameras: a DJI camera + a PC webcam. Built + committed locally (nothing pushed;
remote main is still 69f7cbc):
- 5db56b6 worker: 300 s same-sighting rule looks both ways (two cameras = jobs out of order) — pytest 63 on gk; the
  real-DB `kiosk-regression.ps1` run is still owed (kiosk was offline: ssh timeout).
- cfddfc8 camera-relay-pc/ (relay.ps1, install.ps1 logon task, camera.env.example, README) — tested on gk with
  production's MediaMTX binary (encode + copy paths, restart); real devices untested (G1 debt 1).
- EcoCharge OFF on gk (owner): 16 tasks disabled, EcoChargeAI service disabled, tree killed, ecocharge-mysql stopped;
  DockerGuard + Docker KEPT (shared with UniThrift/EngiRent). Undo: E:\SafeWatch\ops\gk-ecocharge-on.ps1. Free RAM
  gain was only ~0.2 GB at once (WSL VM keeps ~1.1 GB).

1. G1 (owner + me): the relay PC. The owner runs camera-relay-pc/README.md steps 1–5 and 7–8 (ffmpeg, DJI webcam mode,
   -ListDevices, env files, -Check, install). Step 6 = adding 2 cameras on PRODUCTION admin (a production write: the
   owner does it in the UI, or a yes for me). G8: Camera health shows both cameras publishing; during a class window a
   segment appears in D:\SafeWatchData\media\recordings\camera_<id> on vf (read-only check). Ask the owner for the DJI
   model (webcam/UVC mode exists on Osmo Action 3/4/5 + Pocket 3; otherwise RTMP needs a local MediaMTX on the PC).
2. When the kiosk is back: `kiosk-regression.ps1` (real SQL) for the two-camera fix; then `release gk --yes-production`
   (a yes) so the production worker gets 5db56b6 BEFORE a two-camera class is processed.
3. Fix whatever the owner finds in production; ask about the public admin URL.
4. Physical test (two cameras, a schedule WITH a class list, consenting volunteers) → calibration (S5.3) → SIGNOFF refresh.
5. Demo-day runbook docs/DEMO.md; owner actions: S-7 repo private, S-9 footage links.

User rules: NOTHING runs on the laptop (R-30): editing, git, ssh only. R-26: open DESIGN decisions = do what you
recommend, inform after. P2/G11 (production changes, push, Pi, vf shares/firewall/keys, tunnel, prod migrations,
Kaggle, real footage on a shared PC): each its own explicit yes.
Traps: on vf, production runs NEXT TO dev: check a pid's parent/port before stopping. Remote PowerShell: write a .ps1
with Write and scp it (inline ssh quoting breaks: `-match 'D:\EcoCharge'` is a regex error; gk's ffmpeg is
ffmpeg-win-x86_64-*.exe, never match 'ffmpeg.exe'). gk: never stop by process name; EcoCharge is OFF there by the
owner's choice, DockerGuard must stay. `release` refuses a dirty tree: commit docs first. Docs: no live IP in a doc.

Fixture data only for anything committed (P1). Parse-check every .ps1. A green suite is not a screen PASS. End with
the phase report, PROGRESS updated, and the next continuation pasted in a code block.
