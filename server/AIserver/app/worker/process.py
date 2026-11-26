"""One processing job (= one finished recording segment) -> walk-by events (S3.0c, R-14).

    motion pre-pass (media.motion_scores, cheap) -> stretches with motion
    -> decode each stretch at PROCESS_FPS (full resolution) -> engines.analyze per frame
    -> StretchTracker (person tracks, D-16 PPE, gated top-K identity; D-18: only tracks whose feet enter the
       camera's entrance region are walk-bys)
    -> per walk-by: class window by its OWN time (R-10/R-11; outside every window -> dropped, R-9),
       clip [t0 - CLIP_PAD_S, t1 + CLIP_PAD_S] (H.264 faststart) + box JSON v1, crops, then ONE DB
       transaction (store.write_walkby, idempotent on event_key = "<camera>:<segment>:<start ms>").
"""
from __future__ import annotations

import json
import logging
import os
import time
from datetime import timedelta
from pathlib import Path

import cv2
import psutil

from app import db
from app.models.face_recognizer import POSSIBLE_MATCH_THRESHOLD, SIMILARITY_THRESHOLD, FaceRecognizer
from app.worker import jobs, media, segments, store
from app.worker import windows as W
from app.worker.walkby import StretchTracker

logger = logging.getLogger("safewatch.worker")

RECORDINGS_DIR = os.getenv("RECORDINGS_DIR", "D:/SafeWatchData/media/recordings")
CLIPS_DIR = os.getenv("CLIPS_DIR", "D:/SafeWatchData/media/clips")
PROCESS_FPS = float(os.getenv("PROCESS_FPS", "10"))     # R-14: ~10-15 fps inside motion stretches
CLIP_PAD_S = float(os.getenv("CLIP_PAD_S", "2"))          # ~2 s before / after the walk-by


class Peak:
    """Peak resident memory of this process (MB), sampled as we go (Windows also has peak_wset)."""

    def __init__(self):
        self.p = psutil.Process()
        self.mb = 0

    def sample(self) -> int:
        mi = self.p.memory_info()
        self.mb = max(self.mb, int(max(mi.rss, getattr(mi, "peak_wset", 0)) / 2**20))
        return self.mb


def decide_identity(embedding: list[float] | None, known: list[dict]) -> dict:
    """Same bands as FaceRecognizer.identify / find_possible_match (thresholds untouched)."""
    if embedding is None:
        return {"kind": "faceless"}
    best, d = FaceRecognizer._best_match(embedding, known) if known else (None, float("inf"))
    if best is not None and d <= SIMILARITY_THRESHOLD:
        return {"kind": "known", "student_id": best["student_id"], "distance": round(d, 4)}
    possible = ({"student_id": best["student_id"], "distance": round(d, 4)}
                if best is not None and d <= POSSIBLE_MATCH_THRESHOLD else None)
    return {"kind": "unknown", "embedding": embedding, "possible": possible}


def skip_reason(w) -> str:
    """Why a walker gave no usable face (owner 2026-11-18: 12/12 walkers on camera 1 were dropped, reason unknown):
    frames tracked, faces the detector found and which gate refused them, and the widest face seen (px). 'no face
    detected' = the face detector never found one inside the person (back turned, too far, too dark)."""
    seen = sum(w.rejected.values())
    gates = ", ".join(f"{k} {v}" for k, v in sorted(w.rejected.items(), key=lambda kv: -kv[1]))
    return (f"[{len(w.times)} frames; " + (f"{seen} face(s) refused: {gates}; widest {w.max_face_px:.0f}px"
            if seen else "no face detected") + "]")


def records(ident: dict) -> bool:
    """Owner ruling 2026-11-17 ("Dont register a student or person without a face"): only a walk-by with a usable
    face becomes an event (a known student or an Unknown a teacher can name). Replaces the faceless half of D-7."""
    return ident.get("kind") in ("known", "unknown")


def _rel(*parts) -> str:
    return "/".join(str(p) for p in parts)


def process_job(job: dict, engines, peak: Peak | None = None) -> dict:
    peak = peak or Peak()
    t_start = time.perf_counter()
    path = str(Path(RECORDINGS_DIR) / job["segment_path"])
    camera_id = job["camera_id"]
    seg_start = job["segment_start"]
    info = media.probe(path)
    scores = media.motion_scores(path, info)
    duration = len(scores) / media.MOTION_FPS
    spans = media.stretches(scores)
    windows = W.windows_for(jobs.schedules_on(seg_start.strftime("%Y-%m-%d")))
    known = db.fetch_all_embeddings()                  # per job: students named since the last job count
    pending = db.get_pending_unknown_embeddings()
    try:
        region = jobs.camera_region(camera_id)          # D-18: only tracks whose feet enter it are walk-bys
    except ValueError as e:
        logger.warning(f"camera {camera_id}: entrance_region ignored ({e}); every track counts")
        region = None
    stats = {"stretches": len(spans), "motion_s": round(sum(b - a for a, b in spans), 1), "duration_s": round(duration, 1),
             "frames": 0, "walkbys": 0, "outside_region": 0, "events": 0, "skipped_existing": 0, "outside_window": 0,
             "attendance": 0, "unknowns": 0, "faceless": 0, "known": 0, "unknown": 0, "analyze_s": 0.0}
    logger.info(f"job {job['id']} {job['segment_path']}: {duration:.0f} s, {len(spans)} motion stretch(es) "
                f"= {stats['motion_s']} s to decode at {PROCESS_FPS:g} fps (pre-pass {time.perf_counter() - t_start:.1f} s)")
    seg_tag = Path(job["segment_path"]).stem
    for t0, t1 in spans:
        tracker = StretchTracker(PROCESS_FPS, region=region)
        for t, frame in media.frames(path, info, t0, t1, PROCESS_FPS):
            a = time.perf_counter()
            dets, faces = engines.analyze(frame, t)
            stats["analyze_s"] += time.perf_counter() - a
            tracker.update(t, frame, dets, faces)
            stats["frames"] += 1
            if stats["frames"] % 25 == 0:
                peak.sample()
        stats["outside_region"] += len(tracker.outside_region())
        for w in tracker.walkers():
            stats["walkbys"] += 1
            started = seg_start + timedelta(seconds=w.t0)
            # owner 2026-11-26: several classes can share the entrance at once; the walk-by's class is picked below,
            # once its identity is known (the student's roster decides first)
            cands = W.windows_covering(windows, camera_id, segments.sec_of_day(started))
            win = cands[0] if cands else None
            if win is None:
                stats["outside_window"] += 1     # R-9: no class owns this second, nothing is recorded
                continue
            # Idempotency key: segment + start ms + where the walker first appeared (centre x, px). Start time
            # alone collided when two people entered in the same frame (found by the regression, 2026-11-10).
            # Deterministic for the same segment and models, so a re-run finds the same keys.
            tag = f"{int(round(w.t0 * 1000)):07d}_x{int((w.first_box[0] + w.first_box[2]) / 2):04d}"
            key = f"{camera_id}:{job['segment_path']}:{tag}"
            if store.event_exists(key):
                stats["skipped_existing"] += 1
                continue
            ident = decide_identity(w.identity_embedding(), known)
            if not records(ident):
                # Owner ruling 2026-11-17: a walker with no usable face is NOT registered (no clip, no event, no rows)
                stats["faceless"] += 1
                logger.info(f"  walk-by {started:%H:%M:%S} track {w.track}: skipped (no face) {skip_reason(w)}")
                continue
            if len(cands) > 1:
                ros = jobs.rostered([c["schedule_id"] for c in cands], ident["student_id"]) if ident.get("kind") == "known" else set()
                win = W.pick_window(cands, ros)
                logger.info(f"  walk-by {started:%H:%M:%S}: {len(cands)} classes on camera {camera_id} at once, "
                            f"class {win['schedule_id']} ({'roster' if ros else 'latest start'})")
            status, violations = w.ppe()
            c0, c1 = max(0.0, w.t0 - CLIP_PAD_S), min(duration, w.t1 + CLIP_PAD_S)
            base = _rel("events", f"camera_{camera_id}", started.strftime("%Y-%m-%d"), f"{seg_tag}_{tag}")
            media.cut_clip(path, c0, c1, str(Path(CLIPS_DIR) / f"{base}.mp4"))
            (Path(CLIPS_DIR) / f"{base}.json").write_text(
                json.dumps(tracker.box_json(w.track, c0, c1, PROCESS_FPS), separators=(",", ":")), encoding="utf-8")
            face_url = person_url = None
            fc, pc = w.best_crops()
            if fc is not None:
                face_url, person_url = f"{base}_face.jpg", f"{base}_person.jpg"
                cv2.imwrite(str(Path(CLIPS_DIR) / face_url), fc)
                cv2.imwrite(str(Path(CLIPS_DIR) / person_url), pc)
            res = store.write_walkby({
                "event_key": key, "camera_id": camera_id, "schedule_id": win["schedule_id"],
                "ppe_status": status, "violations": violations, "started_at": started,
                "ended_at": seg_start + timedelta(seconds=w.t1), "clip_path": f"{base}.mp4",
                "clip_offset_ms": int(round((w.t0 - c0) * 1000)), "boxes_path": f"{base}.json",
                "face_crop_url": face_url, "person_crop_url": person_url,
                "face_score": float(w.faces[0][0]) if w.faces else None}, ident, pending)   # D-23 preview upgrade
            if res["skipped"]:
                stats["skipped_existing"] += 1
                continue
            stats["events"] += 1
            stats[ident["kind"]] += 1
            stats["attendance"] += res["created_attendance"]
            stats["unknowns"] += res["created_unknown"]
            logger.info(f"  walk-by {started:%H:%M:%S.%f}"[:-3] + f" track {w.track} {len(w.times)} frames, "
                        f"{len(w.faces)} gated face(s) {w.rejected or ''} -> {ident['kind']}"
                        f"{' student ' + str(ident.get('student_id')) if ident['kind'] == 'known' else ''}, "
                        f"PPE {status} {violations}, event {res['event_id']}")
        peak.sample()
    stats["ms"] = int((time.perf_counter() - t_start) * 1000)
    stats["rss_mb"] = peak.sample()
    stats["analyze_s"] = round(stats["analyze_s"], 1)
    return stats
