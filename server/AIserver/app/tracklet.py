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
from typing import Optional

from app.quality import frame_quality_score
from app.reliability import aggregate_ppe_status
from app.tracking import Sort


@dataclass
class FrameRecord:
    embedding: list[float]
    quality_score: float
    detected_at: float  # time.time() when this frame was processed
    # Carried per-frame (not just per-tracklet) for two reasons: the
    # eventually-finalized tracklet's IMAGE comes from the single frame that
    # won on quality (a tracklet often finalizes on a LATER, possibly empty,
    # frame than the one that actually won), and its PPE STATUS is aggregated
    # across every frame's reading (SAFEWATCH_DETECTION_RELIABILITY.md Fix 1
    # -- a single frame's NON_COMPLIANT reading isn't enough to confirm a
    # violation on its own, see app.reliability.aggregate_ppe_status), not
    # just borrowed from whichever frame happened to win on quality.
    ppe_status: str
    violations: list[str]
    image_bytes: bytes
    # SAFEWATCH_MODEL_TRAINING.md C1b: carried per-frame (not just per-
    # tracklet), same reasoning as image_bytes above -- the crops for the
    # eventually-finalized tracklet must come from the SAME frame its
    # identity was confirmed from, not an arbitrary one. person_bbox is the
    # PPE detector's "person" box matched to this face (app.crops), None if
    # no person box was found containing this face.
    face_bbox: dict
    person_bbox: Optional[dict]


@dataclass
class FinalizedTracklet:
    camera_id: int
    track_id: int
    best_embedding: list[float]
    best_quality_score: float
    best_ppe_status: str
    best_violations: list[str]
    best_image_bytes: bytes
    best_face_bbox: dict
    best_person_bbox: Optional[dict]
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
                face_bbox=det["bbox"], person_bbox=det.get("person_bbox"),
            ))

        finalized = []
        just_ended = cam.previously_active - currently_active
        for track_id in just_ended:
            records = cam.frames_by_track.pop(track_id, [])
            if not records:
                continue  # a track that never had a single matched frame (shouldn't happen, defensive)
            best = max(records, key=lambda r: r.quality_score)
            # Identity (embedding/image) still comes from the single
            # best-scoring frame -- but the PPE verdict is aggregated across
            # every frame this tracklet held, not borrowed from whichever
            # frame happened to win on quality (Fix 1: a violation must hold
            # across multiple frames of the same tracklet before it's real).
            agg_status, agg_violations = aggregate_ppe_status(
                [r.ppe_status for r in records], [r.violations for r in records]
            )
            finalized.append(FinalizedTracklet(
                camera_id=camera_id,
                track_id=track_id,
                best_ppe_status=agg_status,
                best_violations=agg_violations,
                best_image_bytes=best.image_bytes,
                best_embedding=best.embedding,
                best_quality_score=best.quality_score,
                best_face_bbox=best.face_bbox,
                best_person_bbox=best.person_bbox,
                frame_count=len(records),
                first_seen=records[0].detected_at,
                last_seen=records[-1].detected_at,
            ))

        cam.previously_active = currently_active
        return finalized
