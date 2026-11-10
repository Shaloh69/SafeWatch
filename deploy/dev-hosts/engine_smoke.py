"""Load the worker's REAL engines (the same class `python -m app.worker` uses) and time them on a synthetic frame.
No DB, no shares, no student images. Run from server/AIserver:  python ../../deploy/dev-hosts/engine_smoke.py
Proves the models load and inference runs on this machine; says nothing about detection quality."""
import os
import sys
import time

import numpy as np
import psutil

sys.path.insert(0, os.getcwd())
from app.worker.engines import RealEngines  # noqa: E402

t0 = time.time()
eng = RealEngines()
load_s = time.time() - t0
frame = np.full((1080, 1920, 3), 127, np.uint8)
eng.analyze(frame, 0.0)                      # warm-up
n = 5
t1 = time.time()
for i in range(n):
    dets, faces = eng.analyze(frame, float(i))
per = (time.time() - t1) / n
rss = psutil.Process().memory_info().rss / 2**30
print(f"backend={eng.backend} model={os.path.basename(eng.model_path)} OV_THREADS={os.getenv('OV_THREADS', '-')}")
print(f"load {load_s:.1f} s | {per:.2f} s/frame (1920x1080, mean of {n}) | RSS {rss:.2f} GB | dets on blank frame: {len(dets)}")
