"""
SafeWatch — lightweight SORT (Simple Online and Realtime Tracking) for
grouping face detections into tracklets across consecutive frames.

SAFEWATCH_MODEL_TRAINING.md C1a: "run a lightweight tracker -- SORT (Simple
Online and Realtime Tracking, IoU-based, cheap, no extra model needed) is
the specific algorithm most commonly used for exactly this -- to group a
walking student's detections across consecutive frames into one tracklet,
then make a single recognition decision per tracklet instead of per frame.
One good frame out of six beats gambling on whichever frame happened to
fire."

Algorithm structure follows the well-known SORT reference approach (Bewley
et al., "Simple Online and Realtime Tracking," 2016; a constant-velocity
Kalman filter per track in [center_x, center_y, area, aspect_ratio] state
space, matched to new detections each frame via IoU + the Hungarian
algorithm) -- reimplemented here directly against scipy's
linear_sum_assignment and plain numpy (no filterpy dependency) rather than
vendoring the reference code, since the algorithm itself is well-documented
and small enough to write correctly and keep fully under this project's own
test coverage.

One deliberate adaptation for this use case, worth stating explicitly: the
reference SORT algorithm assumes dense video (near-continuous frames,
small motion between them, so the constant-velocity Kalman prediction is
meaningful). SafeWatch's camera agent posts frames on an interval that can
be seconds apart, not video-frame-rate -- the Kalman motion model will
contribute less here than in the reference use case, and IoU-based
association becomes the load-bearing part of the match. This is exactly
why C1a's step 8 (adaptive sampling -- a faster burst when motion/a person
is first detected) matters: tracklets formed from widely-spaced frames
will simply fail to associate (a person can walk clean out of their
previous bbox between two 2-second-apart frames), and no tracking
algorithm fixes that on its own.
"""

from dataclasses import dataclass, field

import numpy as np
from scipy.optimize import linear_sum_assignment


def _bbox_to_state(bbox: list[float]) -> np.ndarray:
    """[x1,y1,x2,y2] -> [cx, cy, area, aspect_ratio], column vector."""
    x1, y1, x2, y2 = bbox
    w, h = x2 - x1, y2 - y1
    cx, cy = x1 + w / 2.0, y1 + h / 2.0
    area = w * h
    r = w / h if h != 0 else 0.0
    return np.array([[cx], [cy], [area], [r]], dtype=np.float64)


def _state_to_bbox(state: np.ndarray) -> list[float]:
    """[cx, cy, area, aspect_ratio] (flat) -> [x1,y1,x2,y2]."""
    cx, cy, area, r = state[0], state[1], state[2], state[3]
    w = np.sqrt(max(area * r, 0.0))
    h = area / w if w > 1e-6 else 0.0
    return [cx - w / 2.0, cy - h / 2.0, cx + w / 2.0, cy + h / 2.0]


def iou(bb1: list[float], bb2: list[float]) -> float:
    xx1, yy1 = max(bb1[0], bb2[0]), max(bb1[1], bb2[1])
    xx2, yy2 = min(bb1[2], bb2[2]), min(bb1[3], bb2[3])
    inter = max(0.0, xx2 - xx1) * max(0.0, yy2 - yy1)
    area1 = max(0.0, bb1[2] - bb1[0]) * max(0.0, bb1[3] - bb1[1])
    area2 = max(0.0, bb2[2] - bb2[0]) * max(0.0, bb2[3] - bb2[1])
    union = area1 + area2 - inter
    return inter / union if union > 0 else 0.0


class KalmanBoxTracker:
    """One tracked face. State: [cx, cy, area, aspect_ratio, cx_dot, cy_dot,
    area_dot] -- aspect ratio assumed constant (a face's box shape doesn't
    change much frame to frame the way its position/size does)."""

    _next_id = 0

    def __init__(self, bbox: list[float], detection_index: int):
        self.dt = 1.0
        self.F = np.eye(7)
        for i in range(3):
            self.F[i, i + 4] = self.dt
        self.H = np.zeros((4, 7))
        for i in range(4):
            self.H[i, i] = 1.0

        self.P = np.eye(7) * 10.0
        self.P[4:, 4:] *= 1000.0  # high initial uncertainty on velocity
        self.Q = np.eye(7) * 0.01
        self.Q[4:, 4:] *= 0.01
        self.R = np.eye(4) * 1.0

        self.x = np.zeros((7, 1))
        self.x[:4] = _bbox_to_state(bbox)

        self.id = KalmanBoxTracker._next_id
        KalmanBoxTracker._next_id += 1
        self.time_since_update = 0
        self.hits = 1
        self.age = 0
        self.last_detection_index: int | None = detection_index

    def predict(self) -> list[float]:
        self.x = self.F @ self.x
        self.P = self.F @ self.P @ self.F.T + self.Q
        self.age += 1
        self.time_since_update += 1
        self.last_detection_index = None
        return _state_to_bbox(self.x.flatten())

    def update(self, bbox: list[float], detection_index: int) -> None:
        z = _bbox_to_state(bbox)
        y = z - (self.H @ self.x)
        S = self.H @ self.P @ self.H.T + self.R
        K = self.P @ self.H.T @ np.linalg.inv(S)
        self.x = self.x + K @ y
        self.P = (np.eye(7) - K @ self.H) @ self.P

        self.time_since_update = 0
        self.hits += 1
        self.last_detection_index = detection_index

    def current_bbox(self) -> list[float]:
        return _state_to_bbox(self.x.flatten())


def _associate(
    detections: list[list[float]], predicted_boxes: list[list[float]], iou_threshold: float
) -> tuple[list[tuple[int, int]], list[int], list[int]]:
    """Returns (matches [(det_idx, trk_idx), ...], unmatched_det_indices, unmatched_trk_indices)."""
    if not predicted_boxes or not detections:
        return [], list(range(len(detections))), list(range(len(predicted_boxes)))

    iou_matrix = np.zeros((len(detections), len(predicted_boxes)), dtype=np.float64)
    for d, det in enumerate(detections):
        for t, trk in enumerate(predicted_boxes):
            iou_matrix[d, t] = iou(det, trk)

    row_ind, col_ind = linear_sum_assignment(-iou_matrix)  # maximize total IoU

    matches, matched_d, matched_t = [], set(), set()
    for r, c in zip(row_ind, col_ind):
        if iou_matrix[r, c] >= iou_threshold:
            matches.append((int(r), int(c)))
            matched_d.add(int(r))
            matched_t.add(int(c))

    unmatched_d = [d for d in range(len(detections)) if d not in matched_d]
    unmatched_t = [t for t in range(len(predicted_boxes)) if t not in matched_t]
    return matches, unmatched_d, unmatched_t


@dataclass
class TrackUpdate:
    track_id: int
    bbox: list[float]
    detection_index: int | None  # index into this frame's detections, or None if unmatched this frame
    is_new: bool


class Sort:
    """One instance per camera -- tracklets from different cameras must
    never mix. Call update(detections) once per processed frame with this
    frame's face bboxes ([x1,y1,x2,y2] each); returns the active tracks."""

    def __init__(self, max_age: int = 3, iou_threshold: float = 0.2):
        # max_age is in *frames*, not seconds -- with a sparse posting
        # interval (see module docstring), 3 missed frames can already be
        # many seconds of real time. Tune alongside the camera agent's
        # actual interval, not left at a video-framerate-tuned default.
        self.max_age = max_age
        self.iou_threshold = iou_threshold
        self.trackers: list[KalmanBoxTracker] = []

    def update(self, detections: list[list[float]]) -> list[TrackUpdate]:
        predicted = [trk.predict() for trk in self.trackers]

        matches, unmatched_dets, unmatched_trks = _associate(detections, predicted, self.iou_threshold)

        for d, t in matches:
            self.trackers[t].update(detections[d], d)

        for d in unmatched_dets:
            self.trackers.append(KalmanBoxTracker(detections[d], d))

        results = [
            TrackUpdate(track_id=trk.id, bbox=trk.current_bbox(),
                        detection_index=trk.last_detection_index, is_new=(trk.hits == 1 and trk.age == 1))
            for trk in self.trackers
        ]

        self.trackers = [trk for trk in self.trackers if trk.time_since_update < self.max_age]

        return results
