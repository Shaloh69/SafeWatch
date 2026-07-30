# SafeWatch — Raspberry Pi Camera Agent Setup

This is the setup guide for the piece that sits at each camera location: a
Raspberry Pi that pulls frames off the camera's RTSP stream and posts a
sampled frame to `AIserver` for PPE/attendance checking. It's a small,
lightweight agent — no AI inference runs on the Pi, all of that stays on the
host PC (`server/AIserver`).

This doc covers the AI-sampling agent only (`capture_agent.py`). The
separate live-view/recording relay (`SAFEWATCH_CAMERA_AGENT.md` §6) has its
own setup notes, added once that piece exists.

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

---

## 5. Starting, stopping, and checking status

Once the live-view relay (§6) exists there will be two systemd services per
camera; for now, just the AI-sampling agent:

```bash
# Start it (and make it survive a reboot)
sudo systemctl enable --now safewatch-camera-agent@<id>

# Status
sudo systemctl status safewatch-camera-agent@<id>

# Stop it
sudo systemctl stop safewatch-camera-agent@<id>

# Live logs
sudo journalctl -u safewatch-camera-agent@<id> -f
```

Replace `<id>` with the camera id used in that camera's env filename and
`CAMERA_ID` value.

---

## 6. Adding a second (or third…) camera on the same Pi

No second run of `install.sh` — that's exactly what the instantiated
(`@`) systemd unit is for. Just:

```bash
sudo cp /etc/safewatch/camera-agent.env.example /etc/safewatch/camera-<new-id>.env
sudo nano /etc/safewatch/camera-<new-id>.env   # fill in that camera's real values
sudo systemctl enable --now safewatch-camera-agent@<new-id>
```

Each instance is a fully independent process reading its own env file — one
camera's config or crash doesn't affect another's.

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
- **Live-view relay logs**, once §6 exists: `sudo journalctl -u
  safewatch-camera-relay@<id> -f`.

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
