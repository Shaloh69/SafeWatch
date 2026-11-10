"""
S5 groundwork: measured PPE precision / recall per item on REAL footage, from eval_video.py output + human labels.

P1: inputs and outputs show real students. Everything stays under D:/SafeWatchData/eval (outside the repo);
only this script is committed.

    # 1. label sheets: the RAW sampled frames with ONLY the person boxes and their index drawn (no PPE answer,
    #    so the labeller is not anchored on the model's verdict)
    python scripts/score_labels.py sheet --run D:/SafeWatchData/eval/<run>
    # 2. write <run>/labels.json by looking at <run>/label/*.jpg (Claude-assisted, user spot-check):
    #    {"t00012.0.jpg": {"persons": {"0": {"eyeshield": "proper", "upper_ppe": "improper",
    #                                        "lower_ppe": "improper", "steel_toe": "not_visible"},
    #                                  "1": "not_a_person"},
    #                      "missed": 0}}          # people in the frame the model drew no person box for
    #    states: proper | improper (missing or worn wrong) | not_visible (occluded, cut off, too small to tell)
    # 3. score
    python scripts/score_labels.py score --run D:/SafeWatchData/eval/<run>
    # 4. a user ruling on items the frames could not show (e.g. R-27: coverall wearers wear steel-toe) goes into a
    #    COPY (labels_r27.json), never into the blind labels.json; score it with --labels labels_r27.json

Scoring unit = one visible item on one labelled person in one sampled frame (the model's per-person state from
D-16 assignment, persons.frame_items_by_person). A VIOLATION (improper) is the positive class, because that is
what the system reports:
  precision = improper calls that were right / all improper calls      (1 - false-alarm share)
  recall    = true violations the model called improper / all true violations (incl. ones it gave no call)
Also per item: proper recall (worn PPE recognised as proper) and coverage (visible items that got any call).
This is a FRAME-level measure on sampled frames; the walk-by verdict aggregates frames (persons.aggregate_track)
and is reported separately by eval_video's summary.
"""
import argparse
import json
from pathlib import Path

import cv2

CATS = ["eyeshield", "upper_ppe", "lower_ppe", "steel_toe"]
STATES = {"proper", "improper", "not_visible"}


def sheet(run: Path):
    samples = json.loads((run / "samples.json").read_text(encoding="utf-8"))
    (run / "label").mkdir(exist_ok=True)
    for s in samples:
        img = cv2.imread(str(run / "raw" / s["frame"]))
        for i, p in enumerate(s["persons"]):
            x1, y1, x2, y2 = p["box"]
            cv2.rectangle(img, (x1, y1), (x2, y2), (40, 200, 230), 2)
            cv2.putText(img, str(i), (x1 + 4, y1 + 30), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (0, 0, 0), 5)
            cv2.putText(img, str(i), (x1 + 4, y1 + 30), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (40, 200, 230), 2)
        cv2.putText(img, s["frame"], (12, 28), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2)
        cv2.imwrite(str(run / "label" / s["frame"]), img)
    print(f"{len(samples)} label sheets -> {run / 'label'} ({sum(len(s['persons']) for s in samples)} person boxes)")


def score(run: Path, labels_name: str = "labels.json"):
    samples = {s["frame"]: s for s in json.loads((run / "samples.json").read_text(encoding="utf-8"))}
    labels = json.loads((run / labels_name).read_text(encoding="utf-8"))
    m = {c: {"tp": 0, "fp": 0, "fn": 0, "fn_nocall": 0, "tn": 0, "proper_seen": 0, "visible": 0, "called": 0,
             "nv_called": 0} for c in CATS}
    persons_labelled = not_person = missed = 0
    for frame, lab in labels.items():
        s = samples[frame]
        missed += int(lab.get("missed", 0))
        for idx, truth in lab.get("persons", {}).items():
            model = s["persons"][int(idx)]["model"]
            if truth == "not_a_person":
                not_person += 1
                continue
            persons_labelled += 1
            for c in CATS:
                t, p = truth.get(c, "not_visible"), model.get(c)
                if t not in STATES:
                    raise SystemExit(f"{frame} person {idx} {c}: bad state {t!r}")
                r = m[c]
                if t == "not_visible":
                    r["nv_called"] += p is not None
                    continue
                r["visible"] += 1
                r["called"] += p is not None
                if t == "improper":
                    if p == "improper":
                        r["tp"] += 1
                    elif p == "proper":
                        r["fn"] += 1
                    else:
                        r["fn_nocall"] += 1
                else:
                    r["proper_seen"] += 1
                    if p == "improper":
                        r["fp"] += 1
                    elif p == "proper":
                        r["tn"] += 1

    def ratio(a, b):
        return None if b == 0 else round(a / b, 3)
    out = {"frames_labelled": len(labels), "persons_labelled": persons_labelled, "false_person_boxes": not_person,
           "missed_people": missed, "items": {}}
    for c, r in m.items():
        out["items"][c] = {
            "violation_precision": ratio(r["tp"], r["tp"] + r["fp"]),
            "violation_recall": ratio(r["tp"], r["tp"] + r["fn"] + r["fn_nocall"]),
            "proper_recall": ratio(r["tn"], r["proper_seen"]),
            "coverage": ratio(r["called"], r["visible"]),
            "n_true_violations": r["tp"] + r["fn"] + r["fn_nocall"], "n_true_proper": r["proper_seen"],
            "calls_on_not_visible": r["nv_called"], **{k: r[k] for k in ("tp", "fp", "fn", "fn_nocall", "tn")}}
    out["labels"] = labels_name
    (run / labels_name.replace("labels", "scores", 1)).write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(json.dumps(out, indent=1))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["sheet", "score"])
    ap.add_argument("--run", type=Path, required=True)
    ap.add_argument("--labels", default="labels.json",
                    help="label file in --run (e.g. labels_r27.json = blind labels + a user ruling); "
                         "scores go to the matching scores*.json")
    a = ap.parse_args()
    if a.cmd == "sheet":
        sheet(a.run)
    else:
        score(a.run, a.labels)


if __name__ == "__main__":
    main()
