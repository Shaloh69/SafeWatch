"""
Worker cost lever (S3.0c follow-up, asked 2026-11-10): the SAME PPE weights on another inference backend.
Runs ONE backend per process (so peak RSS is that backend's), times YOLO per frame warm, and dumps every detection;
`compare` matches two dumps (same class, IoU >= 0.5) to show the backends agree before anyone switches.

    python scripts/bench_backends.py run --model models/ppe.pt --frames <dir of jpg> --out pt.json
    python scripts/bench_backends.py run --model <dir>/ppe_openvino_model --frames <dir> --out ov.json
    python scripts/bench_backends.py compare pt.json ov.json

P1: the frames may show real students: keep --frames and --out OUTSIDE the repo. Only this script is committed.
Confidence = CONFIDENCE_THRESHOLD (0.5, the worker's), imgsz 1280 (run-1's training size).
"""
import argparse
import glob
import json
import os
import sys
import time

import psutil


def rss_mb() -> int:
    mi = psutil.Process().memory_info()
    return int(max(mi.rss, getattr(mi, "peak_wset", 0)) / 2**20)


def run(a):
    import cv2
    from ultralytics import YOLO
    conf = float(os.getenv("CONFIDENCE_THRESHOLD", "0.5"))
    base = rss_mb()
    t = time.perf_counter()
    m = YOLO(a.model, task="detect")
    files = sorted(glob.glob(os.path.join(a.frames, "*.jpg")))[: a.n]
    imgs = [cv2.imread(f) for f in files]
    m.predict(imgs[0], imgsz=1280, conf=conf, verbose=False)        # load + warm-up
    load_s = time.perf_counter() - t
    times, dets = [], {}
    for f, im in zip(files, imgs):
        t = time.perf_counter()
        r = m.predict(im, imgsz=1280, conf=conf, verbose=False)[0]
        times.append(time.perf_counter() - t)
        dets[os.path.basename(f)] = [{"cls": r.names[int(c)], "conf": round(float(p), 3), "box": [round(float(v), 1) for v in b]}
                                     for b, c, p in zip(r.boxes.xyxy, r.boxes.cls, r.boxes.conf)]
    times.sort()
    out = {"model": a.model, "frames": len(files), "load_s": round(load_s, 2), "rss_mb": rss_mb(), "rss_before_mb": base,
           "s_per_frame_mean": round(sum(times) / len(times), 3), "s_per_frame_median": round(times[len(times) // 2], 3),
           "threads": os.cpu_count(), "dets": dets}
    json.dump(out, open(a.out, "w"), indent=1)
    print(json.dumps({k: v for k, v in out.items() if k != "dets"}))


def iou(a, b):
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0])); iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    i = ix * iy
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i
    return i / u if u > 0 else 0.0


def compare(a):
    A, B = json.load(open(a.a)), json.load(open(a.b))
    matched = only_a = only_b = 0
    conf_diff = []
    per_cls = {}
    for f, da in A["dets"].items():
        db = list(B["dets"].get(f, []))
        for d in da:
            best = max(db, key=lambda e: iou(d["box"], e["box"]) if e["cls"] == d["cls"] else -1, default=None)
            if best is not None and best["cls"] == d["cls"] and iou(d["box"], best["box"]) >= 0.5:
                matched += 1; conf_diff.append(abs(d["conf"] - best["conf"])); db.remove(best)
            else:
                only_a += 1; per_cls.setdefault(d["cls"], [0, 0])[0] += 1
        for e in db:
            only_b += 1; per_cls.setdefault(e["cls"], [0, 0])[1] += 1
    total = matched + only_a + only_b
    print(json.dumps({"a": A["model"], "b": B["model"], "matched": matched, "only_a": only_a, "only_b": only_b,
                      "agreement": round(matched / total, 3) if total else None,
                      "mean_abs_conf_diff": round(sum(conf_diff) / len(conf_diff), 4) if conf_diff else None,
                      "unmatched_by_class [only_a, only_b]": per_cls,
                      "speed": {A["model"]: A["s_per_frame_median"], B["model"]: B["s_per_frame_median"]},
                      "rss_mb": {A["model"]: A["rss_mb"], B["model"]: B["rss_mb"]}}, indent=1))


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run"); r.add_argument("--model", required=True); r.add_argument("--frames", required=True)
    r.add_argument("--out", required=True); r.add_argument("--n", type=int, default=40)
    c = sub.add_parser("compare"); c.add_argument("a"); c.add_argument("b")
    a = ap.parse_args()
    if a.cmd == "run":
        root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))).lower()
        if os.path.abspath(a.out).lower().startswith(root):
            sys.exit("refusing: --out inside the repo (P1)")
        run(a)
    else:
        compare(a)


if __name__ == "__main__":
    main()
