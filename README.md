# SafeWatch

A camera-based attendance and PPE (Personal Protective Equipment) compliance monitoring system for
a shop/workshop-style classroom. Cameras watch the room during scheduled class sessions; every
frame is checked for both **who's present** (facial recognition) and **whether they're safe to be
there** (PPE compliance), with the results logged automatically and reviewable by teachers and
admins in real time.

Full system reference: [`Documentation.md`](Documentation.md). This file is the short version.

---

## What it does

- Runs a custom-trained YOLO26m model to check PPE compliance (helmet, eye shield, vest, suit,
  steel-toe boots) on every camera frame during a scheduled session.
- Runs InsightFace facial recognition to identify enrolled students and log attendance alongside
  their PPE status for that sighting.
- Faces that don't match anyone are flagged as "unknown" rather than discarded — a teacher reviews
  them in the Teacher Portal and names them, instantly enrolling them for recognition going forward.
- A non-compliant sighting with no class in session isn't dropped either — it's recorded as an
  unsupervised alert, since that's a *more* important safety signal, not a less important one.
- Cameras can be watched live, and attendance/compliance history is exportable as CSV.

---

## Architecture

```
                    ┌───────────────────────────────────────────────────────────┐
                    │                    Host PC                                 │
                    │  AIserver :8000 (FastAPI) · APIserver :3001 (Express)      │
                    │  Admin Console :3000 · Teacher Portal :3002 (Next.js)      │
                    │  MediaMTX :8888/8554/9997 (Docker Compose)                 │
                    │  cloudflared ──► Cloudflare Edge (public URLs)             │
                    │  tailscaled  ──► your devices (private, admin only)        │
                    └───────────────────────────────────────────────────────────┘
                                              │
                          ┌───────────────────┴──────────────┐
                          ▼                                   ▼
                    Aiven MySQL                        Supabase Storage
                                                    ┌─────────────────────────┐
                                                    │  Raspberry Pi per camera  │
                                                    │  (frame capture + RTSP    │
                                                    │   relay to MediaMTX)      │
                                                    └─────────────────────────┘
```

Everything runs on one dedicated host PC: public app traffic goes through a single Cloudflare
Tunnel (five hostnames — AIserver, APIserver, both dashboards, the media server); your own remote
administration of that PC goes over Tailscale instead, a completely separate network doing a
completely separate job. Full detail: [`Documentation.md`](Documentation.md) §2, §6, and
[`DEPLOYMENT.md`](DEPLOYMENT.md).

---

## Quickstart

The fastest path to running this locally is [`SETUP.md`](SETUP.md) — install Node.js 20+, Python
3.11+, and a MySQL instance, then follow its phase-by-phase setup (external services → database
schema → each server → each dashboard). Note that `SETUP.md`'s *deployment* sections still describe
the original Render-based hosting; for the current host-PC + Cloudflare Tunnel + Tailscale setup,
see [`DEPLOYMENT.md`](DEPLOYMENT.md) instead once you're past local setup.

---

## Tech stack

| Piece | Stack |
|---|---|
| AIserver | Python, FastAPI, Ultralytics YOLO26m, InsightFace, OpenCV |
| APIserver | Node.js, Express, Socket.IO, MySQL (`mysql2`), JWT auth |
| Admin Console / Teacher Portal | Next.js 15 (App Router), Tailwind CSS, `motion` |
| Database | MySQL (Aiven, managed) |
| File storage | Supabase Storage |
| Media server | MediaMTX (RTSP ingest → HLS + recording) |
| Camera ingestion | Raspberry Pi, OpenCV/FFmpeg |
| Hosting | Self-hosted PC, Cloudflare Tunnel (public) + Tailscale (admin) |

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
- **[hls.js](https://github.com/video-dev/hls.js)** — HLS playback for the Live Cameras view, Apache 2.0, installed dependency.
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
