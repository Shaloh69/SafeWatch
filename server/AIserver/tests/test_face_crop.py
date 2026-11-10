"""D-18 (open half): faces of students walking past are 34-41 px in a 1080p frame; SCRFD at det_size 640 sees the
whole frame shrunk 3x, so a 38 px face arrives at ~13 px, under its ~16 px floor, and is never found.
FACE_CROP=persons runs the face detector once on the union of the person boxes' upper halves at native resolution:
same single detector pass, larger faces, boxes mapped back to frame pixels (the identity gate's MIN_FACE_PX keeps its
meaning). A fake detector with SCRFD's floor stands in for the model."""
import numpy as np

from app.worker import engines as E

FLOOR_PX = 16           # SCRFD's smallest reliable face at the detector input
DET = 640


class FakeFaces:
    """Finds the planted face if it is >= FLOOR_PX after the image is letterboxed into DET x DET."""
    def __init__(self, face_xyxy):
        self.face = face_xyxy      # in FRAME coordinates
        self.calls = []

    def extract_faces_array(self, img, origin=(0, 0)):
        raise AssertionError("engines must pass the crop's origin through face_boxes()")


def fake_extract(fake, img, ox, oy):
    fake.calls.append(img.shape)
    x1, y1, x2, y2 = fake.face
    lx1, ly1, lx2, ly2 = x1 - ox, y1 - oy, x2 - ox, y2 - oy     # face in this image's coordinates
    h, w = img.shape[:2]
    if lx1 < 0 or ly1 < 0 or lx2 > w or ly2 > h:
        return []
    scale = DET / max(h, w)
    if (lx2 - lx1) * scale < FLOOR_PX:
        return []
    return [{"bbox": {"x": lx1, "y": ly1, "width": lx2 - lx1, "height": ly2 - ly1}, "confidence": 0.8,
             "pose": {"pitch": 0, "yaw": 0, "roll": 0}, "embedding": [0.0] * 512}]


def engines_with(face, crop_mode, monkeypatch):
    eng = object.__new__(E.RealEngines)
    fake = FakeFaces(face)
    eng.faces = fake
    person = {"class": "person", "confidence": 0.9, "bbox": {"x": 800, "y": 300, "width": 260, "height": 700}}
    eng.ppe = type("P", (), {"detect_array": staticmethod(lambda frame: {"detections": [person]})})()
    monkeypatch.setattr(E, "FACE_CROP", crop_mode)
    monkeypatch.setattr(E, "_extract", lambda faces, img, ox, oy: fake_extract(faces, img, ox, oy))
    return eng, fake


FRAME = np.zeros((1080, 1920, 3), np.uint8)
FACE = (911, 330, 949, 376)          # 38 px wide head at the top of the walker


def test_whole_frame_misses_a_38px_face(monkeypatch):
    eng, fake = engines_with(FACE, "off", monkeypatch)
    _, faces = eng.analyze(FRAME, 0.0)
    assert faces == [] and fake.calls == [(1080, 1920, 3)]


def test_person_crop_finds_it_in_frame_pixels(monkeypatch):
    eng, fake = engines_with(FACE, "persons", monkeypatch)
    _, faces = eng.analyze(FRAME, 0.0)
    assert len(fake.calls) == 1                                  # still ONE detector pass
    assert max(fake.calls[0][:2]) < 1920 / 2                     # on a crop at least 2x smaller than the frame
    assert len(faces) == 1 and faces[0]["box"] == [911.0, 330.0, 949.0, 376.0]   # mapped back to frame pixels


def test_crop_box_covers_heads_and_stays_inside_the_frame():
    dets = [{"cls": "person", "box": [800, 300, 1060, 1000]}, {"cls": "person", "box": [1800, 100, 1950, 900]},
            {"cls": "eyeshield_proper", "box": [0, 0, 10, 10]}]
    x1, y1, x2, y2 = E.face_crop_box(dets, (1080, 1920))
    assert 0 <= x1 <= 800 - 1 and y1 <= 100 and x2 == 1920 and y2 >= 650 and y2 <= 1080   # upper halves, padded, clipped


def test_no_person_no_crop():
    assert E.face_crop_box([{"cls": "steel_toe_proper", "box": [0, 0, 5, 5]}], (1080, 1920)) is None
