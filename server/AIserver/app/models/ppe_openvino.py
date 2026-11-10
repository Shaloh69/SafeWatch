"""Torch-free PPE detection on OpenVINO (worker cost lever, measured 2026-11-10: ~2.5x faster YOLO on the laptop CPU,
~0.5 GB for the runtime instead of ~0.73 GB for torch + ultralytics).

The SAME trained weights (models/ppe.pt) exported once with ultralytics:
    yolo export model=ppe.pt format=openvino imgsz=1280            -> ppe_openvino_model/ (xml, bin, metadata.yaml)
YOLO26 exports end-to-end: the graph outputs [1, 300, 6] = (x1, y1, x2, y2, score, class) in letterboxed input pixels,
already de-duplicated, so there is no NMS here: letterbox -> infer -> threshold -> un-letterbox.

Thresholds are PPEDetector's exactly: a box survives if score >= PER_CLASS_CONFIDENCE_THRESHOLDS.get(class, conf)
(all UNCALIBRATED, CLAUDE.md). The class list is checked against ppe_taxonomy.json at load (S4.2), like PPEDetector.
detect_array() returns the same {"detections": [{class, confidence, bbox{x,y,width,height}, is_violation}]} shape, so
the worker's RealEngines can use either backend (PPE_BACKEND=openvino is the default since R-29; the folder is
OPENVINO_MODEL_DIR, else <MODEL_PATH without .pt>_openvino_model: see engines.openvino_model_dir).
"""
from __future__ import annotations

import glob
import logging
import os

import cv2
import numpy as np

from app.models.ppe_classes import CLASSES, PER_CLASS_CONFIDENCE_THRESHOLDS, VIOLATION_CLASSES, check_model_names

logger = logging.getLogger(__name__)
PAD = 114   # ultralytics LetterBox fill


def letterbox(img: np.ndarray, size: int):
    """BGR HxWx3 -> (1x3xSxS float32 RGB 0..1, scale r, (pad_w, pad_h)), centred like ultralytics LetterBox."""
    h, w = img.shape[:2]
    r = min(size / h, size / w)
    nw, nh = int(round(w * r)), int(round(h * r))
    pw, ph = (size - nw) // 2, (size - nh) // 2
    canvas = np.full((size, size, 3), PAD, np.uint8)
    canvas[ph:ph + nh, pw:pw + nw] = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_LINEAR) if (nw, nh) != (w, h) else img
    x = canvas[:, :, ::-1].transpose(2, 0, 1)[None].astype(np.float32) / 255.0
    return np.ascontiguousarray(x), r, (pw, ph)


def decode(out: np.ndarray, r: float, pad: tuple[int, int], w: int, h: int, conf: float) -> list[dict]:
    """End-to-end output [1, N, 6] -> detections in ORIGINAL pixels, filtered by the per-class thresholds."""
    dets = []
    for x1, y1, x2, y2, score, cls in out[0]:
        ci = int(cls)
        if not 0 <= ci < len(CLASSES):
            continue
        label = CLASSES[ci]
        if float(score) < PER_CLASS_CONFIDENCE_THRESHOLDS.get(label, conf):
            continue
        bx1 = min(max((float(x1) - pad[0]) / r, 0.0), w); by1 = min(max((float(y1) - pad[1]) / r, 0.0), h)
        bx2 = min(max((float(x2) - pad[0]) / r, 0.0), w); by2 = min(max((float(y2) - pad[1]) / r, 0.0), h)
        if bx2 <= bx1 or by2 <= by1:
            continue
        dets.append({"class": label, "confidence": round(float(score), 3),
                     "bbox": {"x": int(round(bx1)), "y": int(round(by1)), "width": int(round(bx2 - bx1)), "height": int(round(by2 - by1))},
                     "is_violation": label in VIOLATION_CLASSES})
    return dets


class OpenVinoPPE:
    def __init__(self, model_dir: str, confidence: float = 0.5):
        import openvino as ov
        import yaml
        xml = glob.glob(os.path.join(model_dir, "*.xml"))
        if not xml:
            raise RuntimeError(
                f"No OpenVINO model (.xml) in {model_dir}. Export it once from the trained weights "
                f"(yolo export model=models/ppe.pt format=openvino imgsz=1280) or set PPE_BACKEND=pytorch")
        meta = yaml.safe_load(open(os.path.join(model_dir, "metadata.yaml"), encoding="utf-8"))
        check_model_names(meta["names"])                       # S4.2: refuse a model on another taxonomy
        if not meta.get("end2end", False):
            raise RuntimeError("OpenVINO PPE model must be an end-to-end (NMS-free) YOLO26 export")
        self.size = int(meta["imgsz"][0])
        self.confidence = confidence
        cfg = {"PERFORMANCE_HINT": "LATENCY"}
        if os.getenv("OV_THREADS"):
            cfg["INFERENCE_NUM_THREADS"] = int(os.environ["OV_THREADS"])
        self.model = ov.Core().compile_model(xml[0], "CPU", cfg)
        logger.info(f"PPE model (OpenVINO) loaded from {model_dir}, imgsz {self.size}")

    def detect_array(self, image: np.ndarray, confidence: float | None = None) -> dict:
        conf = confidence if confidence is not None else self.confidence
        x, r, pad = letterbox(image, self.size)
        out = next(iter(self.model(x).values()))
        return {"detections": decode(out, r, pad, image.shape[1], image.shape[0], conf)}
