"""S3.7 quality gate (§4c): a face below MIN_FACE_PX never decides identity, never becomes a preview crop and never
becomes an enrolment sample. Driven through the worker's own path: StretchTracker (gate + top-K) -> Walker ->
process.decide_identity. A 30 px face is what a walker gives far from the camera (0084: 34-41 px, backlit)."""
import numpy as np

from app.worker import walkby
from app.worker.engines import identity_vector
from app.worker.process import decide_identity

FRAME = (np.random.default_rng(1).integers(0, 255, (1080, 1920, 3))).astype(np.uint8)   # sharp texture: blur passes
PERSON = [800, 200, 1100, 1000]
KNOWN = [{"student_id": 7, "embedding": identity_vector("student-7")}]


def walk(face_px: int, frames: int = 8):
    tr = walkby.StretchTracker(5.0)
    for i in range(frames):
        x0 = 900
        face = {"box": [x0, 260, x0 + face_px, 260 + face_px], "det_score": 0.95,
                "pose": {"pitch": 0.0, "yaw": 0.0, "roll": 0.0}, "embedding": identity_vector("student-7")}
        tr.update(i / 5.0, FRAME, [{"cls": "person", "conf": 0.9, "box": PERSON}], [face])
    (w,) = tr.walkers()
    return w


def test_30px_face_never_identifies_never_previews():
    w = walk(30)
    assert w.rejected.get("small") == 8, w.rejected
    assert w.faces == [] and w.identity_embedding() is None
    assert w.best_crops() == (None, None), "no preview crop from a sub-gate face"
    ident = decide_identity(w.identity_embedding(), KNOWN)
    assert ident["kind"] == "faceless", "a faceless walk-by writes no attendance row and no Unknown (store.py)"


def test_same_face_at_gate_size_does_identify():
    w = walk(int(walkby.MIN_FACE_PX) + 10)
    assert w.faces and w.best_crops()[0] is not None
    assert decide_identity(w.identity_embedding(), KNOWN) == {"kind": "known", "student_id": 7, "distance": 0.0}
