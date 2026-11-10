#!/usr/bin/env bash
# raspi-camera-agent/relay.sh
#
# Pi-side relay (R-14: the ONLY thing the Pi runs): pushes the camera's RTSP stream continuously to
# the server PC's MediaMTX over Tailscale, at full frame rate. MediaMTX records it only inside
# class windows (the API toggles recording); the offline worker turns the recordings into replays.
# No Python, no decoding/re-encoding, just a straight stream copy (capture_agent.py is retired, R-14). Reconnection on a
# dropped source is systemd's job here (Restart=always on the relay unit),
# not this script's — ffmpeg exiting is the expected/normal way this
# recovers, so this script doesn't retry internally.
#
# Reads RTSP_URL, CAMERA_ID, MEDIA_SERVER_HOST[, MEDIA_SERVER_PORT] from the
# environment: /etc/safewatch/camera-<id>.env (see .env.example).
set -euo pipefail

: "${RTSP_URL:?RTSP_URL not set}"
: "${CAMERA_ID:?CAMERA_ID not set}"
: "${MEDIA_SERVER_HOST:?MEDIA_SERVER_HOST not set: the server PC Tailscale IP or MagicDNS name}"
MEDIA_SERVER_PORT="${MEDIA_SERVER_PORT:-8554}"

# -c copy: no transcoding on the Pi (SAFEWATCH_CAMERA_AGENT.md §6.1 — only
# use this if the camera's native codec is already browser/media-server
# friendly; if MediaMTX/hls.js can't play the resulting HLS output, this is
# the first thing to check and would need re-encoding instead).
# -timeout 10 s (microseconds) on the camera input: a camera that stops sending without closing the connection would
# otherwise leave ffmpeg waiting forever (nothing recorded, nothing restarted); with it ffmpeg exits and systemd's
# Restart=always reconnects in RestartSec.
exec ffmpeg -nostdin -loglevel warning \
  -rtsp_transport tcp -timeout 10000000 -i "$RTSP_URL" \
  -c copy \
  -f rtsp "rtsp://${MEDIA_SERVER_HOST}:${MEDIA_SERVER_PORT}/camera_${CAMERA_ID}"
