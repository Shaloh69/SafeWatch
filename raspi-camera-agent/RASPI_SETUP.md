# SafeWatch: Raspberry Pi setup (camera relay)

Since R-14 (2026-10-19) the Pi does **one thing**: it relays each camera's RTSP stream to the SafeWatch server PC's
MediaMTX over Tailscale. No AI runs on the Pi. MediaMTX records only inside class windows (the API turns recording on
from the class start minus the lead time to the class end), and the offline worker turns those recordings into
replays later. (The old frame-posting agent's guide: `docs/predated/RASPI_SETUP-agent-2026-10.md`.)

```
camera --RTSP (LAN)--> Pi: relay.sh (ffmpeg -c copy) --RTSP over Tailscale--> server PC MediaMTX :8554 /camera_<id>
```

## 1. Before you start
- A Raspberry Pi (3B+ or newer) on the same LAN as the camera, with Raspberry Pi OS and network access.
- The camera's RTSP URL (camera settings or its app), e.g. `rtsp://user:pass@192.168.1.64:554/stream1`. H.264 is best.
  Set the camera's shutter to 1/250 s or faster: students walk past, they do not stop (S5.2).
- **Tailscale** on the Pi, logged in to the same tailnet as the server PC (`100.73.32.85`). MediaMTX accepts streams
  only from tailnet addresses (S-2):
  ```
  curl -fsSL https://tailscale.com/install.sh | sh
  sudo tailscale up
  tailscale ping 100.73.32.85
  ```
- The camera added on the Admin Console's **Cameras** page: its id (1, 2, ...) is the number used below. Draw its
  entrance region there too (the floor area people walk through).

## 2. Install
```
sudo mkdir -p /opt/safewatch
sudo git clone <the repo> /opt/safewatch          # or copy the raspi-camera-agent folder there
sudo bash /opt/safewatch/raspi-camera-agent/install.sh
```
It installs ffmpeg, checks Tailscale, removes the old AI-agent unit if an earlier install left one, and installs the
relay unit `safewatch-camera-relay@.service`.

## 3. One camera
```
sudo cp /etc/safewatch/camera.env.example /etc/safewatch/camera-1.env
sudo nano /etc/safewatch/camera-1.env       # CAMERA_ID=1, RTSP_URL=..., MEDIA_SERVER_HOST=100.73.32.85
sudo chmod 600 /etc/safewatch/camera-1.env  # it holds the camera password
sudo systemctl enable --now safewatch-camera-relay@1
```
A second camera on the same Pi: `camera-2.env` and `safewatch-camera-relay@2`.

## 4. Check it
- `journalctl -u safewatch-camera-relay@1 -f`: quiet means it is streaming. Errors repeating every 5 s mean it cannot
  reach the camera (RTSP_URL, camera power) or the server (Tailscale, MediaMTX running).
- Admin Console → **Camera health**: the camera shows online (publishing). Inside a class window, recordings appear on
  the server under `D:\SafeWatchData\media\recordings\camera_<id>\`.

## 5. How it recovers
- Camera stops sending: ffmpeg gives up after 10 s (`-timeout`), systemd restarts it 5 s later (`Restart=always`).
- Server or network down: same restart loop until it is back. Nothing is buffered on the Pi: footage from while the
  link was down is lost, and Camera health shows the class window as not covered.

## 6. Remove
```
sudo systemctl disable --now safewatch-camera-relay@1
sudo rm /etc/systemd/system/safewatch-camera-relay@.service /etc/safewatch/camera-*.env && sudo systemctl daemon-reload
```
