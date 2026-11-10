"""D-18 cost half: SCRFD (buffalo_l det_10g) time per 1080p frame at several det_size values, plus a walkway-crop
variant (detector run on a native-resolution crop instead of the downscaled whole frame). Synthetic frame (no people):
detector cost is set by the input size, not the content. Says NOTHING about accuracy (that needs real footage).
Run from server/AIserver with the worker's venv:   python ../../deploy/dev-hosts/det_size_bench.py [--sizes 640,960,1280]
"""
import argparse
import os
import time

import numpy as np
from insightface.app import FaceAnalysis

ap = argparse.ArgumentParser()
ap.add_argument("--sizes", default="640,960,1280")
ap.add_argument("--n", type=int, default=8)
a = ap.parse_args()

frame = np.random.default_rng(0).integers(0, 255, (1080, 1920, 3), dtype=np.uint8)
crop = frame[200:1080, 480:1440]           # a 960x880 walkway crop at native resolution
root = os.getenv("INSIGHTFACE_ROOT", "~/.insightface")
print(f"onnxruntime threads: default; cpu_count={os.cpu_count()}")
for s in [int(x) for x in a.sizes.split(",")]:
    fa = FaceAnalysis(name="buffalo_l", root=root, providers=["CPUExecutionProvider"], allowed_modules=["detection"])
    fa.prepare(ctx_id=-1, det_size=(s, s))
    fa.det_model.detect(frame, input_size=(s, s))       # warm-up
    t = time.perf_counter()
    for _ in range(a.n):
        fa.det_model.detect(frame, input_size=(s, s))
    whole = (time.perf_counter() - t) / a.n
    t = time.perf_counter()
    for _ in range(a.n):
        fa.det_model.detect(crop, input_size=(s, s))
    cropped = (time.perf_counter() - t) / a.n
    # what a face of N px in the 1080p frame becomes at the detector's input (whole frame letterboxed into s x s)
    scale_whole, scale_crop = s / 1920, min(s / crop.shape[1], s / crop.shape[0])
    print(f"det_size {s:>4}: whole frame {whole:.3f} s (a 38 px face -> {38 * scale_whole:.0f} px) | "
          f"960x880 crop {cropped:.3f} s (-> {38 * scale_crop:.0f} px)")
