"""
SafeWatch: synthetic FIXTURE replay clips + per-frame box JSON (S3.0 / S6.3b).

P1: no real person. Every "walker" is a block figure drawn with OpenCV, and the frame carries a
"SYNTHETIC FIXTURE" watermark. The box JSON is computed from the same motion equations that draw the
figure, so an overlay drawn from it must line up exactly (a visual check of the browser overlay).

This is the CONTRACT the offline worker will write (one clip + one JSON per walk-by):

  {
    "version": 1, "fps": 15, "width": 1280, "height": 720,
    "duration_ms": 4500,           # clip length
    "clip_offset_ms": 1000,        # where the walk-by (events.started_at) starts inside the clip
    "frames": [
      {"t_ms": 0, "boxes": [
         {"track": 1, "subject": true, "cls": "person", "conf": 0.97, "box": [x, y, w, h]},
         {"track": 1, "cls": "eyeshield_proper", "conf": 0.88, "box": [x, y, w, h]}, ...
      ]}, ...
    ]
  }
  box = normalised [0..1] x, y, width, height (resolution independent). `subject` marks the walker
  the event is about; other tracks in view are drawn dimmer. Class names = the 9 trained classes
  (S4, CLASSES.md). Labels (student names) are NOT in the file: they come from the DB (R-15).

Usage: .venv-test/Scripts/python.exe scripts/make_fixture_clips.py [--out <CLIPS_DIR>/fixtures]
Needs: opencv, numpy, imageio-ffmpeg (bundled ffmpeg with libx264).
"""
import argparse
import json
import os
import subprocess
from pathlib import Path

import cv2
import imageio_ffmpeg
import numpy as np

W, H, FPS = 1280, 720, 15
DURATION_MS = 4500
OFFSET_MS = 1000  # walk-by starts 1 s into the clip (pre-roll)

# Variants: what the walker wears. Each part is (class name, drawn colour BGR) or None (not drawn).
VARIANTS = {
    # full PPE: eye shield, coverall top + bottom, steel-toe boots
    "walkby-compliant": dict(eye="eyeshield_proper", upper="upper_ppe_proper", lower="lower_ppe_proper", feet="steel_toe_proper", tint=(40, 110, 230)),
    # no eye shield (worn on the forehead = improper)
    "walkby-no-eyeshield": dict(eye="eyeshield_improper", upper="upper_ppe_proper", lower="lower_ppe_proper", feet="steel_toe_proper", tint=(40, 110, 230)),
    # street trousers + sneakers
    "walkby-no-lower-boots": dict(eye="eyeshield_proper", upper="upper_ppe_proper", lower="lower_ppe_improper", feet="steel_toe_improper", tint=(40, 110, 230)),
    # unknown face, full PPE, with a second person crossing behind (non-subject track)
    "walkby-unknown": dict(eye="eyeshield_proper", upper="upper_ppe_proper", lower="lower_ppe_proper", feet="steel_toe_proper", tint=(60, 160, 60), second=True),
    # too far / too blurred for PPE: person box only (ppe_status UNKNOWN)
    "walkby-person-only": dict(eye=None, upper=None, lower=None, feet=None, tint=(120, 120, 120), small=True),
}

COLOURS = {
    "eyeshield_proper": (255, 220, 0), "eyeshield_improper": (0, 200, 255),
    "upper_ppe_proper": (30, 120, 240), "upper_ppe_improper": (200, 90, 40),
    "lower_ppe_proper": (30, 120, 240), "lower_ppe_improper": (130, 70, 30),
    "steel_toe_proper": (25, 25, 25), "steel_toe_improper": (235, 235, 235),
}


def walker_geom(t_ms, start_ms, end_ms, x0, x1, y_feet, h0, h1):
    """Walker position at time t: moves x0→x1 and grows h0→h1 (walking toward the camera)."""
    if t_ms < start_ms or t_ms > end_ms:
        return None
    p = (t_ms - start_ms) / (end_ms - start_ms)
    h = h0 + (h1 - h0) * p
    w = h * 0.36
    cx = x0 + (x1 - x0) * p
    bob = 4 * np.sin(p * np.pi * 8)  # stride bob
    top = y_feet - h + bob
    return dict(x=cx - w / 2, y=top, w=w, h=h)


def parts(g):
    """Sub-boxes of the figure in pixel coords: head, eye band, upper, lower, feet."""
    x, y, w, h = g["x"], g["y"], g["w"], g["h"]
    head = (x + w * 0.30, y, w * 0.40, h * 0.14)
    eye = (x + w * 0.28, y + h * 0.035, w * 0.44, h * 0.045)
    upper = (x + w * 0.08, y + h * 0.15, w * 0.84, h * 0.36)
    lower = (x + w * 0.14, y + h * 0.50, w * 0.72, h * 0.40)
    feet = (x + w * 0.10, y + h * 0.90, w * 0.80, h * 0.10)
    return head, eye, upper, lower, feet


def rect(img, b, colour, filled=True):
    x, y, w, h = [int(round(v)) for v in b]
    cv2.rectangle(img, (x, y), (x + w, y + h), colour, -1 if filled else 2)


def norm(b):
    x, y, w, h = b
    return [round(max(0.0, x / W), 4), round(max(0.0, y / H), 4), round(w / W, 4), round(h / H, 4)]


def background():
    bg = np.zeros((H, W, 3), np.uint8)
    for r in range(H):  # floor gradient
        v = int(28 + 40 * (r / H))
        bg[r, :] = (v + 6, v + 2, v - 4 if v > 4 else 0)
    cv2.rectangle(bg, (520, 90), (760, 520), (70, 70, 72), -1)      # doorway
    cv2.rectangle(bg, (520, 90), (760, 520), (95, 95, 98), 3)
    cv2.line(bg, (0, 560), (W, 540), (60, 60, 64), 2)               # floor line
    return bg


def draw_walker(img, g, v, dim=False):
    head, eye, upper, lower, feet = parts(g)
    k = 0.55 if dim else 1.0
    c = lambda col: tuple(int(ch * k) for ch in col)
    rect(img, (g["x"] + g["w"] * 0.05, g["y"] + g["h"] * 0.14, g["w"] * 0.9, g["h"] * 0.78), c(v["tint"]))  # body
    rect(img, head, c((150, 150, 155)))
    if v["upper"]: rect(img, upper, c(COLOURS[v["upper"]]))
    if v["lower"]: rect(img, lower, c(COLOURS[v["lower"]]))
    if v["feet"]: rect(img, feet, c(COLOURS[v["feet"]]))
    if v["eye"] == "eyeshield_proper": rect(img, eye, c(COLOURS["eyeshield_proper"]))
    if v["eye"] == "eyeshield_improper":  # pushed up onto the forehead
        rect(img, (eye[0], head[1] - eye[3] * 0.3, eye[2], eye[3]), c(COLOURS["eyeshield_improper"]))


def boxes_for(g, v, track, subject):
    out = [{"track": track, "subject": subject, "cls": "person", "conf": 0.96, "box": norm((g["x"], g["y"], g["w"], g["h"]))}]
    head, eye, upper, lower, feet = parts(g)
    if v["eye"] == "eyeshield_proper":
        out.append({"track": track, "cls": v["eye"], "conf": 0.84, "box": norm(eye)})
    elif v["eye"] == "eyeshield_improper":
        out.append({"track": track, "cls": v["eye"], "conf": 0.79, "box": norm((eye[0], head[1] - eye[3] * 0.3, eye[2], eye[3]))})
    for key, b, conf in (("upper", upper, 0.91), ("lower", lower, 0.89), ("feet", feet, 0.77)):
        if v[key]:
            out.append({"track": track, "cls": v[key], "conf": conf, "box": norm(b)})
    return out


def make(name, v, out_dir, ffmpeg):
    bg = background()
    frames_json = []
    mp4 = out_dir / f"{name}.mp4"
    cmd = [ffmpeg, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS),
           "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-pix_fmt", "yuv420p",
           "-movflags", "+faststart", str(mp4)]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    n = int(DURATION_MS / 1000 * FPS)
    small = v.get("small")
    for i in range(n):
        t = round(i * 1000 / FPS)
        img = bg.copy()
        boxes = []
        if v.get("second"):  # a person crossing far behind, right → left
            g2 = walker_geom(t, 300, 4200, 1150, 150, 500, 210, 230)
            if g2:
                draw_walker(img, g2, VARIANTS["walkby-compliant"], dim=True)
                boxes += boxes_for(g2, VARIANTS["walkby-compliant"], 2, False)
        # the subject: enters ~0.6 s, tracked from OFFSET_MS, walks toward the camera
        g = walker_geom(t, 600, 4100, 180, 1050, 690, 260 if not small else 150, 600 if not small else 220)
        if g:
            draw_walker(img, g, v)
            if t >= OFFSET_MS - 200:  # detector picks it up just before the event start
                boxes = boxes_for(g, v, 1, True) + boxes
        cv2.putText(img, "SYNTHETIC FIXTURE - no real people", (24, 40), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (210, 210, 210), 2, cv2.LINE_AA)
        cv2.putText(img, f"CAM 1  t={t / 1000:4.2f}s", (W - 270, H - 24), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (200, 200, 200), 2, cv2.LINE_AA)
        proc.stdin.write(img.tobytes())
        frames_json.append({"t_ms": t, "boxes": boxes})
    proc.stdin.close()
    if proc.wait() != 0:
        raise SystemExit(f"ffmpeg failed for {name}")
    doc = {"version": 1, "fps": FPS, "width": W, "height": H, "duration_ms": DURATION_MS,
           "clip_offset_ms": OFFSET_MS, "synthetic": True, "frames": frames_json}
    (out_dir / f"{name}.json").write_text(json.dumps(doc, separators=(",", ":")))
    print(f"{name}: {mp4.stat().st_size // 1024} KB, {n} frames")


def main():
    default = Path(os.environ.get("CLIPS_DIR", Path(__file__).resolve().parents[2] / "data" / "clips")) / "fixtures"
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=default)
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    for name, v in VARIANTS.items():
        make(name, v, a.out, ffmpeg)
    print(f"wrote {len(VARIANTS)} clips to {a.out}")


if __name__ == "__main__":
    main()
