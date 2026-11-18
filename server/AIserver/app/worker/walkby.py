"""Person tracks -> walk-bys (S3.0c). No model, no DB: fed by engines.analyze() output per frame.

- Tracking: SORT (app/tracking.py) on the PPE model's PERSON boxes over consecutive decoded frames (R-14
  gives every frame, so IoU tracking holds, D-17 ruling). One tracker per motion stretch.
- D-16: items and faces are assigned to the person box that holds them (persons.py); PPE is aggregated
  per category over the whole track.
- D-18: with a per-camera entrance region (region.py), only tracks whose feet entered it are walk-bys.
- Identity input, quality gate (§4c, S3.7): a face counts only if it is >= MIN_FACE_PX wide, the detector
  is >= MIN_DET_SCORE sure, the FACE crop (not the whole frame, D-20) is sharp enough and |yaw| <= MAX_YAW.
  Gated faces are ranked by quality.frame_quality_score on the face crop; the top K are kept (bounded
  memory) and their rank-weighted mean embedding decides identity (one good frame is enough).
  All four gate values are UNCALIBRATED starting points from SYSTEM-ANALYSIS §4c; S5.3 measures them.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field

import numpy as np

from app import quality
from app.reliability import PRESENCE_MIN_FRAMES
from app.tracking import Sort
from app.worker import persons
from app.worker import region as region_mod

MIN_FACE_PX = float(os.getenv("MIN_FACE_PX", "50"))
MIN_DET_SCORE = float(os.getenv("MIN_FACE_DET_SCORE", str(quality.MIN_DET_SCORE)))
FACE_MIN_BLUR = float(os.getenv("FACE_MIN_BLUR", "40"))
MAX_YAW = float(os.getenv("MAX_FACE_YAW", "45"))
TOP_K = int(os.getenv("IDENTITY_TOP_K", "3"))
TRACK_MAX_AGE_S = float(os.getenv("TRACK_MAX_AGE_S", "0.7"))


def _crop(frame: np.ndarray, box, pad: float = 0.0) -> np.ndarray:
    h, w = frame.shape[:2]
    x1, y1, x2, y2 = box
    px, py = (x2 - x1) * pad, (y2 - y1) * pad
    a, b = max(0, int(x1 - px)), max(0, int(y1 - py))
    c, d = min(w, int(x2 + px)), min(h, int(y2 + py))
    return frame[b:d, a:c].copy()


def gate(face: dict, face_crop: np.ndarray) -> str | None:
    """None if this face may decide identity, else the reason it may not."""
    if face["box"][2] - face["box"][0] < MIN_FACE_PX:
        return "small"
    if face["det_score"] < MIN_DET_SCORE:
        return "det_score"
    if face_crop.size == 0 or quality.blur_score(face_crop) < FACE_MIN_BLUR:
        return "blur"
    pose = face.get("pose")
    if pose is not None and abs(pose["yaw"]) > MAX_YAW:
        return "yaw"
    return None


@dataclass
class Walker:
    track: int
    first_box: list[float] | None = None                # for the idempotency key (2 walkers can start together)
    times: list[float] = field(default_factory=list)
    cats: list[dict] = field(default_factory=list)
    faces: list[tuple] = field(default_factory=list)   # (score, embedding, face_crop, person_crop), best first
    rejected: dict = field(default_factory=dict)       # gate reason -> count (logs)
    max_face_px: float = 0.0                            # widest face box seen on this walker, gated or not (calibration)
    in_region: int = 0                                  # frames with the foot point inside the entrance region (D-18)

    @property
    def t0(self) -> float:
        return self.times[0]

    @property
    def t1(self) -> float:
        return self.times[-1]

    def ppe(self) -> tuple[str, list[str]]:
        return persons.aggregate_track(self.cats)

    def identity_embedding(self) -> list[float] | None:
        """Rank-weighted mean of the top-K gated embeddings (K, K-1, ..., 1), re-normalised."""
        if not self.faces:
            return None
        vecs = np.array([f[1] for f in self.faces], dtype=np.float64)
        wts = np.arange(len(vecs), 0, -1, dtype=np.float64)[:, None]
        m = (vecs * wts).sum(0)
        return (m / (np.linalg.norm(m) + 1e-12)).tolist()

    def best_crops(self):
        return (self.faces[0][2], self.faces[0][3]) if self.faces else (None, None)


class StretchTracker:
    """One motion stretch: feed frames in time order, then walkers() + timeline for the box JSON."""

    def __init__(self, fps: float, region=None):
        self.region = region
        self.sort = Sort(max_age=max(1, int(round(fps * TRACK_MAX_AGE_S))), iou_threshold=0.2)
        self.walkers_by_track: dict[int, Walker] = {}
        self.timeline: list[tuple[float, list[dict]]] = []   # (t, [{track, box, conf, items}]) per frame
        self.size: tuple[int, int] | None = None

    def update(self, t: float, frame: np.ndarray, dets: list[dict], faces: list[dict]) -> None:
        self.size = (frame.shape[1], frame.shape[0])
        people = [d for d in dets if d["cls"] == "person"]
        boxes = [p["box"] for p in people]
        items = [d for d in dets if d["cls"] != "person"]
        cats = persons.frame_items_by_person(boxes, items)
        owned: list[list[dict]] = [[] for _ in boxes]
        for it in items:
            i = persons.owner(it["box"], boxes)
            if i is not None:
                owned[i].append(it)
        face_of: dict[int, dict] = {}
        for f in faces:
            i = persons.face_owner(f["box"], boxes)
            if i is not None and (i not in face_of or f["box"][2] - f["box"][0] > face_of[i]["box"][2] - face_of[i]["box"][0]):
                face_of[i] = f
        visible = []
        for u in self.sort.update(boxes):
            di = u.detection_index
            if di is None or u.bbox is None:
                continue
            w = self.walkers_by_track.setdefault(u.track_id, Walker(u.track_id))
            if w.times and w.times[-1] == t:
                continue
            if w.first_box is None:
                w.first_box = boxes[di]
            w.times.append(t)
            w.cats.append(cats[di])
            if self.region is None or region_mod.foot_inside(boxes[di], self.region, *self.size):
                w.in_region += 1
            visible.append({"track": u.track_id, "box": boxes[di], "conf": people[di]["conf"], "items": owned[di]})
            f = face_of.get(di)
            if f is not None:
                fc = _crop(frame, f["box"])
                w.max_face_px = max(w.max_face_px, float(f["box"][2] - f["box"][0]))
                why = gate(f, fc)
                if why:
                    w.rejected[why] = w.rejected.get(why, 0) + 1
                else:
                    score = quality.frame_quality_score(fc, f["det_score"], f.get("pose"))
                    w.faces.append((score, f["embedding"], _crop(frame, f["box"], 0.15), _crop(frame, boxes[di], 0.1)))
                    w.faces.sort(key=lambda x: -x[0])
                    del w.faces[TOP_K:]
        self.timeline.append((t, visible))

    def walkers(self, min_frames: int = PRESENCE_MIN_FRAMES) -> list[Walker]:
        """Tracks seen on >= min_frames frames (Fix 1's presence rule) whose feet entered the camera's entrance
        region (D-18; no region = all), oldest first."""
        return sorted((w for w in self.walkers_by_track.values()
                       if len(w.times) >= min_frames and w.in_region >= region_mod.REGION_MIN_FRAMES), key=lambda w: w.t0)

    def outside_region(self, min_frames: int = PRESENCE_MIN_FRAMES) -> list[Walker]:
        """Tracks long enough to be walk-bys that never entered the region (dropped; logged / eval only)."""
        return sorted((w for w in self.walkers_by_track.values()
                       if len(w.times) >= min_frames and w.in_region < region_mod.REGION_MIN_FRAMES), key=lambda w: w.t0)

    def box_json(self, subject: int, c0: float, c1: float, fps: float) -> dict:
        """Box-JSON contract v1 (scripts/make_fixture_clips.py) for a clip covering [c0, c1) of the segment."""
        W, H = self.size

        def norm(b):
            return [round(max(0.0, b[0] / W), 4), round(max(0.0, b[1] / H), 4),
                    round((b[2] - b[0]) / W, 4), round((b[3] - b[1]) / H, 4)]
        out = []
        for t, vis in self.timeline:
            if not (c0 <= t < c1):
                continue
            boxes = []
            for v in vis:
                is_subject = v["track"] == subject
                boxes.append({"track": v["track"], "subject": is_subject, "cls": "person",
                              "conf": round(float(v["conf"]), 3), "box": norm(v["box"])})
                boxes += [{"track": v["track"], "cls": it["cls"], "conf": round(float(it["conf"]), 3),
                           "box": norm(it["box"])} for it in v["items"]]
            out.append({"t_ms": int(round((t - c0) * 1000)), "boxes": boxes})
        return {"version": 1, "fps": fps, "width": W, "height": H, "duration_ms": int(round((c1 - c0) * 1000)),
                "frames": out}
