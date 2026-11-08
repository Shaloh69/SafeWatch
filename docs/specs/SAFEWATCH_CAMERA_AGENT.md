# SafeWatch — RTSP Camera Agent (Raspberry Pi)

> Fourth companion doc. Covers the piece `Documentation.md` §7 correctly flagged as missing:
> nothing in the repo pulls frames off an RTSP stream and posts them to `AIserver`. That
> integration is now in scope, built as a small dedicated agent running on a Raspberry Pi at each
> camera location — **plus a second, independent pipeline for smooth live viewing and recording**,
> confirmed as a genuinely separate need from AI sampling (see section 6).

---

## 0. Physical/network setup, and the two things a camera now feeds

Camera (RTSP output) → modem/router (local network at the camera's site) → Raspberry Pi on that
same local network. From there, **two independent outbound flows**, both initiated by the Pi (it
never needs to be publicly reachable itself):

1. **AI sampling pipeline** (this doc, sections 1–5) — a low-rate sampled frame POSTed to
   `AIserver`'s `/api/frame/process` for PPE/face inference. Unaffected by anything below; the AI
   service was never meant to analyze every frame (see section 6 for why, and what "30 FPS" turned
   out to actually mean).
2. **Live view / recording pipeline** (section 6, new) — the camera's full frame rate, pushed
   continuously to a media server on the host PC, for smooth live viewing in the dashboards and
   optional recording. Reached the same way as everything else — over the internet, through the
   host PC's `cloudflared` tunnel (per `SAFEWATCH_DESIGN_AND_HOSTING.md` §4.3) — not a second
   tunnel per Pi.

Both flows read from the same RTSP source independently; most IP cameras support at least two
concurrent RTSP client connections, but confirm this against the specific camera model in use
before assuming it — a camera that only allows one RTSP session at a time changes the design (the
relay would need to be the only RTSP client, with the AI sampler reading from the relay instead of
the camera directly).

The Pi does no PPE/face processing and no video encoding decisions beyond what's described below —
all inference stays on the host PC, and the live-view pipeline is a straight relay, not a second
compute-heavy job for the Pi to run.

---

## 1. New dedicated folders: `raspi-camera-agent/` and `media-server/`

```
raspi-camera-agent/                  ← runs on each Pi
├── RASPI_SETUP.md                   ← the instructions doc (section 2 below)
├── install.sh                       ← the one-line setup script (section 3 below)
├── requirements.txt                 ← opencv-python-headless, requests, python-dotenv
├── .env.example                     ← per-camera config template
├── capture_agent.py                  ← AI-sampling loop (low rate) — sections 4–5
└── systemd/
    ├── safewatch-camera-agent@.service   ← instantiated unit for capture_agent.py, one per camera
    └── safewatch-camera-relay@.service   ← instantiated unit for the live-view relay, one per camera (section 6)

media-server/                        ← runs on the host PC, alongside AIserver/APIserver
├── docker-compose.yml               ← or equivalent for whichever process manager was chosen
├── mediamtx.yml                     ← media server config (section 6)
└── recordings/                      ← local disk storage for recorded clips, retention-managed
```

`raspi-camera-agent/` is placed at the repo root, alongside `server/`, `client/`, `scripts/`,
`cloudflare/` — its own top-level concern, not nested inside `server/` since it doesn't run on the
same machine as anything in there. `media-server/` is also root-level despite running on the host
PC, since it's a distinct service from both `AIserver` and `APIserver`, not a submodule of either.

---

## 2. `RASPI_SETUP.md` — what it needs to cover

This is the actual instructions doc the person setting up a new Pi at a new camera location reads.
Structure it as:

1. **What you need before starting:** a Raspberry Pi (3B+ or newer) with Raspberry Pi OS, network
   access to both the camera's RTSP stream and the internet (to reach `AIserver`'s public
   hostname), and the camera's RTSP URL, username, and password in hand.
2. **One-line setup** (section 3) — the actual command to run.
3. **Per-camera configuration** — after the one-line setup, what file to edit
   (`/etc/safewatch/camera-<id>.env` or similar) and what each value means: `RTSP_URL`,
   `CAMERA_ID` (must match the `cameras` table row created via the Admin Console), `AI_SERVER_URL`
   (the public `ai.your-domain.com` hostname), `INTERNAL_API_KEY` (the shared secret from fix 2.5
   in `SAFEWATCH_FUNCTIONALITY_REVAMP.md` — the agent needs this to authenticate, same as any other
   caller of `AIserver`), `FRAME_INTERVAL_SECONDS` (how often to sample and post — start at 1–2s;
   don't post every raw frame, that's not what the compliance/attendance logic needs and it's more
   load than the AI service should take per camera).
4. **Starting/stopping/checking status** for a given camera's service instances — note there are
   now two per camera: `systemctl start/stop/status safewatch-camera-agent@<camera-id>` (AI
   sampling) and `safewatch-camera-relay@<camera-id>` (live-view relay, section 6) — separate
   services, start/stop independently.
5. **Adding a second (or third...) camera on the same Pi** — copy the env template, give it a new
   camera ID, enable new instances of *both* services. No re-run of `install.sh` needed for this —
   that's exactly what the instantiated-systemd pattern in section 4 is for.
6. **Troubleshooting** — at minimum: RTSP connection refused (wrong URL/credentials, camera not on
   the network the Pi expects, or the camera rejecting a second concurrent RTSP session — see
   section 0's note on this), `AIserver` unreachable (public hostname down, `INTERNAL_API_KEY`
   mismatch → 401), the relay failing to reach the media server (section 6), and how to tail either
   service's logs (`journalctl -u safewatch-camera-agent@<camera-id> -f` or
   `safewatch-camera-relay@<camera-id> -f`).

---

## 3. One-line setup script: `install.sh`

**Goal, stated plainly since this was asked for specifically:** one command, run once on a fresh
Pi, that does everything needed for that Pi to be ready to run camera agents — not one command per
piece of setup strung together by the person doing it.

What it needs to do, in order, and idempotently (safe to run again without breaking anything):
1. Install system dependencies (`python3-venv`, `python3-pip`, `libatlas-base-dev` and whatever
   OpenCV's Pi wheel actually needs, plus **`ffmpeg`** for the relay service in section 6 — verify
   current requirements rather than assuming, these drift across Raspberry Pi OS releases).
2. Create a Python virtual environment and `pip install -r requirements.txt` into it.
3. Copy `.env.example` to a config location the systemd units read from (e.g.
   `/etc/safewatch/camera-agent.env.example`) if it doesn't already exist there — never overwrite
   an existing per-camera config on a re-run.
4. Install **both** instantiated systemd units (`safewatch-camera-agent@.service` and
   `safewatch-camera-relay@.service`) to `/etc/systemd/system/`, `systemctl daemon-reload`.
5. Print next steps: where to put the actual per-camera env file, and the exact
   `systemctl enable --now` commands for both services for the first camera.

**The one-line invocation itself:**
```bash
sudo bash raspi-camera-agent/install.sh
```
(or, if the repo is meant to be cloned fresh onto each new Pi rather than already present, a
curl-pipe form reading straight from the repo — decide based on whether the Pi will have the whole
SafeWatch repo cloned onto it or just this one folder, and document whichever is actually true
rather than assuming.)

### Why an instantiated systemd unit, specifically
`safewatch-camera-agent@.service` (the `@` makes it instantiated) means **one install, N
cameras** — each camera gets started as `safewatch-camera-agent@<camera-id>`, each instance reading
its own `/etc/safewatch/camera-<camera-id>.env`, all sharing the one service definition installed
by `install.sh`. This is what actually satisfies "one-line for all the setups": adding a camera is
a new env file plus `systemctl enable --now ...@<new-id>`, not a second run of the installer.

---

## 4. `capture_agent.py` — behavior requirements

- Connect to the RTSP stream (`cv2.VideoCapture` or an `ffmpeg`-backed reader — pick based on which
  handles reconnection more gracefully in practice, verify rather than assume), sample a frame
  every `FRAME_INTERVAL_SECONDS`, POST it as multipart form data to
  `{AI_SERVER_URL}/api/frame/process` with `camera_id` and the `INTERNAL_API_KEY` header from fix
  2.5.
- **Reconnect on RTSP drop** with backoff — a modem hiccup or camera reboot shouldn't kill the
  whole service; log the disconnect, retry on an increasing interval, resume sampling once
  reconnected.
- **Don't crash on a single failed POST** (network blip to `AIserver`) — log it, keep sampling, try
  the next frame on schedule rather than exiting.
- Structured logging (timestamp, camera ID, event) to stdout so `journalctl` captures it cleanly.

---

## 5. Verify (AI sampling pipeline)

- Fresh Raspberry Pi OS install → `sudo bash raspi-camera-agent/install.sh` → one camera's env file
  filled in → `systemctl enable --now safewatch-camera-agent@<id>` → confirm frames actually arrive
  at `AIserver` (check its logs, or the corresponding `attendance_logs`/`unknown_detections` rows).
- Unplug/reconnect the camera (or kill the RTSP stream briefly) and confirm the agent reconnects on
  its own without needing a manual `systemctl restart`.
- Add a second camera on the same Pi using only a new env file + `systemctl enable --now
  ...@<second-id>` — confirm no second run of `install.sh` was needed.
- Kill `AIserver` briefly and confirm the agent survives (keeps retrying) rather than crashing.

---

## 6. Live view & recording — the 30 FPS pipeline (separate from AI sampling)

Confirmed need: a smooth, full-frame-rate live preview per camera in the dashboards, plus
recording — genuinely separate from the AI sampling rate in sections 1–5, which stays low
(1–2s intervals) since that's all the compliance/attendance logic needs and all the AI service can
realistically sustain per camera on typical hardware.

### 6.1 Architecture
- **On the Pi:** a lightweight `ffmpeg` relay (no Python, no decoding/re-encoding logic needed if
  the camera's native codec is already browser/media-server-friendly — use `-c copy` to avoid
  burning CPU on the Pi transcoding) pushes the RTSP stream continuously to the host PC:
  ```
  ffmpeg -rtsp_transport tcp -i {RTSP_URL} -c copy -f rtsp rtsp://{MEDIA_SERVER_HOST}:8554/{CAMERA_ID}
  ```
  (exact protocol/port depends on the media server chosen below — RTSP-over-RTSP push, RTMP, or
  SRT are all reasonable; pick whichever the chosen media server ingests most reliably through a
  Cloudflare Tunnel, and verify rather than assume, since tunneling non-HTTP protocols has its own
  constraints — see 6.3.)
- **On the host PC:** a media server ingests each Pi's pushed stream and re-serves it as
  browser-playable HLS (and/or WebRTC for lower latency) plus handles recording. **MediaMTX**
  (single static Go binary, actively maintained, supports RTSP/RTMP/SRT ingest and
  HLS/WebRTC/RTSP output plus built-in recording-to-disk with retention settings) is the pragmatic
  choice — no need to hand-roll an HLS segmenter or a separate recording pipeline.
- **Dashboards:** a new "Live Cameras" view in both apps — a `<video>` element per camera playing
  the HLS stream (via `hls.js`) or an embedded WebRTC player, pulling from the media server's
  public hostname through the same Cloudflare Tunnel as everything else.

### 6.2 Recording and retention
- Enable MediaMTX's per-path recording, writing segmented clips to `media-server/recordings/` on
  the host PC's local disk — not Supabase Storage, which is sized for occasional clips/thumbnails,
  not continuous multi-camera video.
- **Decide explicitly, don't default silently:** record continuously (24/7) or only during active
  scheduled sessions (matching how attendance logging is already schedule-scoped)? Continuous
  recording grows storage fast across multiple cameras; schedule-scoped recording is smaller and
  matches the rest of the system's "session-based" design, but means there's no footage outside
  class time. Flag this choice for confirmation.
- Set a retention window (MediaMTX supports auto-deleting recordings past a configured age) — pick
  a number of days that fits available local disk space, and monitor actual usage once running
  rather than guessing once and forgetting about it.

### 6.3 Tunneling non-HTTP protocols — verify before committing
Cloudflare Tunnel handles HTTP/HTTPS/WebSocket cleanly; RTSP/RTMP/SRT ingest from the Pi into the
host PC's media server may need `cloudflared`'s TCP tunneling support specifically (not just the
HTTP ingress rules already used for the other services) — confirm current `cloudflared` TCP-tunnel
support and configuration before building around a specific protocol choice, since this is exactly
the kind of "APIs move, verify current docs" situation the other docs already flag generally.

### 6.4 Verify (in addition to section 5's checks)
- A camera's live feed plays smoothly in both dashboards' "Live Cameras" view from a device outside
  the local network.
- Recording produces retrievable clips, and a clip older than the retention window is actually
  deleted, not just marked as expired.
- Confirm the camera actually tolerates two concurrent RTSP readers (the AI sampler and the relay)
  without dropping either — if it doesn't, restructure so the relay is the only RTSP client and the
  AI sampler reads from the media server's re-served RTSP output instead of the camera directly.

---

## 7. Ground rules

- This runs on different machines (the Pis, and the host PC's `media-server/`) from the rest of
  the app — don't let Pi-side or media-server dependencies leak into `server/`'s or the frontends'
  `requirements.txt`/`package.json`.
- The `INTERNAL_API_KEY` `capture_agent.py` uses is the same shared secret from fix 2.5 — don't
  invent a second auth mechanism for camera agents specifically. The live-view relay (section 6)
  is a separate concern and doesn't need this key at all if the media server has its own auth (or
  none, if it's only reachable via the same tunnel and that's judged acceptable — decide and note
  it rather than leaving it unstated).
- Update `README.md`'s architecture diagram and `Documentation.md` once this is built — both
  currently show camera ingestion as external/missing, and neither yet reflects the live-view/
  recording pipeline either.