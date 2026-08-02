"""
SafeWatch — person-presence tracking, independent of face detection.

SAFEWATCH_DETECTION_RELIABILITY.md Fix 1, applied to the one case the
face-tracklet mechanism (app.tracklet) doesn't cover: a person visible in
frame with no face detected at all (facing away, too far, occluded) still
needs multi-frame confirmation before an unsupervised-violation alert fires.
Previously (main.py) that path reacted to a single frame's PPE result with
no confirmation step -- the exact single-frame-flicker problem the doc leads
with.

Reuses the same app.tracking.Sort tracker as the face tracklets, tracking
the PPE detector's own "person" class box instead of a face box. One
tracker per camera_id, same pattern as TrackletManager. Person boxes are fed
in on EVERY frame (not just faceless ones) so a track survives a person
briefly glancing toward the camera -- `had_face` is recorded per frame
(frame-level, same simplification the PPE result itself already uses: "PPE
detection runs on the whole frame, so every face detected in the same frame
shares the same PPE result") so a confirmed track can still tell whether
identity was ever plausibly available for it via the face pipeline instead.
"""

from dataclasses import dataclass, field

from app.tracking import Sort
from app.reliability import PRESENCE_MIN_FRAMES, aggregate_ppe_status


@dataclass
class _PersonFrame:
    ppe_status: str
    violations: list[str]
    had_face: bool
    image_bytes: bytes
    detected_at: float


@dataclass
class _CameraPersonTracker:
    sort: Sort = field(default_factory=Sort)
    frames_by_track: dict[int, list[_PersonFrame]] = field(default_factory=dict)
    confirmed: set[int] = field(default_factory=set)


@dataclass
class ConfirmedPresence:
    camera_id: int
    track_id: int
    ppe_status: str
    violations: list[str]
    image_bytes: bytes
    frame_count: int
    all_frames_faceless: bool  # every frame in this track had zero faces detected


class PersonPresenceTracker:
    """Tracks person-class boxes so presence- or violation-driven actions
    only fire once a track has held for PRESENCE_MIN_FRAMES consecutive
    frames -- a single-frame flicker (a shadow, a reflection, a coat hook)
    never reaches this."""

    def __init__(self):
        self._cameras: dict[int, _CameraPersonTracker] = {}

    def _camera(self, camera_id: int) -> _CameraPersonTracker:
        if camera_id not in self._cameras:
            self._cameras[camera_id] = _CameraPersonTracker()
        return self._cameras[camera_id]

    def update(
        self,
        camera_id: int,
        person_boxes: list[dict],  # each {x, y, width, height}
        ppe_status: str,
        violations: list[str],
        had_face: bool,
        image_bytes: bytes,
        now: float,
    ) -> list[ConfirmedPresence]:
        """Returns tracks that JUST crossed PRESENCE_MIN_FRAMES on this
        call -- callers fire exactly one action per confirmed presence, not
        one per frame after confirmation."""
        cam = self._camera(camera_id)

        bboxes = [[b["x"], b["y"], b["x"] + b["width"], b["y"] + b["height"]] for b in person_boxes]
        updates = cam.sort.update(bboxes)

        newly_confirmed = []
        active_ids = set()
        for u in updates:
            active_ids.add(u.track_id)
            if u.detection_index is None:
                continue
            cam.frames_by_track.setdefault(u.track_id, []).append(_PersonFrame(
                ppe_status=ppe_status, violations=violations, had_face=had_face,
                image_bytes=image_bytes, detected_at=now,
            ))

            records = cam.frames_by_track[u.track_id]
            if len(records) >= PRESENCE_MIN_FRAMES and u.track_id not in cam.confirmed:
                cam.confirmed.add(u.track_id)
                agg_status, agg_violations = aggregate_ppe_status(
                    [r.ppe_status for r in records], [r.violations for r in records]
                )
                newly_confirmed.append(ConfirmedPresence(
                    camera_id=camera_id,
                    track_id=u.track_id,
                    ppe_status=agg_status,
                    violations=agg_violations,
                    image_bytes=records[-1].image_bytes,
                    frame_count=len(records),
                    all_frames_faceless=all(not r.had_face for r in records),
                ))

        # Drop bookkeeping for tracks SORT has stopped reporting (person
        # left, or tracking lost them) -- same cleanup TrackletManager does
        # for face tracklets, just without a "finalize and identify" step
        # since there's no identity concept here.
        ended = set(cam.frames_by_track) - active_ids
        for track_id in ended:
            cam.frames_by_track.pop(track_id, None)
            cam.confirmed.discard(track_id)

        return newly_confirmed
