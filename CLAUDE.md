# CLAUDE.md — SafeWatch

Camera-based **attendance + PPE compliance** monitoring for a shop/workshop classroom. Raspberry Pi
capture agents sample RTSP cameras and POST frames to **AIserver** (FastAPI: YOLO PPE detection +
InsightFace recognition with SORT tracklets). AIserver writes to MySQL and stores media, then pushes events through **APIserver** (Express + Socket.IO) to two Next.js 15 dashboards: the
**Admin Console** (`client/adminConsole`, :3000) and the **Teacher Portal**
(`client/teacherPortal`, :3002). **MediaMTX** (`media-server/`) handles live view and recording. It
is meant to be self-hosted on one PC behind a Cloudflare Tunnel, with Tailscale for admin access.

**No Aiven (R-25, user, 2026-11-09):** "everything is hosted in the server PC with the database".
Production MySQL runs on the server PC. The code still carries Aiven SSL/CA settings (`APIserver/src/db.js`,
`AIserver/app/db.py`) and Supabase Storage (`AIserver/app/storage.py`, `cleanup_storage.py`). Those are
leftovers from the old hosted setup, and moving them to local disk is tracked work, not current reality.

The people being watched are **students, many of them minors**, and the system stores their
**face embeddings**. That fact sets most of the hard rules below.

**Students do not stop for the camera. They walk past it.** This is the core operating assumption
(user, 2026-10-19). A walker is in view for roughly 1–3 seconds and gives a few sampled frames,
mostly motion-blurred, small or off-axis. Judge every pipeline change against a student walking
through at normal pace, never against someone posing. Details:
`docs/track/SYSTEM-ANALYSIS.md` §4a.

**Detection rules (user, 2026-10-19), §4b:**
- Every new face is **Unknown** until a teacher names it from an image preview; nothing is
  auto-named.
- Detection runs **only inside a class window**, from the start minus a lead time to the end (e.g.
  7:00 for a 7:30–9:00 class). No schedule means no processing and no records.
- Unknown students get their **PPE checked** the same as known ones.
- **No face, no record (user, 2026-11-17):** a walker who never shows a usable face is not registered at all (no
  event, no clip, no Unknown). Replaces the faceless-walker half of D-7.
- Once named, a student must be recognised the next time they walk past.

Unsupervised (outside-class) alerts are retired.

**Architecture (R-14, user, 2026-10-19): record → process offline → annotated replays. No live
feed.**
- The host PC has **no GPU**, and output arriving later is acceptable.
- The Pi relays the camera stream; MediaMTX records only during the class window.
- An offline single-worker job processes finished segments into **events**: one per walk-by, each
  with a clip, per-frame box JSON, identity and PPE.
- Dashboards show **Replays** with the boxes drawn in the browser.
- **Amended by the user, 2026-11-17: a plain LIVE view is allowed** (Replays → Live | Recordings bar):
  video only, no detection boxes (detection stays offline). Admin sees every camera; a teacher sees
  only the cameras of their own class during its window. It streams through APIserver with the login;
  MediaMTX HLS stays bound to localhost (S-2). Detection rules above are unchanged.
- **Cameras may relay from a Windows PC instead of the Pi** (user, 2026-11-17): `camera-relay-pc/`.
- The frame-posting `capture_agent.py` and `/api/frame/process` aren't the production path. See
  `docs/track/SYSTEM-ANALYSIS.md` §1a.

**Design and model rules (user, 2026-11-09):**
- **Figma is the design source of truth.** Use its components and design details. Build only the
  pages, or parts of pages, that Figma doesn't have, and build those in Figma's style
  (`docs/track/TRACK-RULES.md` §2b).
- **No page passes until Claude has viewed its Playwright screenshot and judged it matching** (§3).
- **All Figma layouts are bland (user, 2026-11-09):** every page is re-laid out from real online templates with new components; Figma supplies only colours, brand, fonts and content.
- **Figma is the scheme, not the ceiling (user, 2026-11-09):** any page that looks bland or generic
  (login and sign-up were named) gets rebuilt from a proven online template layout in Figma's
  colours and components (`TRACK-RULES.md` §2c).
- **Test every page against the real APIserver responses**, never mocked JSON: every data state
  and every action, end to end (§2c).
- **Train the AI on Kaggle first** (private datasets, ask before each upload). Annotation of new
  videos is Claude-assisted with a human spot-check (S4.5).
- **All classes are listed in `docs/track/CLASSES.md`.**
- **Every session ends with the continuation prompt pasted in the conversation** as one
  copy-ready code block, as well as saved to `docs/track/CONTINUE-*.md` (playbook G7b).

## Read these, in this order, at the start of every session

1. **`docs/PROGRESS.md`**: the status line, the registers, the degradation log, and the next
   concrete step. Read it in full. It is kept short on purpose (see the size rule below).
2. **`docs/track/TRACK-RULES.md`**: scope boundary, the privacy gate, the screenshot gate.
3. **The current phase file** in `docs/track/phases/` (PROGRESS names it).
4. **`memory.md`** (repo root): only the sections the phase touches (runbooks, past rulings). Do not
   read it end to end every session.

**Don't re-read the whole `docs/track/` package every session.** Read those four, then go. Read
`docs/track/SYSTEM-ANALYSIS.md` when you start a phase or touch a defect it names. Re-reading
everything fills context, which is the failure this file exists to prevent.

## Hard rules

- **The repo wins over the docs.** Every doc here, including `SYSTEM-ANALYSIS.md`, was written
  from reading code, not from running the system. Where a doc and the code disagree, flag it, fix
  the doc, then proceed. Don't work around it silently.
- **Privacy gate (P1). No real student face, name, or embedding leaves the machine.** The GitHub
  repo `Shaloh69/SafeWatch` is **public** (verified 2026-10-19 with an anonymous `ls-remote`), so
  committing something publishes it. Never commit screenshots, crops, logs, fixtures or DB dumps
  that contain a real person. Use seeded fixture students (`server/APIserver/scripts/seed-dev-data.js`)
  for every screenshot. Dataset images stay gitignored.
- **Production-data gate (P2). Never write to a live system without an explicit yes in this
  session.** That covers the production MySQL on the server PC (including the pending
  migrations), any remaining Supabase Storage deletes (`cleanup_storage.py` without `--dry-run`), the Pi services, and the host PC's pm2
  and tunnel. Say what will change and how to undo it, then wait. Approval given earlier in a
  session does not carry over to a later action.
- **Thresholds move only on measured evidence.** `SIMILARITY_THRESHOLD=0.4`,
  `POSSIBLE_MATCH_THRESHOLD=0.55`, `CONFIDENCE_THRESHOLD`, `PER_CLASS_CONFIDENCE_THRESHOLDS`,
  `PRESENCE_MIN_FRAMES`/`PPE_VIOLATION_MIN_FRAMES` and `MOTION_THRESHOLD` are uncalibrated. Change
  them only with output from `server/AIserver/scripts/calibrate_*.py` run on footage from the real
  deployment camera, and record the number that moved.
- **AIserver runs with exactly one worker.** Tracklets, presence tracks and the embeddings cache
  live in process memory (`app/main.py`). `WORKERS>1` silently splits a camera's frames across
  processes and breaks tracking. Don't scale it that way.
- **Server-side stays authoritative.** Hiding a button in the dashboard is a UX change, never an
  access control. Every role and ownership check lives in APIserver.
- **Security findings get fixed immediately and reported**, not filed as backlog.
- **Default to continuing, not reporting.** `docs/PROGRESS.md` is the running record. Interrupt
  only when the human can act: blocked, a ruling needed, a security finding, context filling, an
  irreversible action, a correction to something already reported, or a phase boundary
  (`docs/track/ENDGOAL-AND-TRACKING.md` §2.4).
- **A clean typecheck or a green test does not prove a fix.** Look at it running: the page in a browser,
  the row in the DB, the event on a socket client. Name the observation that would prove it
  *before* you look (gate G8).
- **Superseded docs get moved to `docs/predated/` and bannered, never deleted**
  (`docs/track/REPO-HYGIENE.md`).
- **Commit discipline** (`docs/specs/SAFEWATCH_AUDIT_AND_MAINTENANCE.md` §2): one logical change per
  commit, conventional prefix, a message that says what and why. Tick the phase-file box in the
  **same** commit (G9).

## Testing reality

**There are zero automated tests in the repo.** No pytest, no Jest, no Playwright suite is checked
in. Everything to date was verified by hand or by throwaway scripts. Both dashboards pass
`npx tsc --noEmit` (2026-10-19, including the uncommitted design work), and that is the only check
there is. Phase S1 builds the first real harness. Until then, treat any "done" that rests on a
clean build as unverified.

## Verification commands

| Layer | Command | What counts as proof |
|---|---|---|
| Dashboards | `npx tsc --noEmit` then `npx next build` in the app dir | Read `tsc`'s own exit status. With a pipe, use `${PIPESTATUS[0]}`, not the exit status of `tail` |
| APIserver | `node -e "require('./src/routes/<x>.js')"`, then a real request to the running server | The HTTP status and body from the live process |
| AIserver | `python -c "import ast; ast.parse(open('app/main.py').read())"`, then `/health` and a real `/api/frame/process` POST | A log line from inside the path you changed |
| Socket events | A `socket.io-client` script that connects and prints events | The event arriving with the expected payload |
| UI | Playwright screenshot at 1440×900 in **both** themes | The computed value or the rendered state, not the diff |

## Dev stack: NOTHING runs on the laptop (R-30, user 2026-11-10)

"I don't want any dev servers on my laptop, only the three PCs." The laptop keeps editing, git and ssh.
Drive everything with **`node tools/dev-hosts.mjs`** (runbook: `deploy/dev-hosts/README.md`):
- **SafeWatch server** `vf` (100.73.32.85): dev MySQL `safewatch_dev`, dev API :3001, dev media.
- **UniThrift server** `gk` (100.122.239.125): dev admin/teacher on 127.0.0.1:32000/32002, the e2e runner and
  Playwright (`dev-hosts.mjs test`).
- **UniThrift kiosk** `kiosk` (100.127.67.64): the offline worker and AIserver pytest.

gk and kiosk belong to other projects (the kiosk runs UniThrift's LIVE kiosk): nothing persistent there, stop only by
our own PIDs/ports, below-normal priority, yield on RAM first. `start.bat`, `run-all --own-api` and the laptop Docker DB
refuse to run. The laptop Bash tool is Git Bash; PowerShell is 5.1 (no `&&`); the kiosk's ssh login shell is cmd.exe.

## Size rule for the continuity files (learned from EngiRent)

EngiRent's `PROGRESS.md` grew to 11k lines and its `memory.md` to 380 KB. Reading them stopped being
cheap, which defeated their purpose. Here:
- `docs/PROGRESS.md` stays **under ~400 lines**. When a dated session entry is older than the
  current phase, move it to `docs/progress-log/YYYY-MM.md` and leave a one-line pointer.
- `memory.md` holds **durable** knowledge only (runbooks, rulings, gotchas, the *why*). Session
  narration goes in PROGRESS and then the log, not here.
