"""Owner ruling 2026-11-17: "Dont register a student or person without a face". A walk-by whose walker never gave a
usable face is not recorded at all: no clip, no box JSON, no event, no attendance, no Unknown. Replaces the faceless half
of D-7 (Unknowns WITH a face still get their PPE checked)."""
import ast
from pathlib import Path

from app.worker import process

SRC = (Path(process.__file__)).read_text(encoding="utf-8")


def test_policy_only_faces_are_recorded():
    assert process.records(process.decide_identity(None, [])) is False          # faceless
    assert process.records({"kind": "unknown", "embedding": [0.0] * 512}) is True
    assert process.records({"kind": "known", "student_id": 7}) is True


def test_face_check_happens_before_any_clip_is_cut():
    """In process_job the records() guard must come before media.cut_clip and store.write_walkby, so a faceless
    walker leaves no files and no rows behind."""
    fn = next(n for n in ast.walk(ast.parse(SRC)) if isinstance(n, ast.FunctionDef) and n.name == "process_job")
    calls = [(c.lineno, ast.unparse(c.func)) for c in ast.walk(fn) if isinstance(c, ast.Call)]
    guard = [ln for ln, f in calls if f == "records"]
    cut = [ln for ln, f in calls if f == "media.cut_clip"]
    write = [ln for ln, f in calls if f == "store.write_walkby"]
    assert guard, "process_job never checks records(ident)"
    assert cut and write
    assert min(guard) < min(cut) and min(guard) < min(write)


def test_skip_reason_says_why_and_how_big():
    """2026-11-18: 12/12 walkers dropped as 'no face' with no reason logged. The skip line now says which gate refused
    the faces and the widest face seen (the number MIN_FACE_PX calibration needs)."""
    from types import SimpleNamespace
    w = SimpleNamespace(times=[0.0] * 9, rejected={"small": 6, "blur": 2}, max_face_px=37.4)
    assert process.skip_reason(w) == "[9 frames; 8 face(s) refused: small 6, blur 2; widest 37px]"
    none = SimpleNamespace(times=[0.0] * 4, rejected={}, max_face_px=0.0)
    assert process.skip_reason(none) == "[4 frames; no face detected]"
