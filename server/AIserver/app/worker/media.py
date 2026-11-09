"""Video I/O for the offline worker (S3.0c), all through the bundled ffmpeg (imageio-ffmpeg).

motion_stretches(): the cheap pre-pass. Decodes the whole segment once at MOTION_FPS, 320 px wide,
grey, and marks the samples where enough pixels changed since the previous sample. Only those
stretches (padded) are decoded at full resolution for the models: an empty entrance costs ~nothing.
The motion constants are UNCALIBRATED starting points (CLAUDE.md threshold rule): a too-sensitive
setting only costs CPU (more video goes to the models), never a missed walk-by, so they lean sensitive.
"""
from __future__ import annotations

import os
import subprocess
from typing import Iterator

import cv2
import imageio_ffmpeg
import numpy as np

FFMPEG = os.getenv("FFMPEG", "") or imageio_ffmpeg.get_ffmpeg_exe()
MOTION_FPS = float(os.getenv("MOTION_FPS", "5"))
MOTION_WIDTH = 320
MOTION_PIXEL_DELTA = int(os.getenv("MOTION_PIXEL_DELTA", "25"))       # grey levels (0-255)
MOTION_MIN_AREA = float(os.getenv("MOTION_MIN_AREA", "0.002"))        # share of the frame that changed
MOTION_MERGE_GAP_S = float(os.getenv("MOTION_MERGE_GAP_S", "1.5"))    # join stretches closer than this
MOTION_PAD_S = float(os.getenv("MOTION_PAD_S", "1.0"))                # decode this much before/after


def probe(path: str) -> dict:
    cap = cv2.VideoCapture(path)
    try:
        if not cap.isOpened():
            raise RuntimeError(f"cannot open {path}")
        w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        fps = cap.get(cv2.CAP_PROP_FPS) or 0.0
    finally:
        cap.release()
    if not w or not h:
        raise RuntimeError(f"no video stream in {path}")
    return {"width": w, "height": h, "fps": fps}


def _pipe(args: list[str], frame_bytes: int) -> Iterator[bytes]:
    p = subprocess.Popen([FFMPEG, "-hide_banner", "-loglevel", "error", *args], stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE, bufsize=frame_bytes * 4)
    eof = False
    try:
        while True:
            buf = p.stdout.read(frame_bytes)
            if len(buf) < frame_bytes:
                eof = True
                break
            yield buf
    finally:
        p.stdout.close()          # a consumer that stops early makes ffmpeg fail on write: that's not an error
        err = p.stderr.read().decode(errors="replace").strip()
        p.stderr.close()
        if p.wait() != 0 and err and eof:
            raise RuntimeError(f"ffmpeg: {err[-500:]}")


def motion_scores(path: str, info: dict, t0: float = 0.0, dur: float | None = None) -> list[float]:
    """Changed-pixel share per MOTION_FPS sample (sample i is at t0 + i / MOTION_FPS seconds). The worker scores
    whole segments (defaults); eval_video passes a range so a long video isn't decoded end to end."""
    w = MOTION_WIDTH
    h = max(2, int(round(info["height"] * w / info["width"] / 2)) * 2)
    scores, prev = [], None
    rng = (["-ss", f"{t0:.3f}"] if t0 else []) + (["-t", f"{dur:.3f}"] if dur else [])
    for buf in _pipe([*rng, "-i", path, "-an", "-vf", f"fps={MOTION_FPS},scale={w}:{h},format=gray",
                      "-f", "rawvideo", "-"], w * h):
        g = cv2.GaussianBlur(np.frombuffer(buf, np.uint8).reshape(h, w), (5, 5), 0)
        scores.append(0.0 if prev is None else float((cv2.absdiff(g, prev) > MOTION_PIXEL_DELTA).mean()))
        prev = g
    return scores


def stretches(scores: list[float], fps: float = MOTION_FPS, min_area: float = MOTION_MIN_AREA,
              gap_s: float = MOTION_MERGE_GAP_S, pad_s: float = MOTION_PAD_S) -> list[tuple[float, float]]:
    """Active samples -> merged, padded [t0, t1) stretches in seconds, clamped to the segment. Pure."""
    duration = len(scores) / fps
    active = [i / fps for i, s in enumerate(scores) if s >= min_area]
    out: list[list[float]] = []
    for t in active:
        if out and t - out[-1][1] <= gap_s:
            out[-1][1] = t
        else:
            out.append([t, t])
    padded: list[list[float]] = []
    for a, b in out:
        a, b = max(0.0, a - pad_s), min(duration, b + 1 / fps + pad_s)
        # D-32: merge AFTER padding too. Overlapping padded stretches sent the same seconds to two trackers
        # (one person = two walk-bys), and sub-gap pauses split one scene into several trackers.
        if padded and a - padded[-1][1] <= gap_s:
            padded[-1][1] = max(padded[-1][1], b)
        else:
            padded.append([a, b])
    return [(a, b) for a, b in padded]


def frames(path: str, info: dict, t0: float, t1: float, fps: float) -> Iterator[tuple[float, np.ndarray]]:
    """Full-resolution BGR frames of [t0, t1) at `fps`, with their time in the segment (seconds)."""
    w, h = info["width"], info["height"]
    for i, buf in enumerate(_pipe(["-ss", f"{t0:.3f}", "-i", path, "-t", f"{max(0.0, t1 - t0):.3f}", "-an",
                                   "-vf", f"fps={fps}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], w * h * 3)):
        yield t0 + i / fps, np.frombuffer(buf, np.uint8).reshape(h, w, 3)


def cut_clip(path: str, t0: float, t1: float, out: str) -> None:
    """[t0, t1) of the segment -> H.264 mp4 with faststart (browser-seekable), no audio (R-14)."""
    os.makedirs(os.path.dirname(out), exist_ok=True)
    tmp = out + ".part.mp4"
    subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{t0:.3f}", "-i", path,
                    "-t", f"{t1 - t0:.3f}", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
                    "-pix_fmt", "yuv420p", "-movflags", "+faststart", tmp], check=True, capture_output=True)
    os.replace(tmp, out)
