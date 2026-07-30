#!/usr/bin/env bash
# raspi-camera-agent/install.sh
#
# One-line setup for a fresh Raspberry Pi: system dependencies, a Python
# virtualenv, per-camera config scaffolding, and every systemd unit this
# folder currently ships. Safe to re-run — never overwrites an existing
# per-camera env file, and re-installing system packages / re-creating the
# venv is a no-op if they're already present.
#
# Assumes the whole SafeWatch repo is cloned onto the Pi at /opt/safewatch
# (not just this folder) — the systemd unit this installs
# (safewatch-camera-agent@.service) hardcodes that path in its ExecStart,
# since systemd unit files can't do their own path discovery at install
# time. See RASPI_SETUP.md step 1 for the clone command.
#
# Usage: sudo bash raspi-camera-agent/install.sh
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root: sudo bash raspi-camera-agent/install.sh" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EXPECTED_DIR="/opt/safewatch/raspi-camera-agent"
CONFIG_DIR="/etc/safewatch"

if [ "$SCRIPT_DIR" != "$EXPECTED_DIR" ]; then
  echo "WARNING: this script is running from $SCRIPT_DIR, not $EXPECTED_DIR." >&2
  echo "The installed systemd unit hardcodes $EXPECTED_DIR in its ExecStart —" >&2
  echo "either move the checkout there, or edit systemd/safewatch-camera-agent@.service" >&2
  echo "yourself before enabling any instance. Continuing install anyway." >&2
fi

echo "== 1/4: system dependencies =="
# Verified against Raspberry Pi OS Bookworm (2024+). Package names for
# OpenCV's build deps have drifted across Raspberry Pi OS releases before
# (e.g. some repos dropped libatlas-base-dev in favor of libopenblas-dev) —
# if this step fails to find a package, check current requirements for the
# OS release actually in use rather than assuming this list is still right.
apt-get update
apt-get install -y --no-install-recommends \
  python3-venv python3-pip \
  libatlas-base-dev libopenblas-dev \
  libjpeg-dev libpng-dev \
  ffmpeg

echo "== 2/4: Python virtual environment =="
cd "$SCRIPT_DIR"
if [ ! -d .venv ]; then
  python3 -m venv .venv
fi
./.venv/bin/pip install --upgrade pip
./.venv/bin/pip install -r requirements.txt

echo "== 3/4: per-camera config scaffolding =="
mkdir -p "$CONFIG_DIR"
if [ ! -f "$CONFIG_DIR/camera-agent.env.example" ]; then
  cp "$SCRIPT_DIR/.env.example" "$CONFIG_DIR/camera-agent.env.example"
  echo "Wrote $CONFIG_DIR/camera-agent.env.example"
else
  echo "$CONFIG_DIR/camera-agent.env.example already exists — left untouched"
fi

echo "== 4/4: systemd units =="
# Installs whatever unit files currently exist in systemd/ — as of this
# pass that's just the AI-sampling agent; the live-view relay unit
# (safewatch-camera-relay@.service, SAFEWATCH_CAMERA_AGENT.md §6) lands in a
# later pass and this loop picks it up automatically once it exists, no
# changes needed here.
for unit in "$SCRIPT_DIR"/systemd/*.service; do
  cp "$unit" /etc/systemd/system/
  echo "Installed $(basename "$unit")"
done
systemctl daemon-reload

cat <<EOF

Install complete.

Next steps for your first camera:
  1. Copy the template and fill in real values (use the camera's actual id
     from the Admin Console's Cameras page — "1" below is just an example
     instance name):
       sudo cp $CONFIG_DIR/camera-agent.env.example $CONFIG_DIR/camera-1.env
       sudo nano $CONFIG_DIR/camera-1.env

  2. Start the AI-sampling agent for that camera:
       sudo systemctl enable --now safewatch-camera-agent@1

  3. Check it's running:
       sudo systemctl status safewatch-camera-agent@1
       sudo journalctl -u safewatch-camera-agent@1 -f

Adding another camera later needs no second run of this script — just a new
/etc/safewatch/camera-<id>.env and:
  sudo systemctl enable --now safewatch-camera-agent@<id>
EOF
