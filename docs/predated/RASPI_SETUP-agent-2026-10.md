> **SUPERSEDED, 2026-11-11.** Describes the retired frame-posting AI agent (`capture_agent.py`). Under R-14 the Pi only
> relays RTSP to the server PC's MediaMTX; see [`raspi-camera-agent/RASPI_SETUP.md`](../../raspi-camera-agent/RASPI_SETUP.md).

# SafeWatch — Raspberry Pi Camera Agent Setup

This is the setup guide for the piece that sits at each camera location: a
Raspberry Pi that reads the camera's RTSP stream and feeds two independent
things (`SAFEWATCH_CAMERA_AGENT.md` §0):

1. **AI sampling** (`capture_agent.py`) — a low-rate sampled frame POSTed to
   `AIserver` for PPE/attendance checking. No AI inference runs on the Pi;
   all of that stays on the host PC (`server/AIserver`).
2. **Live view / recording** (`relay.sh`) — the camera's full frame rate,
   pushed continuously to `media-server/` (MediaMTX) on the host PC, for
   smooth live viewing in the dashboards and schedule-scoped recording.

Both read from the same RTSP source independently and run as separate
systemd services — one camera means two service instances on this Pi.

---

## 1. What you need before starting

- A Raspberry Pi, 3B+ or newer, running Raspberry Pi OS (Bookworm or newer —
  these instructions are verified against that; adjust package names per
  step 3 below if you're on an older release).
- Network access from the Pi to **both**: the camera's RTSP stream (usually
  the same local network) and the public internet (to reach `AIserver`'s
  public hostname through the Cloudflare Tunnel).
- The camera's RTSP URL, username, and password in hand.
- The `INTERNAL_API_KEY` value from fix 2.5
  (`SAFEWATCH_FUNCTIONALITY_REVAMP.md` §2.5) — the same shared secret
  `AIserver` and `APIserver` already use. Ask whoever set up the host PC for
  this if you don't have it; this agent doesn't work without it (every
  `AIserver` request needs it or gets a 401).
- The camera's row already created in the `cameras` table via the Admin
  Console's **Cameras** page, so you know its `id` — that id is what this
  Pi's config needs to send as `camera_id`.
- **Tailscale installed on this Pi**, joined to the same tailnet as the host
  PC, for the live-view relay (§6.3's decision — not the Cloudflare Tunnel,
  which only carries the AI-sampling HTTP traffic):
  ```bash
  curl -fsSL https://tailscale.com/install.sh | sh
  sudo tailscale up
  ```
  Confirm you can reach the host PC's Tailscale IP from the Pi
  (`tailscale ping <host-pc>`) before continuing — the relay service will
  fail to start meaningfully without this.

---

## 2. Clone the repo

The whole SafeWatch repo is cloned onto the Pi (not just this folder) — the
systemd unit this installs hardcodes `/opt/safewatch/raspi-camera-agent` as
its working directory and Python path, so this exact location matters:

```bash
sudo mkdir -p /opt/safewatch
sudo chown "$(whoami)":"$(whoami)" /opt/safewatch
git clone https://github.com/Shaloh69/SafeWatch.git /opt/safewatch
```

---

## 3. One-line setup

```bash
sudo bash /opt/safewatch/raspi-camera-agent/install.sh
```

This installs system dependencies (`python3-venv`, OpenCV's build deps,
`ffmpeg` — the latter is for the live-view relay in §6, installed now so a
later `install.sh` re-run isn't needed just to add it), creates a Python
virtualenv and installs `requirements.txt` into it, scaffolds
`/etc/safewatch/`, and installs every systemd unit currently in this
folder's `systemd/` directory. It's idempotent — re-running it after a
`git pull` is safe and won't touch an existing per-camera config file.

If a package name in step 1 of `install.sh` fails to resolve, that's a real
possibility worth checking rather than assuming the script is wrong —
Raspberry Pi OS package names for OpenCV's build dependencies have drifted
across releases before. Check what the current release actually calls it
and adjust.

---

## 4. Per-camera configuration

After `install.sh` finishes, it leaves a template at
`/etc/safewatch/camera-agent.env.example`. For each camera on this Pi, copy
it to `/etc/safewatch/camera-<id>.env` (the `<id>` must match both the
`cameras` table row and the systemd instance name you'll start in step 5)
and fill in:

| Variable | Meaning |
|---|---|
| `CAMERA_ID` | Must match the camera's `id` in the `cameras` table (Admin Console → Cameras). |
| `RTSP_URL` | Full RTSP URL, credentials included if the camera needs them — e.g. `rtsp://user:pass@192.168.1.50:554/stream1`. |
| `AI_SERVER_URL` | `AIserver`'s public hostname (e.g. `https://ai.your-domain.com`) — through the Cloudflare Tunnel, never `localhost`, since this Pi isn't on the host PC. |
| `INTERNAL_API_KEY` | The shared secret from fix 2.5. Same value as `AIserver`'s and `APIserver`'s. A wrong value here is a 401 on every request. |
| `FRAME_INTERVAL_SECONDS` | How often to sample and POST a frame. Start at 1–2s — this is not meant to process every raw frame, and it's more load per camera than `AIserver` should take. See `SAFEWATCH_FUNCTIONALITY_REVAMP.md` §2.9: once you know how many cameras are actually running concurrently, measure `AIserver`'s real sustained throughput and set this with that number in mind, not a value picked in isolation. |
| `MEDIA_SERVER_HOST` | The host PC's Tailscale IP or MagicDNS name — used by the live-view relay, not `capture_agent.py`. |
| `MEDIA_SERVER_PORT` | MediaMTX's RTSP port, default `8554`. Only set this if it was changed on the host. |

---

## 5. Starting, stopping, and checking status

Two independent systemd services per camera — start/stop each on its own:

```bash
# AI sampling
sudo systemctl enable --now safewatch-camera-agent@<id>
sudo systemctl status safewatch-camera-agent@<id>
sudo systemctl stop safewatch-camera-agent@<id>
sudo journalctl -u safewatch-camera-agent@<id> -f

# Live-view relay
sudo systemctl enable --now safewatch-camera-relay@<id>
sudo systemctl status safewatch-camera-relay@<id>
sudo systemctl stop safewatch-camera-relay@<id>
sudo journalctl -u safewatch-camera-relay@<id> -f
```

Replace `<id>` with the camera id used in that camera's env filename and
`CAMERA_ID` value. One can be running without the other — e.g. stopping the
relay to save bandwidth doesn't affect attendance/PPE logging.

---

## 6. Adding a second (or third…) camera on the same Pi

No second run of `install.sh` — that's exactly what the instantiated
(`@`) systemd units are for. Just:

```bash
sudo cp /etc/safewatch/camera-agent.env.example /etc/safewatch/camera-<new-id>.env
sudo nano /etc/safewatch/camera-<new-id>.env   # fill in that camera's real values
sudo systemctl enable --now safewatch-camera-agent@<new-id>
sudo systemctl enable --now safewatch-camera-relay@<new-id>
```

Each instance (of both services) is a fully independent process reading its
own env file — one camera's config or crash doesn't affect another's.

---

## 7. Troubleshooting

- **RTSP connection refused / times out.** Check the URL/credentials are
  right, that the Pi is actually on the same network segment as the camera,
  and that the camera isn't rejecting a second concurrent RTSP session (once
  the live-view relay in §6 also connects to the same camera — check that
  camera model's documented concurrent-session limit before assuming this
  isn't the cause).
- **`AIserver` unreachable / every request 401s.** Confirm `AI_SERVER_URL` is
  actually reachable from the Pi (`curl -I $AI_SERVER_URL/health` should
  return 200 with no key needed), and that `INTERNAL_API_KEY` in this
  camera's env file exactly matches the value configured on the host PC —
  a 401 specifically (not a connection error) almost always means a key
  mismatch.
- **Service won't start at all.** `sudo systemctl status
  safewatch-camera-agent@<id>` shows the last failure reason directly; for
  more detail, `sudo journalctl -u safewatch-camera-agent@<id> -n 100
  --no-pager`. A missing/malformed `/etc/safewatch/camera-<id>.env` (or one
  whose filename doesn't match the instance name you started) is the most
  common cause.
- **Frames aren't showing up anywhere.** Confirm the service is actually
  running (previous point), then check `AIserver`'s own logs on the host PC
  for `[cam <id>] frame processed` lines — if those appear but nothing shows
  in the dashboards, the issue is downstream of this agent (check
  `SAFEWATCH_FUNCTIONALITY_REVAMP.md` §1's real-time bridge, or just query
  `attendance_logs`/`unknown_detections` directly).
- **The relay failing to reach the media server.** Confirm Tailscale is
  actually connected (`tailscale status`) and that `MEDIA_SERVER_HOST` is
  the host PC's Tailscale IP/MagicDNS name, not a public hostname — the
  relay never goes through the Cloudflare Tunnel. `tailscale ping
  <host-pc>` should succeed before troubleshooting anything else.
  `sudo journalctl -u safewatch-camera-relay@<id> -f` shows ffmpeg's own
  errors directly (e.g. "Connection refused" almost always means MediaMTX
  isn't reachable at that host/port, not a camera-side problem).

---

## 8. A note on `cv2.VideoCapture` and RTSP reconnection

`capture_agent.py` uses `cv2.VideoCapture` with the FFmpeg backend rather
than shelling out to `ffmpeg` directly, since this only needs one
frame every `FRAME_INTERVAL_SECONDS` (not a continuous stream — that's the
relay's job in §6), and re-opening a lightweight capture object on every
reconnect is simpler than managing a subprocess. It sets OpenCV's
open/read-timeout properties as a first line of defense against a hung
connection, but support for those properties is inconsistent across
OpenCV/FFmpeg builds — the agent also wraps every read in a hard 5-second
wall-clock timeout on its own thread as the real guarantee against hanging
indefinitely. This combination hasn't been validated against a real RTSP
camera in the environment this was built in (no physical camera/Pi
available) — treat the reconnect behavior in §5 of
`SAFEWATCH_CAMERA_AGENT.md`'s Verify steps as the actual first real test of
it, not a formality.
