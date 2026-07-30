#!/usr/bin/env python3
"""
SafeWatch camera agent — low-rate AI-sampling loop.

Reads one camera's RTSP stream and POSTs a sampled frame to AIserver's
/api/frame/process every FRAME_INTERVAL_SECONDS. One process per camera,
run via the instantiated systemd unit (systemd/safewatch-camera-agent@.service)
so N cameras on one Pi means N instances of this same script, each reading
its own /etc/safewatch/camera-<id>.env.

This is deliberately not the live-view/recording pipeline (that's the
ffmpeg relay, a separate service — SAFEWATCH_CAMERA_AGENT.md §6). This
script's only job is the low-rate compliance/attendance sampling.
"""
import os
import re
import sys
import time
import logging
import concurrent.futures

import cv2
import requests
from dotenv import load_dotenv

load_dotenv()

CAMERA_ID = os.environ["CAMERA_ID"]
RTSP_URL = os.environ["RTSP_URL"]
AI_SERVER_URL = os.environ["AI_SERVER_URL"].rstrip("/")
INTERNAL_API_KEY = os.environ["INTERNAL_API_KEY"]
FRAME_INTERVAL_SECONDS = float(os.environ.get("FRAME_INTERVAL_SECONDS", "2"))

# Hard wall-clock cap on a single frame read, independent of whatever
# OpenCV/FFmpeg-level read-timeout properties the installed build does or
# doesn't honor (support for CAP_PROP_READ_TIMEOUT_MSEC is inconsistent
# across OpenCV versions and platforms — verify on the actual Pi rather than
# trusting it alone). This thread-based timeout is what actually guarantees
# a stuck read can't hang the whole agent.
READ_TIMEOUT_SECONDS = 5.0
RECONNECT_BACKOFF_START = 2.0
RECONNECT_BACKOFF_MAX = 60.0

logging.basicConfig(
    level=logging.INFO,
    format=f"%(asctime)s camera={CAMERA_ID} %(levelname)s %(message)s",
    stream=sys.stdout,  # journalctl captures stdout from the systemd unit
)
logger = logging.getLogger("capture_agent")

_executor = concurrent.futures.ThreadPoolExecutor(max_workers=1)


def redact_rtsp_url(url: str) -> str:
    """Camera credentials are often embedded in the RTSP URL — never log them."""
    return re.sub(r"(rtsp://)[^@/]+@", r"\1***:***@", url)


def open_capture() -> cv2.VideoCapture:
    cap = cv2.VideoCapture(RTSP_URL, cv2.CAP_FFMPEG)
    # Best-effort — .set() on an unsupported property silently returns False
    # rather than raising, so this is safe to attempt regardless of whether
    # the underlying build honors it.
    cap.set(cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, 8000)
    cap.set(cv2.CAP_PROP_READ_TIMEOUT_MSEC, int(READ_TIMEOUT_SECONDS * 1000))
    cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)  # minimize staleness from buffering
    return cap


def read_frame_with_timeout(cap: cv2.VideoCapture):
    future = _executor.submit(cap.read)
    try:
        return future.result(timeout=READ_TIMEOUT_SECONDS)
    except concurrent.futures.TimeoutError:
        logger.warning("frame read timed out after %.1fs", READ_TIMEOUT_SECONDS)
        return False, None


def post_frame(frame_bytes: bytes) -> None:
    try:
        resp = requests.post(
            f"{AI_SERVER_URL}/api/frame/process",
            files={"image": ("frame.jpg", frame_bytes, "image/jpeg")},
            data={"camera_id": CAMERA_ID},
            headers={"x-internal-key": INTERNAL_API_KEY},
            # (connect, read) timeouts, not one combined value: a single
            # timeout=N lets an unreachable server block for the full N
            # seconds just establishing the connection (observed while
            # building this — the same issue fix 1's AIserver->APIserver
            # bridge hit and fixed the same way). A short connect timeout
            # keeps AIserver being briefly down from stalling the sampling
            # loop; the longer read timeout allows for genuine inference time.
            timeout=(3, 10),
        )
        if resp.status_code != 200:
            logger.warning("AIserver returned %s: %s", resp.status_code, resp.text[:300])
    except requests.RequestException as e:
        # A network blip to AIserver isn't fatal — log it, keep sampling on
        # schedule, try again next tick rather than crashing the service.
        logger.warning("POST to AIserver failed: %s", e)


def main() -> None:
    logger.info(
        "starting — rtsp=%s interval=%.1fs ai_server=%s",
        redact_rtsp_url(RTSP_URL), FRAME_INTERVAL_SECONDS, AI_SERVER_URL,
    )

    cap = None
    backoff = RECONNECT_BACKOFF_START

    def reconnect():
        nonlocal cap, backoff
        if cap is not None:
            cap.release()
        logger.warning("(re)connecting to RTSP stream in %.1fs", backoff)
        time.sleep(backoff)
        cap = open_capture()
        backoff = min(backoff * 2, RECONNECT_BACKOFF_MAX)

    reconnect()

    while True:
        loop_start = time.monotonic()

        if cap is None or not cap.isOpened():
            logger.warning("stream not open")
            reconnect()
            continue

        ok, frame = read_frame_with_timeout(cap)
        if not ok or frame is None:
            logger.warning("frame read failed — treating as a dropped connection")
            reconnect()
            continue

        backoff = RECONNECT_BACKOFF_START  # reset after a clean read

        ok_encode, buf = cv2.imencode(".jpg", frame)
        if ok_encode:
            post_frame(buf.tobytes())
        else:
            logger.warning("failed to JPEG-encode frame — skipping this sample")

        elapsed = time.monotonic() - loop_start
        time.sleep(max(0.0, FRAME_INTERVAL_SECONDS - elapsed))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        logger.info("stopped")
