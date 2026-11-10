"""What the worker asks of the models, per decoded frame (S3.0c):

    analyze(frame_bgr, t) -> (detections, faces)
      detections: [{cls, conf, box:[x1,y1,x2,y2]}]   PPE model output incl. "person"
      faces:      [{box:[x1,y1,x2,y2], det_score, pose{pitch,yaw,roll}|None, embedding[512]}]

RealEngines: the deployed YOLO PPE model + InsightFace, loaded ONCE per worker process (single worker).
FixtureEngines: replays the ground truth written next to a SYNTHETIC regression video
(scripts/make_regression_video.py), so the regression test runs the whole worker (motion, decode,
tracking, D-16 assignment, identity gate, events, clips, DB) without a model that can see block figures.
Model accuracy is S5's job (real walk-throughs), not this test's.
"""
from __future__ import annotations

import hashlib
import json
import os

import numpy as np


def _xyxy(b: dict) -> list[float]:
    return [b["x"], b["y"], b["x"] + b["width"], b["y"] + b["height"]]


def ppe_backend() -> str:
    """The PPE backend the worker uses: 'openvino' (default, R-29) or 'pytorch'."""
    b = os.getenv("PPE_BACKEND", "openvino").strip().lower()
    if b not in ("openvino", "pytorch"):
        raise ValueError(f"PPE_BACKEND must be openvino or pytorch, not {b!r}")
    return b


def openvino_model_dir() -> str:
    """OPENVINO_MODEL_DIR, else the folder ultralytics' export writes next to MODEL_PATH's .pt
    (models/ppe.pt -> models/ppe_openvino_model), so the worker and the AIserver API can share one .env."""
    if os.getenv("OPENVINO_MODEL_DIR"):
        return os.getenv("OPENVINO_MODEL_DIR")
    mp = os.getenv("MODEL_PATH", "./models/ppe.pt")
    root, ext = os.path.splitext(mp)
    return f"{root}_openvino_model" if ext.lower() == ".pt" else mp


class RealEngines:
    name = "real"

    def __init__(self, model_path: str | None = None, device: str | None = None):
        from app.models.face_recognizer import FaceRecognizer
        device = device or os.getenv("DEVICE", "cpu")
        conf = float(os.getenv("CONFIDENCE_THRESHOLD", "0.5"))
        # PPE_BACKEND (R-29, user 2026-11-10: OpenVINO is the default): the same ppe.pt weights exported to OpenVINO
        # (MODEL_PATH = the ppe_openvino_model folder), torch-free, 1.4-2.2x faster on real footage, 90.9% detection
        # parity with PyTorch (0081). PPE_BACKEND=pytorch keeps the ultralytics path (MODEL_PATH = ppe.pt).
        self.backend = ppe_backend()
        if self.backend == "openvino":
            from app.models.ppe_openvino import OpenVinoPPE
            self.model_path = model_path or openvino_model_dir()
            self.ppe = OpenVinoPPE(self.model_path, conf)
        else:
            from app.models.ppe_detector import PPEDetector
            self.model_path = model_path or os.getenv("MODEL_PATH", "./models/ppe.pt")
            self.ppe = PPEDetector(self.model_path, device, conf)
        self.faces = FaceRecognizer(device=device, allowed_modules=["detection", "landmark_3d_68", "recognition"])

    def analyze(self, frame: np.ndarray, t: float):
        r = self.ppe.detect_array(frame)
        dets = [{"cls": d["class"], "conf": d["confidence"], "box": _xyxy(d["bbox"])} for d in r["detections"]]
        faces = []
        if any(d["cls"] == "person" for d in dets):   # faces only matter inside a person box (D-16)
            box = face_crop_box(dets, frame.shape) if FACE_CROP == "persons" else None
            ox, oy = (box[0], box[1]) if box else (0, 0)
            img = frame[box[1]:box[3], box[0]:box[2]] if box else frame
            for f in _extract(self.faces, img, ox, oy):
                b = f["bbox"]   # crop pixels -> frame pixels: the identity gate (MIN_FACE_PX) stays in frame pixels
                faces.append({"box": [b["x"] + ox, b["y"] + oy, b["x"] + ox + b["width"], b["y"] + oy + b["height"]],
                              "det_score": f["confidence"], "pose": f["pose"], "embedding": f["embedding"]})
            faces = [{**f, "box": [float(v) for v in f["box"]]} for f in faces]
        return dets, faces


# D-18 (open half, measured 2026-11-11 on the kiosk): SCRFD letterboxes its input to det_size 640, so a 38 px face in a
# 1080p frame reaches it at ~13 px, under its ~16 px floor: walkers' faces (34-41 px in 0084) are never found.
# FACE_CROP=persons: ONE face-detector pass on the union of the person boxes' upper halves (heads), padded, at native
# resolution: same cost (det_size fixed), faces scaled up by 1920 / crop side, never smaller than without it.
# DEFAULT since 2026-11-11, measured on real footage (0084, 465 frames, 19 walkers, eval_video on gk): faces found
# 248 -> 294, walkers with a face found 10 -> 16, gated 14 -> 15, 1.0 vs 0.99 s/frame. Most finds stay under the
# uncalibrated MIN_FACE_PX=50 gate (252 "small" rejects): calibration on the deployment camera decides that, not this.
FACE_CROP = os.getenv("FACE_CROP", "persons").strip().lower()
if FACE_CROP not in ("off", "persons"):
    raise ValueError(f"FACE_CROP={FACE_CROP!r}: expected 'off' or 'persons'")


def face_crop_box(dets: list[dict], shape, pad: float = 0.1):
    """(x1, y1, x2, y2) in frame pixels covering every person's upper half, padded and clipped; None without persons."""
    persons = [d["box"] for d in dets if d["cls"] == "person"]
    if not persons:
        return None
    h, w = shape[:2]
    x1, x2 = min(b[0] for b in persons), max(b[2] for b in persons)
    y1, y2 = min(b[1] for b in persons), max(b[1] + (b[3] - b[1]) * 0.5 for b in persons)
    px, py = (x2 - x1) * pad, (y2 - y1) * pad
    return int(max(0, x1 - px)), int(max(0, y1 - py)), int(min(w, x2 + px)), int(min(h, y2 + py))


def _extract(faces, img, ox, oy):
    """Faces in `img`'s own pixels (the caller adds the crop origin ox, oy). A seam for the tests."""
    return faces.extract_faces_array(img)


def identity_vector(identity: str) -> list[float]:
    """A deterministic, L2-normalised 512-d stand-in embedding for a SYNTHETIC identity. Two different
    identities are ~orthogonal (cosine distance ~1), far outside the 0.40 / 0.55 bands."""
    seed = int.from_bytes(hashlib.sha256(identity.encode()).digest()[:8], "little")
    v = np.random.default_rng(seed).standard_normal(512)
    return (v / np.linalg.norm(v)).round(6).tolist()


class FixtureEngines:
    name = "fixture"

    def __init__(self, truth_path: str):
        doc = json.loads(open(truth_path, encoding="utf-8").read())
        self.frames = doc["frames"]
        self.times = np.array([f["t"] for f in self.frames])
        self.half = 1.0 / doc["fps"]   # a decoded frame is within one source frame of its truth row
        self._vec: dict[str, list[float]] = {}

    def analyze(self, frame: np.ndarray, t: float):
        i = int(np.abs(self.times - t).argmin())
        if abs(self.times[i] - t) > self.half:
            return [], []
        dets, faces = [], []
        for p in self.frames[i]["people"]:
            dets.append({"cls": "person", "conf": 0.95, "box": p["box"]})
            dets += [{"cls": it["cls"], "conf": 0.85, "box": it["box"]} for it in p["items"]]
            f = p.get("face")
            if f:
                if f["identity"] not in self._vec:
                    self._vec[f["identity"]] = identity_vector(f["identity"])
                faces.append({"box": f["box"], "det_score": f.get("det_score", 0.9),
                              "pose": {"pitch": 0.0, "yaw": f.get("yaw", 0.0), "roll": 0.0},
                              "embedding": self._vec[f["identity"]]})
        return dets, faces
