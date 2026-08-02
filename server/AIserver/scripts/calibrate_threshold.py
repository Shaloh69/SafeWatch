"""
SafeWatch — face-recognition similarity threshold calibration.

SAFEWATCH_MODEL_TRAINING.md C1: "Calibrate the [cosine similarity] threshold
using actual verification pairs (same-student vs. different-student embedding
comparisons) from real enrollment data, rather than assuming a textbook
default is right for this camera setup's specific lighting/angle conditions."
`SIMILARITY_THRESHOLD = 0.4` in face_recognizer.py has been a hardcoded,
never-examined constant since it was first written -- this is the "actually
examine it" step.

Method: pulls every embedding from face_embeddings, grouped by student.
- "Genuine" pairs: two embeddings of the SAME student (needs >=2 enrolled
  photos per student -- exactly what the new multi-photo enrollment UI,
  SAFEWATCH_MODEL_TRAINING.md C1 step 4, exists to make possible).
- "Impostor" pairs: embeddings from DIFFERENT students.
Sweeps candidate thresholds and reports the Equal Error Rate (EER) point --
where the false-accept rate (impostor pairs wrongly below threshold) and
false-reject rate (genuine pairs wrongly above threshold) cross -- a
standard, defensible way to pick an operating threshold from real
verification data, rather than eyeballing it.

Usage:
  python scripts/calibrate_threshold.py
  python scripts/calibrate_threshold.py --min-photos-per-student 3
"""

import argparse
import sys
from collections import defaultdict
from itertools import combinations
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from app import db  # noqa: E402
from app.models.face_recognizer import FaceRecognizer  # noqa: E402


def fetch_embeddings_by_student() -> dict[int, list[list[float]]]:
    grouped: dict[int, list[list[float]]] = defaultdict(list)
    for row in db.fetch_all_embeddings():
        grouped[row["student_id"]].append(row["embedding"])
    return grouped


def compute_pairs(
    genuine_source: dict[int, list[list[float]]],
    impostor_source: dict[int, list[list[float]]],
) -> tuple[list[float], list[float]]:
    """Returns (genuine_distances, impostor_distances). Deliberately two
    separate source dicts: genuine pairs need a student to have 2+
    embeddings (so genuine_source is typically pre-filtered to those
    students), but impostor pairs are valid between ANY two different
    students regardless of how many photos each has -- filtering
    impostor_source the same way would silently throw away perfectly good
    impostor comparisons from students who only have one enrolled photo so
    far (found via a real run against the local test DB, not by inspection
    alone: with only one student having 2+ embeddings, an earlier version
    of this function that filtered both the same way produced zero
    impostor pairs even though a second, single-photo student existed)."""
    genuine = []
    for embeddings in genuine_source.values():
        for a, b in combinations(embeddings, 2):
            genuine.append(FaceRecognizer.cosine_distance(a, b))

    impostor = []
    student_ids = list(impostor_source.keys())
    for sid_a, sid_b in combinations(student_ids, 2):
        for a in impostor_source[sid_a]:
            for b in impostor_source[sid_b]:
                impostor.append(FaceRecognizer.cosine_distance(a, b))

    return genuine, impostor


def find_eer(genuine: list[float], impostor: list[float]) -> tuple[float, float]:
    """Sweeps candidate thresholds (every distinct distance value in the
    data, the only thresholds where FAR/FRR can actually change), returns
    (threshold, error_rate) at the point FAR and FRR are closest -- the
    Equal Error Rate operating point."""
    candidates = sorted(set(genuine) | set(impostor))
    best_threshold, best_gap = candidates[0], float("inf")
    best_rate = 0.0

    for t in candidates:
        far = sum(1 for d in impostor if d <= t) / len(impostor) if impostor else 0.0
        frr = sum(1 for d in genuine if d > t) / len(genuine) if genuine else 0.0
        gap = abs(far - frr)
        if gap < best_gap:
            best_gap = gap
            best_threshold = t
            best_rate = (far + frr) / 2

    return best_threshold, best_rate


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--min-photos-per-student", type=int, default=2,
                         help="Students need at least this many enrolled photos to contribute genuine pairs (default: 2)")
    args = parser.parse_args()

    grouped = fetch_embeddings_by_student()
    with_enough = {sid: embs for sid, embs in grouped.items() if len(embs) >= args.min_photos_per_student}

    print(f"{len(grouped)} student(s) with at least one embedding")
    print(f"{len(with_enough)} student(s) with >= {args.min_photos_per_student} embeddings (can contribute genuine pairs)")

    if len(with_enough) == 0:
        print("\nNot enough data to calibrate yet -- need at least one student enrolled with")
        print("multiple photos (the new multi-photo enrollment UI makes this possible; each")
        print("student needs 2+ photos uploaded via the 'Enroll photos' panel before this")
        print("script has any genuine (same-student) pairs to compare against.")
        return

    # Genuine pairs only from students with enough photos; impostor pairs
    # from every student that has at least one, regardless of count (see
    # compute_pairs' own docstring for why these must be different sets).
    genuine, impostor = compute_pairs(genuine_source=with_enough, impostor_source=grouped)
    print(f"\n{len(genuine)} genuine (same-student) pair(s)")
    print(f"{len(impostor)} impostor (different-student) pair(s)")

    if not genuine or not impostor:
        print("\nNeed at least one genuine AND one impostor pair to calibrate -- "
              "enroll a second student, or add more photos, and re-run.")
        return

    print(f"\nGenuine distance range:  {min(genuine):.4f} - {max(genuine):.4f} (mean {sum(genuine)/len(genuine):.4f})")
    print(f"Impostor distance range: {min(impostor):.4f} - {max(impostor):.4f} (mean {sum(impostor)/len(impostor):.4f})")

    threshold, eer = find_eer(genuine, impostor)
    print(f"\nSuggested threshold (Equal Error Rate point): {threshold:.4f}  (EER ~= {eer*100:.1f}%)")
    print(f"Current hardcoded SIMILARITY_THRESHOLD in face_recognizer.py: 0.4")
    print("\nUpdate SIMILARITY_THRESHOLD in server/AIserver/app/models/face_recognizer.py")
    print("to this value if it differs meaningfully -- this script doesn't edit that file")
    print("automatically, since the right amount of data to trust before changing a live")
    print("threshold is a judgment call, not something to automate away.")


if __name__ == "__main__":
    main()
