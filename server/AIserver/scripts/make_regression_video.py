"""
SafeWatch S3.0c: SYNTHETIC regression "recording segment" + ground truth for the offline worker.

P1: no real person. Block figures (same drawing as make_fixture_clips.py), "SYNTHETIC FIXTURE"
watermark, identities are names of made-up walkers whose embeddings are random vectors
(app/worker/engines.identity_vector). Written as fragmented mp4 like MediaMTX's fmp4 recordings, at
<out>/camera_<id>/<YYYY-MM-DD_HH-MM-SS>-000000.mp4, mtime set to start + duration (as if just finished).

Timeline (40 s, 1280x720 @ 15 fps; walkers walk TOWARD the camera, faces grow from ~37 px to ~86 px):
   5.0- 8.5 s  A1  fx-walker-A  full PPE                     -> known student: attendance row
  13.0-16.5 s  B   fx-walker-B  eye shield on the forehead   -> new Unknown, NON_COMPLIANT [eyeshield_improper]
  21.0-24.5 s  A2  fx-walker-A  full PPE, left lane           -> same sighting (< 300 s): linked, no new row
               D   fx-walker-D  sneakers, right lane (same time) -> new Unknown, ONLY D flagged [steel_toe_improper] (D-16)
  30.0-33.5 s  E   far away, no usable face, street trousers  -> NOT recorded since 2026-11-17 (owner: no face, no registration; was a faceless event under D-7)
Usage: python scripts/make_regression_video.py --out <RECORDINGS_DIR> --camera 2 --start "2026-10-01 07:10:00"
"""
import argparse
import importlib.util
import json
import os
import subprocess
from datetime import datetime
from pathlib import Path

import cv2
import imageio_ffmpeg
import numpy as np

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("fixture_clips", HERE / "make_fixture_clips.py")
fx = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(fx)

W, H, FPS, DURATION_S = fx.W, fx.H, 15, 40.0
FULL = dict(eye="eyeshield_proper", upper="upper_ppe_proper", lower="lower_ppe_proper", feet="steel_toe_proper")
WALKERS = [
    # name, identity (None = no usable face), variant, start s, end s, x0, x1, y_feet, h0, h1, tint
    ("A1", "fx-walker-A", FULL, 5.0, 8.5, 300, 700, 690, 260, 600, (40, 110, 230)),
    ("B", "fx-walker-B", {**FULL, "eye": "eyeshield_improper"}, 13.0, 16.5, 320, 680, 690, 260, 600, (60, 160, 60)),
    ("A2", "fx-walker-A", FULL, 21.0, 24.5, 250, 420, 690, 260, 600, (40, 110, 230)),
    ("D", "fx-walker-D", {**FULL, "feet": "steel_toe_improper"}, 21.0, 24.5, 860, 1020, 690, 260, 600, (150, 60, 160)),
    ("E", None, {**FULL, "eye": None, "lower": "lower_ppe_improper"}, 30.0, 33.5, 900, 640, 520, 150, 220, (120, 120, 120)),
]


def xyxy(b):
    x, y, w, h = b
    return [round(x, 1), round(y, 1), round(x + w, 1), round(y + h, 1)]


def textured_head(img, head, seed):
    """A head with texture (eyes, mouth, speckle) so a face crop is sharp, like a real face, not a flat block."""
    x, y, w, h = [int(round(v)) for v in head]
    if w < 4 or h < 4:
        return
    rng = np.random.default_rng(seed)
    patch = rng.integers(110, 200, size=(max(1, h // 3), max(1, w // 3)), dtype=np.uint8)
    patch = cv2.resize(patch, (w, h), interpolation=cv2.INTER_NEAREST)
    img[y:y + h, x:x + w] = np.dstack([patch, patch, patch])[: max(0, min(H, y + h) - y), : max(0, min(W, x + w) - x)]
    for ex in (0.3, 0.7):
        cv2.circle(img, (int(x + w * ex), int(y + h * 0.4)), max(1, w // 10), (20, 20, 20), -1)
    cv2.line(img, (int(x + w * 0.3), int(y + h * 0.75)), (int(x + w * 0.7), int(y + h * 0.75)), (30, 30, 60), max(1, w // 15))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--camera", type=int, default=2)
    ap.add_argument("--start", default="2026-10-01 07:10:00")
    a = ap.parse_args()
    start = datetime.fromisoformat(a.start)
    seg_dir = a.out / f"camera_{a.camera}"
    seg_dir.mkdir(parents=True, exist_ok=True)
    mp4 = seg_dir / f"{start:%Y-%m-%d_%H-%M-%S}-000000.mp4"
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    proc = subprocess.Popen([ffmpeg, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}",
                             "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-g", str(FPS),
                             "-pix_fmt", "yuv420p", "-movflags", "frag_keyframe+empty_moov+default_base_moof", str(mp4)],
                            stdin=subprocess.PIPE)
    bg = fx.background()
    truth = []
    n = int(DURATION_S * FPS)
    for i in range(n):
        t = i / FPS
        img = bg.copy()
        people = []
        for name, ident, var, s, e, x0, x1, yf, h0, h1, tint in WALKERS:
            g = fx.walker_geom(t * 1000, s * 1000, e * 1000, x0, x1, yf, h0, h1)
            if not g:
                continue
            v = {**var, "tint": tint}
            fx.draw_walker(img, g, v)
            head, eye, upper, lower, feet = fx.parts(g)
            textured_head(img, head, sum(map(ord, name)))
            if v["eye"] == "eyeshield_proper":
                fx.rect(img, eye, fx.COLOURS["eyeshield_proper"])
            elif v["eye"] == "eyeshield_improper":
                fx.rect(img, (eye[0], head[1] - eye[3] * 0.3, eye[2], eye[3]), fx.COLOURS["eyeshield_improper"])
            items = []
            for key, box in (("eye", eye), ("upper", upper), ("lower", lower), ("feet", feet)):
                if v[key]:
                    b = (eye[0], head[1] - eye[3] * 0.3, eye[2], eye[3]) if v[key] == "eyeshield_improper" else box
                    items.append({"cls": v[key], "box": xyxy(b)})
            p = {"walker": name, "box": xyxy((g["x"], g["y"], g["w"], g["h"])), "items": items}
            if ident:
                p["face"] = {"identity": ident, "box": xyxy(head), "yaw": 10.0}
            people.append(p)
        cv2.putText(img, "SYNTHETIC FIXTURE - no real people", (24, 40), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (210, 210, 210), 2, cv2.LINE_AA)
        proc.stdin.write(img.tobytes())
        truth.append({"t": round(t, 4), "people": people})
    proc.stdin.close()
    if proc.wait() != 0:
        raise SystemExit("ffmpeg failed")
    end = start.timestamp() + DURATION_S
    os.utime(mp4, (end, end))
    doc = {"synthetic": True, "fps": FPS, "camera": a.camera, "segment": f"camera_{a.camera}/{mp4.name}",
           "walkers": [{"name": w[0], "identity": w[1], "start_s": w[3], "end_s": w[4]} for w in WALKERS],
           "frames": truth}
    (a.out / "truth.json").write_text(json.dumps(doc, separators=(",", ":"), default=str))
    print(f"{mp4} ({mp4.stat().st_size // 1024} KB, {n} frames) + {a.out / 'truth.json'}")


if __name__ == "__main__":
    main()
