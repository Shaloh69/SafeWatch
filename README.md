# SafeWatch

A camera-based attendance and PPE (Personal Protective Equipment) compliance system for a workshop classroom. A camera
at the entrance records each scheduled class. Overnight, an offline worker turns the recording into one **walk-by
event** per student: who it was (face recognition) and whether they wore their PPE. Teachers and admins review the
results the next morning as annotated replays.

Full system reference: [`Documentation.md`](Documentation.md). This file is the short version. (Both rewritten against
the code on 2026-11-13; the earlier version described a live-view, frame-posting design that was replaced.)

---

## What it does

- Records the entrance camera **only during class windows** (start minus 30 min to the end); nothing outside a class.
- Checks PPE per person with a custom-trained YOLO26m model: eye shield, coverall (upper), coverall (lower), steel-toe
  shoes. An item it cannot see reads as UNKNOWN, never as compliant.
- Recognises enrolled students with InsightFace (SCRFD + ArcFace) from the few frames a walking student gives, and
  marks them present in that class.
- Every new face starts as **Unknown**. A teacher names it from the face preview and replay clip; from then on the
  student is recognised, and naming fills that class's attendance.
- Per-class **class lists**: the roll shows present, absent, and seen-but-not-on-the-list; CSV export includes ABSENT
  rows.
- Replays with boxes drawn over the clip in the browser; analytics, camera health, teacher requests that need admin
  approval.

---

## Architecture

```
 camera ─> Raspberry Pi (ffmpeg relay) ─Tailscale─> MediaMTX on the server PC ─> recordings (class windows, 7 days)
                                                                                   │ SMB
 server PC: MySQL · APIserver · Admin Console · Teacher Portal · proxy · cloudflared    ▼
                         ▲                                         worker PC (nights): YOLO PPE + InsightFace
                         └──────── events, clips, crops, attendance ──────────────────┘
 teachers: Cloudflare Quick Tunnel → teacher origin        admins: Tailscale → :4080
```

No GPU and no live feed: footage is processed after the class (R-14). Production runs on one Windows server PC as NSSM
services; the worker runs on a second PC at night. Details: [`Documentation.md`](Documentation.md) §2 and §6.

---

## Quickstart

There is no single-machine quickstart any more. Development runs on three PCs driven from the laptop with
`node tools/dev-hosts.mjs` ([`deploy/dev-hosts/README.md`](deploy/dev-hosts/README.md)); production is set up with the
scripts in [`deploy/server-pc/`](deploy/server-pc/README.md) and [`deploy/prod-worker/`](deploy/prod-worker/README.md).
The first real-camera test follows [`deploy/PHYSICAL-TEST.md`](deploy/PHYSICAL-TEST.md). `docs/predated/SETUP.md` and
`docs/predated/DEPLOYMENT.md` describe the old Render / pm2 / Aiven setup and are kept for history only.

---

## Tech stack

| Piece | Stack |
|---|---|
| Offline worker | Python 3.12, Ultralytics YOLO26m exported to OpenVINO, InsightFace `buffalo_l`, SORT tracking, ffmpeg |
| APIserver | Node.js, Express, Socket.IO (JWT handshake), MySQL (`mysql2`), JWT auth |
| Admin Console / Teacher Portal | Next.js 15 (App Router), React 18, Tailwind CSS 3, Recharts, `motion` |
| Database | MySQL 8.4 on the server PC |
| Media | MediaMTX v1.21.3 (RTSP ingest + class-window recording); clips and crops on the server PC's disk |
| Camera side | Raspberry Pi, ffmpeg stream copy over Tailscale |
| Hosting | Windows server PC (NSSM services), Cloudflare Quick Tunnel (teachers), Tailscale (admins, worker, Pi) |
| Training | Kaggle notebook (private dataset), [`scripts/kaggle/`](scripts/kaggle/README.md) |

---

## Credits / third-party notices

Everything below is a dependency or an explicitly-adapted piece of code, not this project's own
work — listed here per each license's own terms, and because this repository's own code is closed
(see License, below): **third-party components keep their own license terms regardless.**

- **[react-bits](https://reactbits.dev)** ([`Aurora` background component](https://github.com/DavidHDev/react-bits/blob/main/src/ts-tailwind/Backgrounds/Aurora/Aurora.tsx))
  — source adapted directly into [`client/adminConsole/src/components/Aurora.tsx`](client/adminConsole/src/components/Aurora.tsx)
  and the equivalent Teacher Portal file, with only the color palette changed. Licensed **MIT +
  Commons Clause License Condition v1.0**, Copyright (c) 2026 David Haz — not plain MIT. Commons
  Clause permits exactly this use (embedded as one UI element inside an application) but would
  restrict selling or redistributing the component standalone.
- **[Sonner](https://sonner.emilkowal.ski/)** — toast notifications, MIT, used as an installed npm
  dependency (`sonner`), not embedded code.
- **[cmdk](https://cmdk.paco.me/)** — command palette (Ctrl/Cmd+K), MIT, installed dependency.
- **[hls.js](https://github.com/video-dev/hls.js)** — HLS playback for the old Live Cameras view, Apache 2.0, still an installed dependency but unused since the live view was retired (R-14; `/live-cameras` redirects to Replays).
- **[ogl](https://github.com/oframe/ogl)** — minimal WebGL library used by the Aurora background, MIT, installed dependency.
- **[motion](https://motion.dev/)** (the successor package to Framer Motion) — page-transition
  animation, MIT, installed dependency.
- **[Kiranism/next-shadcn-dashboard-starter](https://github.com/Kiranism/next-shadcn-dashboard-starter)**
  — used as a *design reference* for the dashboard shell's sidebar/command-palette pattern, not
  forked or copied code (the shell was hand-built after the `shadcn` CLI's Tailwind v4 defaults
  proved incompatible with this project's Tailwind v3 setup). Credited for the pattern regardless.
- The [frozen-router page-transition technique](https://www.imcorfitz.com/posts/adding-framer-motion-page-transitions-to-next-js-app-router)
  ([`FrozenRouter.tsx`](client/adminConsole/src/components/FrozenRouter.tsx) in both dashboards) is
  adapted from this specific writeup rather than the more commonly-copied `template.tsx`-based
  variant, which doesn't actually work for this case (see the file's own comments and git history
  for why).

---

## License

**All rights reserved** — see [`LICENSE`](LICENSE) for the full text. This is a closed, not
open-source, project: it handles enrolled students' facial-recognition embeddings and PPE
compliance records, and (per `SAFEWATCH_AUDIT_AND_MAINTENANCE.md` §3.2) that's a deliberate choice,
not an oversight. Third-party components listed above keep their own licenses.
