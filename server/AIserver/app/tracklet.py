"""
SafeWatch — per-camera tracklet management.

SAFEWATCH_MODEL_TRAINING.md C1a: ties app.tracking's SORT tracker together
with app.quality's frame-scoring to produce ONE recognition decision per
tracklet (a person's continuous run of detections) instead of judging every
frame independently. "One good frame out of six beats gambling on whichever
frame happened to fire."

Lifecycle, per camera:
  1. Each processed frame's detected faces get fed into that camera's SORT
     tracker (app.tracking.Sort) as bboxes.
  2. For every track SORT reports as matched this frame, this module records
     that frame's (embedding, quality score, pose) against the track's ID.
  3. When SORT stops reporting a track as active (the person left frame, or
     tracking lost them for too many frames), that track's accumulated
     frames are finalized: the single best-scoring frame's embedding is
     handed back for identification, and the accumulated data is discarded.
     This is the ONE point recognition/attendance-logging happens for that
     person's visit, not once per frame.

One tracker instance per camera_id is required -- tracklets from different
cameras must never be associated with each other. TrackletManager owns that
per-camera registry so main.py doesn't have to.
"""

from dataclasses import dataclass, field

from app.quality import frame_quality_score
from app.tracking import Sort


@dataclass
class FrameRecord:
    embedding: list[float]
    quality_score: float
    detected_at: float  # time.time() when this frame was processed
    # Carried per-frame (not just per-tracklet) so the eventually-finalized
    # tracklet can use the PPE status / raw image from the SAME frame its
    # identity was confirmed from -- a tracklet often finalizes on a LATER
    # frame (or an empty one, once the person's no longer even in view) than
    # the frame that actually won on quality, so these can't be read from
    # "whatever the current frame's ppe_result is" at finalization time.
    ppe_status: str
    violations: list[str]
    image_bytes: bytes


@dataclass
class FinalizedTracklet:
    camera_id: int
    track_id: int
    best_embedding: list[float]
    best_quality_score: float
    best_ppe_status: str
    best_violations: list[str]
    best_image_bytes: bytes
    frame_count: int
    first_seen: float
    last_seen: float


@dataclass
class _CameraTracker:
    sort: Sort = field(default_factory=Sort)
    frames_by_track: dict[int, list[FrameRecord]] = field(default_factory=dict)
    previously_active: set[int] = field(default_factory=set)


class TrackletManager:
    def __init__(self):
        self._cameras: dict[int, _CameraTracker] = {}

    def _camera(self, camera_id: int) -> _CameraTracker:
        if camera_id not in self._cameras:
            self._cameras[camera_id] = _CameraTracker()
        return self._cameras[camera_id]

    def update(
        self,
        camera_id: int,
        detections: list[dict],
        now: float,
    ) -> list[FinalizedTracklet]:
        """`detections`: this frame's faces, each a dict with `bbox`
        ({x,y,width,height}), `embedding`, `confidence`, `pose`,
        `image_bgr` (for blur scoring), `image_bytes` (for eventual clip/
        thumbnail upload), `ppe_status`, and `violations` (this frame's PPE
        result -- PPE detection runs on the whole frame, so every face
        detected in the same frame shares the same PPE result). Returns
        tracklets that just finished (ready for a single identification
        decision) -- usually empty on most calls, populated only when
        someone's track just ended."""
        cam = self._camera(camera_id)

        bboxes = [
            [d["bbox"]["x"], d["bbox"]["y"],
             d["bbox"]["x"] + d["bbox"]["width"], d["bbox"]["y"] + d["bbox"]["height"]]
            for d in detections
        ]
        updates = cam.sort.update(bboxes)

        currently_active = set()
        for u in updates:
            currently_active.add(u.track_id)
            if u.detection_index is None:
                continue  # this track wasn't matched to a detection this frame (briefly occluded)
            det = detections[u.detection_index]
            score = frame_quality_score(det["image_bgr"], det["confidence"], det["pose"])
            cam.frames_by_track.setdefault(u.track_id, []).append(FrameRecord(
                embedding=det["embedding"], quality_score=score, detected_at=now,
                ppe_status=det["ppe_status"], violations=det["violations"],
                image_bytes=det["image_bytes"],
            ))

        finalized = []
        just_ended = cam.previously_active - currently_active
        for track_id in just_ended:
            records = cam.frames_by_track.pop(track_id, [])
            if not records:
                continue  # a track that never had a single matched frame (shouldn't happen, defensive)
            best = max(records, key=lambda r: r.quality_score)
            finalized.append(FinalizedTracklet(
                camera_id=camera_id,
                track_id=track_id,
                best_ppe_status=best.ppe_status,
                best_violations=best.violations,
                best_image_bytes=best.image_bytes,
                best_embedding=best.embedding,
                best_quality_score=best.quality_score,
                frame_count=len(records),
                first_seen=records[0].detected_at,
                last_seen=records[-1].detected_at,
            ))

        cam.previously_active = currently_active
        return finalized
