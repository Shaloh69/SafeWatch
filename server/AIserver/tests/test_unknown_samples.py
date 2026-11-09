"""D-23 (S3.8): a pending Unknown keeps its best K sightings (by face quality), not just the first one, so naming it
enrolls K embeddings and the student is recognised on the next walk-by from another angle; a better sighting also
replaces the preview crop the teacher names from."""
from app.worker import store


def s(score, tag):
    return {"score": score, "embedding": [float(score)] * 3, "face_crop_url": f"{tag}_face.jpg", "person_crop_url": f"{tag}_person.jpg"}


def test_keeps_best_k_by_score_best_first():
    got = []
    for sc, tag in ((0.3, "a"), (0.9, "b"), (0.5, "c"), (0.7, "d")):
        got = store.merge_samples(got, s(sc, tag), k=3)
    assert [x["score"] for x in got] == [0.9, 0.7, 0.5]


def test_preview_upgrades_only_when_the_new_sighting_is_better():
    cur = [s(0.6, "first")]
    assert store.better_preview(cur, s(0.8, "new")) is True
    assert store.better_preview(cur, s(0.4, "new")) is False
    assert store.better_preview([], s(0.1, "new")) is True


def test_a_faceless_or_scoreless_sighting_never_enters():
    assert store.merge_samples([s(0.5, "a")], {"score": None, "embedding": None}, k=3) == [s(0.5, "a")]
