"""
S3.0c: measure the offline worker's cost per component with the REAL models (no DB, no real people).

Synthetic frames only (P1). Per-frame model cost does not depend on what is in the frame much:
YOLO letterboxes every frame to its imgsz (1280 for run 1), SCRFD to det_size 640. The per-FACE models
(3D landmarks + ArcFace) run once per detected face, so they are timed on a synthetic 112x112 crop.

    python scripts/bench_worker.py --segment <a synthetic mp4> [--frames 20] [--threads N]
Prints: model load time + RSS, YOLO s/frame at 720p and 1080p, SCRFD s/frame, per-face s, pre-pass s per
minute of video, torch threads. Feed these into the per-class estimate (PROGRESS).
"""
import argparse
import os
import sys
import time
from pathlib import Path

import numpy as np
import psutil

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def rss():
    mi = psutil.Process().memory_info()
    return int(max(mi.rss, getattr(mi, "peak_wset", 0)) / 2**20)


def timed(fn, n):
    fn()  # warm-up
    t = time.perf_counter()
    for _ in range(n):
        fn()
    return (time.perf_counter() - t) / n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--segment", required=True)
    ap.add_argument("--frames", type=int, default=10)
    ap.add_argument("--threads", type=int, default=0, help="torch threads (0 = leave default)")
    a = ap.parse_args()
    import torch
    if a.threads:
        torch.set_num_threads(a.threads)
    print(f"torch threads {torch.get_num_threads()}, logical CPUs {os.cpu_count()}", flush=True)
    from app.worker import media
    from app.worker.engines import RealEngines
    base = rss()
    t = time.perf_counter()
    eng = RealEngines()
    print(f"models loaded in {time.perf_counter() - t:.1f} s, RSS {base} -> {rss()} MB", flush=True)

    info = media.probe(a.segment)
    t = time.perf_counter()
    scores = media.motion_scores(a.segment, info)
    pre = time.perf_counter() - t
    print(f"motion pre-pass: {pre:.2f} s for {len(scores) / media.MOTION_FPS:.0f} s of {info['width']}x{info['height']} "
          f"-> {pre / (len(scores) / media.MOTION_FPS) * 60:.2f} s per minute", flush=True)

    frame720 = next(media.frames(a.segment, info, 22.0, 23.0, 10))[1]
    import cv2
    frame1080 = cv2.resize(frame720, (1920, 1080))
    for name, fr in (("720p", frame720), ("1080p", frame1080)):
        s = timed(lambda: eng.ppe.detect_array(fr), a.frames)
        print(f"YOLO PPE ({name}): {s:.3f} s/frame  RSS {rss()} MB", flush=True)
    s = timed(lambda: eng.faces.app.det_model.detect(frame1080, max_num=0, metric="default"), a.frames)
    print(f"SCRFD det_size 640 (1080p): {s:.3f} s/frame  RSS {rss()} MB", flush=True)
    crop = np.random.default_rng(0).integers(0, 255, (112, 112, 3), dtype=np.uint8)
    rec = eng.faces.app.models["recognition"]
    s_rec = timed(lambda: rec.get_feat(crop), a.frames * 3)
    lm = eng.faces.app.models["landmark_3d_68"]
    from insightface.app.common import Face
    face = Face(bbox=np.array([40, 40, 200, 220], dtype=np.float32), kps=None, det_score=0.9)
    s_lm = timed(lambda: lm.get(frame1080, face), a.frames * 3)
    print(f"per face: ArcFace {s_rec:.3f} s + 3D landmarks {s_lm:.3f} s = {s_rec + s_lm:.3f} s  RSS {rss()} MB", flush=True)
    print(f"peak RSS {rss()} MB")


if __name__ == "__main__":
    main()
