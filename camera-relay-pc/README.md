# Camera relay on a Windows PC (stand-in for the Raspberry Pi)

Owner, 2026-11-17: "use another pc as the control for the camera for now instead of the raspi". The PC does exactly
what the Pi's `relay.sh` does (R-14): it pushes each camera to the server PC's MediaMTX over Tailscale, nothing else.
No AI, no database, no API key. MediaMTX records only inside class windows; the night worker makes the replays.

```
DJI camera (USB webcam mode) ─┐                    ┌─ rtsp://<server>:8554/camera_1 ─┐
PC webcam ───────────────────┼─ relay PC ─Tailscale┼─ rtsp://<server>:8554/camera_2 ─┼─> MediaMTX (records class windows)
(or an IP camera, rtsp://)  ─┘  ffmpeg ×1 per camera └────────────────────────────────┘
```

## Two cameras = two perspectives
Each camera is its own row in the Admin Console (Cameras), its own `camera-<id>.env`, its own relay and its own
entrance region. A student seen by both cameras gives two replay clips (one per angle) but **one** attendance row: the
worker's same-sighting rule (300 s) now looks both ways, because the two recordings are processed as separate jobs
(`tests/test_two_camera_attendance.py`). Processing time on the worker PC doubles.

## Setup (on the relay PC, ~15 minutes)
1. **ffmpeg:** `winget install Gyan.FFmpeg`, then open a NEW PowerShell window (`ffmpeg -version` works).
2. **Tailscale** must be up on this PC (same tailnet as the server PC).
3. Copy this folder to the PC, e.g. `C:\SafeWatchRelay\` (the scripts and the env files can live together).
4. **DJI camera:** put it in USB **webcam mode** (on Osmo Action 3/4/5 and Osmo Pocket 3: connect USB-C, choose
   "Webcam" / "UVC" on the camera's prompt). It then appears like any webcam. Drones and models without webcam mode
   cannot do this; they need an RTMP live stream, which this relay does not handle yet.
5. List the camera names: `.\install.ps1 -ListDevices`
6. In the Admin Console (production), add the two cameras and note their numbers (ids).
7. For each camera, copy `camera.env.example` to `camera-<id>.env` and set `CAMERA_ID`, `SOURCE=dshow:<name from step 5>`,
   `MEDIA_SERVER_HOST` (the server PC's Tailscale IP: `deploy/server-pc/README.md`), and for a USB camera its largest
   `VIDEO_SIZE` / `FRAMERATE` (`ffmpeg -hide_banner -f dshow -list_options true -i video="<name>"`).
8. Check, then install each camera:
   ```
   .\install.ps1 -EnvFile C:\SafeWatchRelay\camera-1.env -Check
   .\install.ps1 -EnvFile C:\SafeWatchRelay\camera-1.env
   .\install.ps1 -EnvFile C:\SafeWatchRelay\camera-2.env
   ```
9. Admin Console → **Camera health** shows each camera publishing. Draw each camera's entrance region (Cameras).

Keep the PC **logged in, never sleeping** (Settings → Power: sleep = Never; auto-login if it reboots). USB cameras are only
visible inside the logged-in session, so the relay is a per-user logon task, not a Windows service.

## Day to day
- Logs: `C:\SafeWatchRelay\logs\camera-<id>.log` (each ffmpeg exit with its code and last error, then the restart).
- An unplugged camera, a network drop or a server restart only makes ffmpeg exit; the relay starts it again after
  5 s, waiting longer (up to 60 s) while it keeps failing.
- Stop and remove a camera: `.\install.ps1 -EnvFile ...\camera-1.env -Undo`.

## Picture quality matters more than anything here
Students walk past (1–3 s each). Faces must be **at least 50 px wide** at the door and sharp. Webcams pick a slow
shutter in dim rooms, which blurs walkers: light the doorway well, and on the DJI prefer a fixed fast shutter (1/250 s
or faster) if its webcam mode allows it. Encoding two 1080p USB cameras uses a fair part of a mid-range CPU
(libx264 veryfast); watch Task Manager during the first class.

## Tested (2026-11-17, gk, `deploy/dev-hosts/gk-pcrelay-test.ps1`)
Against production's MediaMTX v1.21.3 binary (sha256 checked) with production's TCP-only setting, on localhost:
- encode path (test pattern standing in for a USB camera): 10 s fMP4 segments recorded, all read by the worker's
  `segments.parse_start`; killing ffmpeg mid-run → "ffmpeg exited (-1) … restarting", a second ffmpeg starts;
- copy path (an RTSP source standing in for an IP camera): segments recorded and parsed; the source gone → exit,
  restart in 5 s, "404 Not Found" logged.
Not yet tested: a real dshow device, the DJI webcam mode, the logon task, publishing over Tailscale to production.
