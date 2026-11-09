"""
S3/S5: run the offline worker's pipeline on a REAL video, with NO database, to see what the real models do.

Same code path as `python -m app.worker` (media.motion_scores/stretches -> media.frames -> RealEngines.analyze ->
walkby.StretchTracker -> persons.aggregate_track, face quality gate), minus every DB write: real faces never become
stored embeddings, nothing is attendance. Identity is reported as GROUPS of walkers whose embeddings are within
SIMILARITY_THRESHOLD of each other (who is the same person), not as names.

P1: the input shows real students. Write --out OUTSIDE the repo (default D:/SafeWatchData/eval/<video stem>);
never commit or publish anything it writes. Only this script is committed.

    python scripts/eval_video.py --video D:/SafeWatchData/videos/X.MP4 [--start 0] [--dur 60] [--fps 5] [--all-frames]
                                 [--region '[[x,y],[x,y],[x,y],...]']   # D-18 entrance region, normalised 0..1
Writes <out>/summary.json, <out>/frames/*.jpg (annotated, long side 1280 px, every --sample-every s),
<out>/raw/*.jpg (the same frames unannotated, for labelling without seeing the model's answer) and
<out>/samples.json (per sampled frame: each person's box, track and the model's per-item states, D-16) for
scripts/score_labels.py.
"""
import argparse
import json
import os
import sys
import time
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.models.face_recognizer import SIMILARITY_THRESHOLD, FaceRecognizer  # noqa: E402
from app.worker import media, persons  # noqa: E402
from app.worker import region as region_mod  # noqa: E402
from app.worker.engines import RealEngines  # noqa: E402
from app.worker.walkby import StretchTracker, gate, _crop  # noqa: E402

COL = {"proper": (60, 200, 60), "improper": (40, 40, 230), "person": (230, 200, 40), "face": (255, 255, 255)}


def draw(frame, dets, faces, tracker_vis, t):
    img = frame.copy()
    tid = {tuple(np.round(v["box"], 1)): v["track"] for v in tracker_vis}
    for d in dets:
        x1, y1, x2, y2 = map(int, d["box"])
        if d["cls"] == "person":
            c, label = COL["person"], f"person t{tid.get(tuple(np.round(d['box'], 1)), '?')} {d['conf']:.2f}"
        else:
            c = COL["improper"] if d["cls"].endswith("improper") else COL["proper"]
            label = f"{d['cls']} {d['conf']:.2f}"
        cv2.rectangle(img, (x1, y1), (x2, y2), c, 3)
        cv2.putText(img, label, (x1, max(18, y1 - 6)), cv2.FONT_HERSHEY_SIMPLEX, 0.8, c, 2)
    for f in faces:
        x1, y1, x2, y2 = map(int, f["box"])
        why = gate(f, _crop(frame, f["box"])) or "ok"
        cv2.rectangle(img, (x1, y1), (x2, y2), COL["face"], 2)
        cv2.putText(img, f"face {x2 - x1}px {why}", (x1, y2 + 22), cv2.FONT_HERSHEY_SIMPLEX, 0.7, COL["face"], 2)
    cv2.putText(img, f"t={t:.1f}s", (20, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (255, 255, 255), 3)
    h, w = img.shape[:2]
    s = 1280 / max(h, w)
    return cv2.resize(img, (int(w * s), int(h * s))) if s < 1 else img


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--video", required=True)
    ap.add_argument("--start", type=float, default=0.0)
    ap.add_argument("--dur", type=float, default=60.0)
    ap.add_argument("--fps", type=float, default=5.0)
    ap.add_argument("--sample-every", type=float, default=2.0, help="save an annotated frame every N seconds")
    ap.add_argument("--all-frames", action="store_true", help="skip the motion pre-pass (decode the whole range)")
    ap.add_argument("--region", help="entrance region JSON (normalised polygon), D-18")
    ap.add_argument("--out", type=Path)
    a = ap.parse_args()
    region = region_mod.parse(a.region)
    out = a.out or Path("D:/SafeWatchData/eval") / Path(a.video).stem
    if Path(os.path.abspath(out)).as_posix().lower().startswith(Path(__file__).resolve().parents[3].as_posix().lower()):
        raise SystemExit("refusing: --out is inside the repo (P1: real students)")
    (out / "frames").mkdir(parents=True, exist_ok=True)
    (out / "raw").mkdir(parents=True, exist_ok=True)

    info = media.probe(a.video)
    t_load = time.perf_counter()
    eng = RealEngines()
    load_s = time.perf_counter() - t_load
    end = a.start + a.dur
    if a.all_frames:
        spans = [(a.start, end)]
        motion = None
    else:
        scores = media.motion_scores(a.video, info, a.start, a.dur)   # only the requested range
        spans = [(a.start + s0, min(a.start + s1, end)) for s0, s1 in media.stretches(scores)]
        motion = round(sum(b - c for c, b in spans), 1)
    walkers, dropped, samples, n, analyze_s, next_sample = [], [], [], 0, 0.0, a.start
    det_counts: dict[str, int] = {}
    for s0, s1 in spans:
        tr = StretchTracker(a.fps, region=region)
        for t, frame in media.frames(a.video, info, s0, s1, a.fps):
            t1 = time.perf_counter()
            dets, faces = eng.analyze(frame, t)
            analyze_s += time.perf_counter() - t1
            n += 1
            for d in dets:
                det_counts[d["cls"]] = det_counts.get(d["cls"], 0) + 1
            tr.update(t, frame, dets, faces)
            if t >= next_sample and dets:
                name = f"t{t:07.1f}.jpg"
                vis = tr.timeline[-1][1]
                cv2.imwrite(str(out / "frames" / name), draw(frame, dets, faces, vis, t))
                h, w_ = frame.shape[:2]
                sc = min(1.0, 1280 / max(h, w_))
                cv2.imwrite(str(out / "raw" / name), cv2.resize(frame, (int(w_ * sc), int(h * sc))) if sc < 1 else frame)
                people = [d for d in dets if d["cls"] == "person"]
                per = persons.frame_items_by_person([p["box"] for p in people], [d for d in dets if d["cls"] != "person"])
                tid = {tuple(np.round(v["box"], 1)): v["track"] for v in vis}
                samples.append({"frame": name, "t": round(t, 2), "scale": sc, "persons": [
                    {"track": tid.get(tuple(np.round(p["box"], 1))), "box": [round(v * sc) for v in p["box"]],
                     "conf": round(p["conf"], 3), "model": per[i]} for i, p in enumerate(people)]})
                next_sample = t + a.sample_every
            if n % 25 == 0:
                print(f"  {n} frames, t={t:.1f}s, {analyze_s / n:.2f} s/frame", flush=True)
        dropped += [{"track": w.track, "t0": round(w.t0, 2), "t1": round(w.t1, 2), "frames": len(w.times)}
                    for w in tr.outside_region()]
        for w in tr.walkers():
            status, viol = w.ppe()
            walkers.append({"track": w.track, "t0": round(w.t0, 2), "t1": round(w.t1, 2), "frames": len(w.times),
                            "ppe": status, "violations": viol, "categories": persons.category_counts(w.cats),
                            "gated_faces": len(w.faces), "face_rejects": w.rejected,
                            "_emb": w.identity_embedding()})
    # who is who: walkers whose identity embeddings are within the match threshold share a group
    group, gid = {}, 0
    for i, w in enumerate(walkers):
        if w["_emb"] is None:
            continue
        for j in range(i):
            if walkers[j]["_emb"] is not None and FaceRecognizer.cosine_distance(w["_emb"], walkers[j]["_emb"]) <= SIMILARITY_THRESHOLD:
                group[i] = group[j]
                break
        else:
            gid += 1
            group[i] = gid
    for i, w in enumerate(walkers):
        w["person_group"] = group.get(i)
        del w["_emb"]
    summary = {"video": Path(a.video).name, "width": info["width"], "height": info["height"], "src_fps": info["fps"],
               "range_s": [a.start, end], "process_fps": a.fps, "region": region,
               "outside_region": dropped, "motion_s_in_range": motion, "frames": n,
               "s_per_frame": round(analyze_s / max(n, 1), 2), "model_load_s": round(load_s, 1),
               "detections_by_class": det_counts, "walkers": walkers,
               "distinct_faces": gid, "faceless_walkers": sum(1 for w in walkers if w["person_group"] is None)}
    (out / "summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    (out / "samples.json").write_text(json.dumps(samples, indent=1), encoding="utf-8")
    print(json.dumps({k: v for k, v in summary.items() if k not in ("walkers", "outside_region")}, indent=1))
    print(f"  {len(dropped)} track(s) never entered the region (not walk-bys): {[d['track'] for d in dropped]}")
    for w in walkers:
        print(f"  walker t{w['track']} {w['t0']}-{w['t1']}s {w['frames']}f PPE {w['ppe']} {w['violations']} "
              f"faces {w['gated_faces']} rej {w['face_rejects']} group {w['person_group']}")


if __name__ == "__main__":
    main()
