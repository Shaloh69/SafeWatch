#!/usr/bin/env bash
# raspi-camera-agent/install.sh: Raspberry Pi setup for SafeWatch (R-14, 2026-10-19).
#
# The Pi does ONE thing: relay each camera's RTSP stream to the server PC's MediaMTX over Tailscale
# (relay.sh, one systemd instance per camera). No AI and no Python run on the Pi: MediaMTX records the
# class windows and the offline worker processes them into replays. Setup guide: RASPI_SETUP.md.
#
#   sudo bash /opt/safewatch/raspi-camera-agent/install.sh
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root: sudo bash raspi-camera-agent/install.sh" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EXPECTED_DIR="/opt/safewatch/raspi-camera-agent"
CONFIG_DIR="/etc/safewatch"
SERVER="${MEDIA_SERVER_HOST:-100.73.32.85}"

if [ "$SCRIPT_DIR" != "$EXPECTED_DIR" ]; then
  echo "REFUSED: run from $EXPECTED_DIR (the systemd unit's ExecStart points there), not $SCRIPT_DIR." >&2
  echo "  sudo mkdir -p /opt/safewatch && sudo mv <checkout> /opt/safewatch/ ..." >&2
  exit 2
fi

echo "== 1/4: ffmpeg =="
apt-get update
apt-get install -y --no-install-recommends ffmpeg

echo "== 2/4: Tailscale check (MediaMTX accepts publishes from tailnet addresses only) =="
if ! command -v tailscale >/dev/null 2>&1; then
  echo "WARNING: tailscale is not installed. Install it and log in to the same tailnet as the server PC:"
  echo "  curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up"
elif ! tailscale ping -c 1 "$SERVER" >/dev/null 2>&1; then
  echo "WARNING: cannot reach the server PC ($SERVER) over Tailscale yet (tailscale status / tailscale up)."
else
  echo "server PC $SERVER reachable over Tailscale"
fi

echo "== 3/4: retire the old AI-sampling agent if an earlier install left it (R-14) =="
if [ -f /etc/systemd/system/safewatch-camera-agent@.service ]; then
  for u in $(systemctl list-units --all --plain --no-legend 'safewatch-camera-agent@*' | awk '{print $1}'); do
    systemctl disable --now "$u" || true
    echo "stopped + disabled $u"
  done
  rm -f /etc/systemd/system/safewatch-camera-agent@.service
  echo "removed safewatch-camera-agent@.service"
else
  echo "none"
fi

echo "== 4/4: relay unit + per-camera config template =="
chmod 755 "$SCRIPT_DIR/relay.sh"
cp "$SCRIPT_DIR/systemd/safewatch-camera-relay@.service" /etc/systemd/system/
systemctl daemon-reload
mkdir -p "$CONFIG_DIR"
chmod 700 "$CONFIG_DIR"
cp "$SCRIPT_DIR/.env.example" "$CONFIG_DIR/camera.env.example"

cat <<EOF

Install complete. For each camera (its id is on the Admin Console's Cameras page):
  sudo cp $CONFIG_DIR/camera.env.example $CONFIG_DIR/camera-1.env
  sudo nano $CONFIG_DIR/camera-1.env          # RTSP_URL of the camera, CAMERA_ID=1
  sudo chmod 600 $CONFIG_DIR/camera-1.env
  sudo systemctl enable --now safewatch-camera-relay@1
  journalctl -u safewatch-camera-relay@1 -f   # quiet = streaming; errors repeat every 5 s if not
Then the Admin Console's Camera health shows the camera online ("publishing"). Recording happens only inside
class windows (start minus the lead time to the end), set by the schedules.
EOF
