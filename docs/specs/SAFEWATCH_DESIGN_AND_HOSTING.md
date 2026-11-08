# SafeWatch — Design System & Hosting Revamp (v2 — redo)

> Companion to `SAFEWATCH_FUNCTIONALITY_REVAMP.md` (bugs/gaps) and `Documentation.md` (system
> reference). This doc covers two things you asked for together: (1) a full visual/UX redo of both
> Next.js dashboards — login, shell, toasts, loading states, page transitions, an animated
> background — grounded in real, current GitHub templates rather than built from scratch; and
> (2) hosting on a separate dedicated PC: the free Cloudflare Tunnel (already in use for `AIserver`)
> extended to cover every service for public access, plus Tailscale for your own remote
> administration of that PC (`git pull`, logs, terminal) — two separate networks, two separate jobs.
>
> **v2 note:** the first pass shipped generic default styling — unstyled white cards on a dark
> sidebar, flat Tailwind utility colors, plain gray skeleton bars, no animation, a debug badge left
> visible, an unimplemented form field. **`DESIGN.md` is now the canonical, enforced ruleset** —
> short, prescriptive, with a banned-defaults list — read it alongside this doc; this doc explains
> the *why*, `DESIGN.md` is what actually gets enforced screen by screen.
>
> **Sequencing:** do this after (or on a separate branch from) the functionality fixes in the other
> doc — a prettier UI on top of the attendance-dedup and real-time-event bugs just makes broken
> behavior look more polished. If you want both in parallel, at minimum land section 1 (real-time
> events) from the functionality doc first, since the new UI's live-update polish (toasts on
> `attendance:marked`, live unknown-face cards) depends on those events actually firing.

---

## 1. Design direction

**See `DESIGN.md` for the enforced tokens and aesthetic direction — this section is the rationale,
not the source of truth anymore.** Industrial safety console aesthetic, near-black dark-mode canvas
(plus a light mode — both fully specified in `DESIGN.md`). Admin Console and Teacher Portal each
get their own accent hue and a small set of named traits (orange + blueprint-grid texture +
sharper corners for Admin; teal + soft radial wash + rounder corners for Teacher) rather than
sharing one identical skin — but status colors (compliant/violation/pending) are identical across
both, always, since that's safety information, not brand expression. Full spec in `DESIGN.md`.

Two dashboards, two moods, same design system:
- **Admin Console** — denser, data/table-heavy, calmer motion. This is a back-office tool used in
  short focused sessions (set up a schedule, add a camera).
- **Teacher Portal** — lighter chrome, more prominent live-alert surface (unknown-face queue,
  today's schedule), because this is the app open in the background *during* a class session,
  glanced at rather than stared at.

---

## 2. Reference templates — what to actually fork/borrow from, and why

Picked for being current, actively maintained, and license-compatible (MIT/permissive), not
generic "best of" lists:

### Dashboard shell (Admin Console base)
**`Kiranism/next-shadcn-dashboard-starter`** — Next.js App Router + shadcn/ui + Tailwind, ~6k
stars, actively maintained. Ships a collapsible sidebar, command palette (Cmd+K), data tables with
sort/filter, and auth page scaffolding — this is the closest match to what the Admin Console
already half-has (sidebar nav, tables, auth) and matches the existing Next.js/Tailwind stack
exactly, so it's a genuine base to build from rather than a rewrite. Swap its Clerk auth wiring for
the existing JWT/cookie auth already working in both apps — don't adopt Clerk, that's a bigger
change than this pass needs.

Alternative if you want to see the component patterns without adopting Clerk at all:
**`satnaing/shadcn-admin`** (~12k stars, most-forked shadcn admin on GitHub) — same three-panel
sidebar/table/command-search pattern, but built on Vite + TanStack Router rather than Next.js, so
treat it as a reference for the *look* (spacing, sidebar collapse behavior, empty states) rather
than something to fork directly into a Next.js App Router codebase.

### Animated / "3D-feeling" background
Two real options, pick based on how literal "3D" needs to be:
- **`DavidHDev/react-bits`** (~24k stars, #2 in JS Rising Stars 2025) — framework-agnostic
  animated component library, installed per-component via its own CLI or the shadcn CLI
  (`npx shadcn@latest add "https://reactbits.dev/r/..."`). Its `Aurora` and background components
  give a moving, layered, depth-suggesting background without a real WebGL scene — smaller bundle,
  built-in `prefers-reduced-motion` handling, and it doesn't lock you into Framer Motion as a
  dependency. **This is the pragmatic pick** for a login/dashboard background — genuinely 3D-*looking*
  without the render-loop performance cost of a live scene on a page that's mostly forms and tables.
- **A real Three.js/`@react-three/fiber` scene** if you want actual 3D (camera, depth, parallax on
  mouse move) rather than a 2D animation that reads as 3D. Reference
  `sugaith/react-three-fiber-shader-galaxy` for a working particle-shader scene, or the Codrops
  "shader background effect with React Three Fiber" tutorial for a from-scratch approach with a
  mouse-reactive gradient. This costs more (bundle size, a render loop running continuously behind
  a login form) for a payoff that's mostly aesthetic on a utility dashboard — recommend this only
  for the **login screen specifically**, not persisted across every authenticated dashboard page,
  and gate it behind `prefers-reduced-motion` same as everything else.

Recommendation: react-bits `Aurora` (or `StarField`) behind the login screen and the empty/loading
states; skip a live 3D scene inside the authenticated dashboard shell entirely — a real Three.js
canvas competing for GPU/CPU with the live PPE/attendance polling in the background is the kind of
thing that looks great in a demo and then eats battery/CPU in daily use.

### Toasts
Swap `react-hot-toast` (currently used in both apps per `Documentation.md` §4.4/4.5) for
**Sonner** — it's shadcn/ui's own default toast component, has built-in stacking/swipe-dismiss
animation, and is the toast library most of the dashboard templates above already assume, so
adopting it now avoids fighting two different toast systems if you later pull in components from
those templates.

### Page transitions
Next.js App Router still has no built-in page-transition support as of this writing — every
current guide converges on the same pattern: Framer Motion (now published as the `motion` package)
`AnimatePresence` wrapping a `template.tsx`, with a "frozen router" wrapper so the router context
doesn't force an abrupt unmount mid-animation. Use that pattern rather than reinventing it; a
lighter alternative if full exit animations aren't worth the complexity is `next-view-transitions`,
a thin wrapper around the browser View Transitions API — simpler, less flexible, no JS animation
library needed.

---

## 3. Component-by-component plan

### 3.1 Login screens (both apps)
- Full-bleed animated background (react-bits `Aurora`, safety-orange tinted rather than the
  library's default palette) behind a centered, glassmorphic card — matches the "dark canvas,
  everything moves subtly" aesthetic these libraries are built for, without copying a SaaS
  landing-page look wholesale.
- Form states: idle → submitting (button spinner, fields disabled, no full-page blocking spinner)
  → error (inline field-level message, not just a toast) → success (brief success state, then the
  page-transition pattern from 2 carries into the dashboard rather than a hard reload).
- Respect `prefers-reduced-motion` on the background from the start, not as an afterthought.

### 3.2 Dashboard shell (both apps)
- Adopt the sidebar/command-palette/table pattern from the `Kiranism` starter, restyled to the
  palette in section 1.
- Collapsible sidebar, persistent across the page-transition wrapper so it doesn't flicker/remount
  on navigation — this is exactly what the "frozen router" pattern in 2 is for.

### 3.3 Toast system (Sonner)
- Success/info: auto-dismiss after a few seconds, non-blocking, stackable.
- Errors and **PPE compliance warnings**: require explicit dismissal or a longer auto-dismiss — a
  flagged violation shouldn't vanish before a teacher reads it (carry this rule over from the
  original toast guidance already established for this kind of system).
- Once section 1 of the functionality doc lands (`unknown:detected`/`attendance:marked` actually
  firing), wire a toast to each: "New unrecognized face on Camera 2" / "Attendance marked: [name]"
  — this is the payoff for fixing that bug, and it's the single most visible improvement a teacher
  will notice.

### 3.4 Loading states
- Skeleton components (shadcn's `Skeleton`, or the equivalent from the dashboard starter) for
  tables and cards — not a full-page spinner for anything that isn't a full page navigation.
- A full-page loading state only for: initial app load, and the login → dashboard transition.
  Use the same background treatment as the login screen so the two don't feel like different apps.

### 3.5 Page transitions
- `template.tsx` + `AnimatePresence` + frozen-router pattern (section 2) for route changes within
  each app.
- Keep transitions short (150–250ms) and consistent in direction/easing across both apps — this is
  a utility tool used many times a day, not a marketing site; the goal is "feels considered," not
  "feels cinematic."

### 3.6 Live Cameras (new surface, per `SAFEWATCH_CAMERA_AGENT.md` §6)
- A dedicated view in both apps listing each camera as a tile — `<video>` + `hls.js` (or a WebRTC
  player) pulling from `media.your-domain.com`, one tile per camera, grid layout that collapses to
  a single column on the laptop/tablet breakpoints per the responsive-layout tiers already
  established for this system.
- Loading state per tile while the stream connects (skeleton, not the full-page loader from 3.4).
- If a camera's relay is down, show that tile's state as "offline" rather than a broken video
  element — this is a status the tile can know directly (stream fails to load) without needing a
  separate healthcheck call.

### 3.7 Detection thumbnail (shared component, per `SAFEWATCH_MODEL_TRAINING.md` §C1b)
- One shared component, not three separate implementations — used in the attendance sheet
  (face-crop only, small, inline), the unknown-face review queue (face crop + person crop side by
  side), and the "possible match" confidence tier (same two-crop treatment as unknowns).
- Click/tap to enlarge either crop — a small inline thumbnail is enough for a quick glance, but
  reviewing an unknown or possible-match case benefits from seeing it larger.
- Graceful placeholder (not a broken-image icon) if a crop failed to generate or hasn't loaded yet
  — same skeleton-first principle as everything else in this section.

### 3.8 Light/dark mode toggle
- A single toggle (sidebar or top bar), persisted per-user (localStorage is fine — this is a UI
  preference, not app data). System-preference-aware default (`prefers-color-scheme`) on first
  visit, explicit toggle overrides it afterward.
- Both palettes fully specified in `DESIGN.md` — components reference token *names*
  (`var(--accent)`), never a mode-specific literal value, so the toggle is one attribute swap on
  the root element, not two parallel component trees to maintain.
- The animated background (Aurora/StarField, section 2) needs its own light-mode treatment, not
  just an inverted dark one — a bright aurora on a white canvas reads very differently than on
  black; check it actually looks intentional in both modes, not just "technically renders."

### 3.9 Dashboard Home — redesigned to be informative, not four flat buttons
The current dashboard (per the screenshots that prompted this redo) is four solid-color buttons
and a "no schedules today" line — it tells you almost nothing. Redesigned as an actual overview,
built from data the system already has:
- **Live camera strip** — small live thumbnails (reuse the Live Cameras HLS feed, section 3.6, at
  a reduced tile size) across the top, not just a nav link to a separate page. This is the single
  biggest missed opportunity in the current version — the system has live camera feeds and the
  dashboard doesn't show them.
- **Today's schedule**, actually populated (the current screen just says "no schedules for today"
  with no visual weight — style it as a real timeline/list, not a bare sentence).
- **Recent unknown detections needing review** — a compact strip of the detection-thumbnail
  component (3.7), not a separate page you have to navigate to before knowing anything's pending.
- **Attendance summary at a glance** — present/absent counts for the current or most recent
  session, using the status color tokens from `DESIGN.md`.
- Admin Console's version of this page is denser (more of each section visible at once); Teacher
  Portal's is lighter, per the two-moods split in section 1.

### 3.10 New pages worth adding — full specs, not just names

**Analytics/Reports** (Admin Console primarily, read-only view in Teacher Portal for their own
classes)
- Filters: date range, class/schedule, student, PPE category — persisted in the URL so a filtered
  view is shareable/bookmarkable, not lost on refresh.
- Compliance trend chart — line chart, one line per PPE category, compliant % over time
  (`recharts`, already available). Uses the shared status colors from `DESIGN.md`, never a
  different palette for the same semantic meaning.
- Attendance trend chart — same treatment, present/absent % over time.
- A per-category breakdown bar chart (which PPE items get flagged most) — this is the number that
  actually tells you where to focus, not just an overall compliance %.
- Export button (CSV at minimum; PDF if the existing PDF-export patterns from other parts of the
  system are easy to reuse).

**Camera health**
- A table, one row per camera: name, status (online/offline — live, not cached), last-frame-
  received timestamp, rough uptime %, which schedule (if any) is currently active on it.
- Row click → that camera's own detail view: the Live Cameras tile (3.6) plus a short recent-frame
  history and the `cloudflared`/RTSP-relay tunnel status from `CAMERA_AGENT.md` §6.3 — this is the
  one place that tunnel health actually needs to be visible to a human, not just checked once during
  setup.
- An "offline > N minutes" state gets a visibly different treatment (status-violation color) from
  merely "currently between frames" — don't let a normal gap between sampled frames look the same
  as a genuinely dead camera.

**Student profile**
- Header: name, current enrollment reference photos (`MODEL_TRAINING.md` Part C — the multi-photo
  set), a re-enroll action.
- Attendance history — a real table (date, schedule/class, present/absent, entry time), not a
  summary sentence.
- PPE compliance history — per category, over time, with the detection-thumbnail component (3.7)
  on any flagged violation so a click shows the actual frame it was flagged from.
- A manual "mark present" action available here too (same one built in the model-training track's
  Teacher Portal work), for correcting this specific student's record without leaving their page.

**Activity/notifications feed**
- Chronological, filterable by event type (enrollment, violation, camera offline/online, schedule
  created/edited, unknown face detected/resolved).
- Distinct from `AUDIT_LOG.md` — that's a developer/maintenance record; this is what a teacher or
  admin actually wants to glance at ("what happened today").
- Each entry that has an associated detection gets the thumbnail component inline, same as
  everywhere else it's used — don't build a text-only version here when the component already
  exists.

**Settings**
- Theme toggle (3.8).
- Read-only display of similarity/confidence thresholds and the retention policy once those
  decisions are made (`SAFEWATCH_CONTINUATION.md` §3b) — admin-editable only if there's a real need
  for that; don't default to making safety-relevant thresholds casually editable from the UI
  without thinking through who should be able to change them.

### 3.11 Schedules — from a flat list to a real data table + drill-down detail page
The current Schedules page (per the screenshots that prompted the design redo) shows a creation
form and then a bare list of skeleton rows with no visible data once loaded — not an informative
view. Rebuilt as:

- **The list becomes a real data table** — sortable, filterable columns: class name, teacher,
  date, time range, assigned cameras, status (upcoming / active / completed), and — for completed
  schedules — a compact attendance summary (e.g. "18/20 present"). Search by class name or teacher.
  Filter by date range, camera, or status.
- **Every row is clickable, navigating to that schedule's own dedicated detail page** — don't try
  to cram everything into the list view itself. The detail page shows: full schedule metadata,
  the complete attendance list for that specific session (reusing the attendance-sheet component
  with thumbnails, 3.7), and a PPE compliance summary scoped to just that schedule (violations
  flagged, broken down by category, each with its detection thumbnail).
- **This list-table-then-detail-page pattern is reusable, not one-off** — apply the same shape
  (real data table, click a row, dedicated detail page) to Students, Cameras, and Teachers where
  it isn't already built that way, for consistency across the app rather than Schedules being the
  only page that works this way.

---

## 4. Hosting: separate host PC, two separate networks for two separate jobs

Confirmed setup: the app runs on its own dedicated PC (not the machine you develop from). Two
distinct access paths, doing two distinct jobs — don't conflate them:

- **Public app URLs → free Cloudflare Tunnel.** Anyone using the Admin Console, Teacher Portal, or
  posting a frame to `AIserver` goes through `cloudflared`, same free mechanism already in place.
- **Your own remote administration of the host PC → Tailscale.** `git pull`, `git init`, tailing
  logs, restarting a service, anything you'd otherwise need to be sitting at that machine (or
  port-forwarding SSH publicly) for. Tailscale gets you a private terminal/SSH path into that PC
  from wherever you are, without touching the public-facing Cloudflare setup at all.

These don't overlap and don't need to be reconciled with each other — one is how the product is
reached, the other is how you reach the machine it runs on.

### 4.1 What changes and what doesn't
- **AIserver:** unchanged — still on the host PC, still behind the tunnel, since camera ingestion
  (`POST /api/frame/process`, per `SETUP.md`) may come from devices outside the local network.
- **APIserver + both Next.js apps:** move off Render onto the same host PC. Each gets its own
  hostname through the same `cloudflared` tunnel rather than a `*.onrender.com` URL.
- **MySQL:** decide explicitly — keep Aiven (no change to `db.js`/`db.py` connection code, managed
  backups) or move to local MySQL/MariaDB on the host PC. Recommend keeping Aiven unless fully
  self-owning the DB is a hard requirement.
- **Supabase Storage:** same call — keep it unless going fully offline is a requirement.

### 4.2 Tailscale — remote administration of the host PC
Install Tailscale on the host PC and on whichever device(s) you'll manage it from (laptop, phone).
Once both are on the same tailnet:
- **Tailscale SSH** — enable it (`tailscale up --ssh` on the host, plus an ACL grant if the tailnet
  has custom ACLs) and you get key-managed SSH into the host PC from any other device on the
  tailnet, addressed by its MagicDNS name — no public SSH port, no separate key management to
  maintain yourself.
- From that SSH session: `git pull`/`git init` in the repo directory, `docker compose logs -f` or
  `pm2 logs` (whichever process manager you land on in 4.4) to watch live logs, restart individual
  services, edit `.env` files — anything you'd do sitting at the machine.
- This is entirely separate from the `cloudflared` config in 4.3 below — Tailscale never needs to
  touch `config.yml` or the public hostnames, and the reverse is also true. If you also want to
  glance at the dashboards themselves from a device that's already on the tailnet without going
  through the public URL, that works too (they're just services on that PC), but it's a convenience,
  not a requirement — the public Cloudflare URLs remain the primary access path for actual use.

### 4.3 Cloudflare Tunnel specifics — one tunnel, multiple hostnames
`cloudflared`'s config (`cloudflare/config.yml`, already in the repo) supports multiple `ingress`
entries in one tunnel — this is the mechanism to use, not four separate tunnels:

```yaml
tunnel: <existing-tunnel-id>
credentials-file: <existing path>

ingress:
  - hostname: ai.your-domain.com
    service: http://localhost:8000
  - hostname: api.your-domain.com
    service: http://localhost:3001
  - hostname: admin.your-domain.com
    service: http://localhost:3000
  - hostname: teacher.your-domain.com
    service: http://localhost:3002
  - hostname: media.your-domain.com
    service: http://localhost:8888   # MediaMTX HLS/API port — see SAFEWATCH_CAMERA_AGENT.md §6
  - service: http_status:404
```

This needs a domain already added to a (free) Cloudflare account, same as the existing `ai.your-
domain.com` setup — add four more DNS records with `cloudflared tunnel route dns <tunnel>
<hostname>` per new hostname, same as the one already documented in `SETUP.md`. No paid Cloudflare
plan is required for any of this — Tunnel, unlimited free hostnames under one zone, and DNS are
all on Cloudflare's free tier. Note the `media.your-domain.com` entry only covers HLS/API traffic
over HTTP — the RTSP/RTMP/SRT *ingest* from each Pi into MediaMTX is a separate, non-HTTP protocol
concern, covered in `SAFEWATCH_CAMERA_AGENT.md` §6.3 rather than here.

If there's no domain to attach yet, the fallback is `cloudflared tunnel --url http://localhost:
<port>` per service (temporary `*.trycloudflare.com` URLs, still free) — workable for testing, but
the URLs rotate on every restart, so the named-tunnel-plus-domain approach above is the better
target for anything used day to day.

**Public-exposure note, stated plainly and not revisited further since this is a confirmed
choice:** all five services being reachable over the public internet via free Cloudflare Tunnel
means the `AIserver` auth fix (2.5 in the functionality doc — shared-secret header on every
`AIserver` route) matters at full strength, not reduced. Tailscale doesn't change this either way —
it's a completely separate network path used only by you, for the host machine, not the app.

### 4.4 Process management on the host PC
Running five services on one machine needs a supervisor, not terminal windows left open:
- **Docker Compose** — one `docker-compose.yml`, one `docker compose up -d`, restart policies
  handle crashes/reboots. Run `cloudflared` as its own container or as the existing local service
  alongside the others. `media-server/`'s MediaMTX fits naturally here too — it ships an official
  Docker image, so it's one more service in the same compose file rather than a separate setup.
- **`pm2`** for `APIserver` + both Next.js apps if not containerizing — handles restarts, log
  rotation, start-on-boot. Keep the Python `AIserver` on its existing `start.bat`/service pattern,
  and run MediaMTX as its own systemd service if not using Docker for it either.
- Either way, `render.yaml` is no longer the deployment target — its `sync: false` env-var
  structure doesn't map onto a single local `.env` per service. Write a short new deployment doc
  for the host-PC + Cloudflare Tunnel + Tailscale setup rather than trying to adapt `render.yaml`.

**Verify:** after migration, confirm (a) all five public hostnames resolve and serve the right
service from a device outside the local network (a phone on mobile data is a good test), (b) the
tunnel survives a host reboot without manual restart, and (c) you can `tailscale ssh` into the host
from a second device and successfully run `git pull` and tail a live log — the three things you
specifically asked to be able to do remotely.

---

## 5. Build order

1. Confirm section 1 of the functionality doc (real-time events) is fixed and verified — the
   toast payoff in 3.3 depends on it.
2. Design tokens + Sonner swap + skeleton loading states (lowest-risk, most visible improvement
   first).
3. Login screen redo (background + form states) for both apps.
4. Dashboard shell restyle (sidebar/command palette pattern) for both apps.
5. Page transitions last — they touch routing in every page, so do them once the shell and pages
   underneath are otherwise stable, not while pages are still being restructured.
6. Hosting migration (section 4) can happen in parallel with 2–5 since it doesn't touch application
   code — sequence it whenever convenient, but verify it independently per 4.3's Verify step before
   assuming both are done together.

---

## 6. Ground rules

- This is a visual/UX and hosting pass — don't re-touch the bug fixes from the functionality doc
  except where 3.3 explicitly wires a toast to a now-fixed event.
- Confirm the proposed color direction (section 1) before wiring it through every component — it's
  a starting proposal, not an existing brand asset to preserve.
- Keep the live 3D scene (if used at all) confined to the login screen, gated behind
  `prefers-reduced-motion`, and don't let it run inside the authenticated dashboard shell.
- Every migration/behavior change gets its own verify step actually run, same discipline as the
  functionality doc.