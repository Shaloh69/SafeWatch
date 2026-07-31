#!/usr/bin/env bash
# raspi-camera-agent/relay.sh
#
# Pi-side live-view relay: pushes the camera's RTSP stream continuously to
# the host PC's MediaMTX over Tailscale, at full frame rate, for smooth live
# viewing + recording. Deliberately separate from capture_agent.py's
# low-rate AI-sampling loop (SAFEWATCH_CAMERA_AGENT.md §6.1) — no Python, no
# decoding/re-encoding, just a straight stream copy. Reconnection on a
# dropped source is systemd's job here (Restart=always on the relay unit),
# not this script's — ffmpeg exiting is the expected/normal way this
# recovers, so this script doesn't retry internally.
#
# Reads RTSP_URL, CAMERA_ID, MEDIA_SERVER_HOST[, MEDIA_SERVER_PORT] from the
# environment — the same /etc/safewatch/camera-<id>.env file
# capture_agent.py uses (see .env.example).
set -euo pipefail

: "${RTSP_URL:?RTSP_URL not set}"
: "${CAMERA_ID:?CAMERA_ID not set}"
: "${MEDIA_SERVER_HOST:?MEDIA_SERVER_HOST not set — the host PC's Tailscale IP or MagicDNS name}"
MEDIA_SERVER_PORT="${MEDIA_SERVER_PORT:-8554}"

# -c copy: no transcoding on the Pi (SAFEWATCH_CAMERA_AGENT.md §6.1 — only
# use this if the camera's native codec is already browser/media-server
# friendly; if MediaMTX/hls.js can't play the resulting HLS output, this is
# the first thing to check and would need re-encoding instead).
exec ffmpeg -nostdin -loglevel warning \
  -rtsp_transport tcp -i "$RTSP_URL" \
  -c copy \
  -f rtsp "rtsp://${MEDIA_SERVER_HOST}:${MEDIA_SERVER_PORT}/camera_${CAMERA_ID}"
