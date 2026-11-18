"""The worker's heartbeat + effective detection values -> `worker_status` (spec §3.10; R-28: the worker runs on another
machine than the server PC, so the dashboards cannot see its process).

effective_config() is pure (reads module constants + env, no DB): it is what Settings shows read-only. Every
threshold carries `calibrated` (all False today: CLAUDE.md, thresholds move only on measured calibration from the real
deployment camera); settings that are not thresholds (frame rates, backend) carry None.

Heartbeat: a daemon thread writes `heartbeat_at = NOW()` every HEARTBEAT_S with the DATABASE's clock (the API ages
it with the database's NOW() too, so a remote worker's clock never matters), and keeps beating while process_job
runs for hours. A clean exit writes state 'stopped'; a crash or a kill just goes quiet and the API reports it as
not responding once the beat is older than its stale limit. A failed beat (network blip to the server PC) is logged
and retried on the next tick; it never stops the worker.
"""
from __future__ import annotations

import json
import logging
import os
import socket
import threading

from app import db
from app.models import ppe_classes
from app.models.face_recognizer import POSSIBLE_MATCH_THRESHOLD, SIMILARITY_THRESHOLD
from app import reliability
from app.worker import engines, jobs, media, process, region, store, walkby, watcher, windows

logger = logging.getLogger("safewatch.worker")

HEARTBEAT_S = float(os.getenv("WORKER_HEARTBEAT_S", "30"))
CONFIG_SCHEMA = 1


def worker_id() -> str:
    return (os.getenv("WORKER_ID") or socket.gethostname())[:64]


def _v(group: str, key: str, label: str, value, unit: str = "", calibrated: bool | None = False, note: str = "") -> dict:
    return {"group": group, "key": key, "label": label, "value": value, "unit": unit, "calibrated": calibrated,
            "note": note}


def effective_config(engines_name: str, backend: str | None, model: str | None) -> dict:
    """What this worker process actually runs with. `backend`/`model` come from the loaded engines
    (None for the fixture-truth regression engines). Model = file/folder NAME only, never a full path."""
    conf = float(os.getenv("CONFIDENCE_THRESHOLD", "0.5"))
    per_class = dict(ppe_classes.PER_CLASS_CONFIDENCE_THRESHOLDS)
    values = [
        _v("PPE", "PPE_BACKEND", "Detection engine", backend or engines_name, calibrated=None),
        _v("PPE", "MODEL", "PPE model", model, calibrated=None),
        _v("PPE", "CONFIDENCE_THRESHOLD", "Minimum box confidence", conf, "score 0-1",
           note="per class: " + (", ".join(f"{k} {v}" for k, v in per_class.items()) or "none set, every class uses this")),
        _v("PPE", "PPE_VIOLATION_MIN_FRAMES", "Frames lacking an item before a violation", reliability.PPE_VIOLATION_MIN_FRAMES,
           "frames"),
        _v("Identity", "SIMILARITY_THRESHOLD", "Face match distance", SIMILARITY_THRESHOLD, "cosine distance",
           note="at or below: the student is recognised"),
        _v("Identity", "POSSIBLE_MATCH_THRESHOLD", "Possible-match distance", POSSIBLE_MATCH_THRESHOLD, "cosine distance",
           note="between the two: shown to the teacher as a possible match, never auto-named"),
        _v("Identity", "MIN_FACE_PX", "Smallest face used for identity", walkby.MIN_FACE_PX, "px"),
        _v("Identity", "FACE_CROP", "Where faces are searched", engines.FACE_CROP, calibrated=None,
           note="persons = inside the walkers' upper bodies at full resolution (D-18); off = the whole frame"),
        _v("Identity", "MIN_FACE_DET_SCORE", "Face detection score", walkby.MIN_DET_SCORE, "score 0-1"),
        _v("Identity", "FACE_MIN_BLUR", "Face sharpness", walkby.FACE_MIN_BLUR, "variance of Laplacian"),
        _v("Identity", "MAX_FACE_YAW", "Largest head turn", walkby.MAX_YAW, "degrees"),
        _v("Identity", "IDENTITY_TOP_K", "Best faces averaged per walk-by", walkby.TOP_K, "faces", calibrated=None),
        _v("Identity", "UNKNOWN_TOP_K", "Sightings kept per Unknown", store.UNKNOWN_TOP_K, "sightings", calibrated=None),
        _v("Tracking", "PRESENCE_MIN_FRAMES", "Frames before a person counts as a walk-by", reliability.PRESENCE_MIN_FRAMES,
           "frames"),
        _v("Tracking", "REGION_MIN_FRAMES", "Frames inside the entrance region", region.REGION_MIN_FRAMES, "frames"),
        _v("Tracking", "TRACK_MAX_AGE_S", "Gap before a track ends", walkby.TRACK_MAX_AGE_S, "s"),
        _v("Motion", "MOTION_PIXEL_DELTA", "Pixel change counted as motion", media.MOTION_PIXEL_DELTA, "grey levels"),
        _v("Motion", "MOTION_MIN_AREA", "Share of the frame that must change", media.MOTION_MIN_AREA, "of frame"),
        _v("Motion", "MOTION_MERGE_GAP_S", "Join motion closer than", media.MOTION_MERGE_GAP_S, "s", calibrated=None),
        _v("Processing", "PROCESS_FPS", "Frames analysed per second of motion", process.PROCESS_FPS, "fps", calibrated=None),
        _v("Processing", "CLIP_PAD_S", "Replay clip padding", process.CLIP_PAD_S, "s", calibrated=None,
           note="before and after each walk-by"),
        _v("Processing", "RE_ENTRY_GAP_SECONDS", "Same sighting within", store.RE_ENTRY_GAP_SECONDS, "s", calibrated=None,
           note="ruled (TRACK-RULES §1), not a calibration value"),
        _v("Processing", "SEGMENT_QUIET_SECONDS", "Segment finished after", watcher.SEGMENT_QUIET_SECONDS, "s", calibrated=None,
           note="with no new writes from the recorder"),
        _v("Processing", "WORKER_MAX_ATTEMPTS", "Attempts per segment", jobs.MAX_ATTEMPTS, "", calibrated=None),
        _v("Processing", "WORKER_WINDOW", "Runs only between", os.getenv("WORKER_WINDOW") or "always", calibrated=None,
           note="R-28: nights only on a shared PC; outside it the worker exits and queued video waits"),
        _v("Processing", "WORKER_CAMERAS", "Camera folders this worker scans",
           ",".join(str(c) for c in (jobs.my_cameras() or [])) or "all", calibrated=None,
           note="with JOB_QUEUE own it also claims only these; shared = any camera (owner 2026-11-19)"),
        _v("Processing", "JOB_QUEUE", "Job queue", "shared" if jobs.shared_queue() else "own", calibrated=None,
           note="shared: both workers take the newest job of any camera, the faster PC does more (owner 2026-11-19)"),
        _v("Class window", "DETECTION_LEAD_MINUTES", "Lead time before class", windows.lead_minutes(), "min",
           calibrated=None, note="R-10"),
        _v("Class window", "APP_TZ", "Time zone", windows.APP_TZ, calibrated=None),
    ]
    return {"schema": CONFIG_SCHEMA, "engines": engines_name, "values": values}


def engines_identity(engines) -> tuple[str | None, str | None]:
    """(backend, model name) of loaded engines; (None, None) for the regression's fixture engines."""
    path = getattr(engines, "model_path", None)
    return getattr(engines, "backend", None), (os.path.basename(os.path.normpath(str(path))) if path else None)


class Heartbeat:
    def __init__(self, engines_name: str, config: dict):
        self.id = worker_id()
        self.engines_name = engines_name
        self.config = config
        self.state = "starting"
        self.job_id: int | None = None
        self._stop = threading.Event()
        self._lock = threading.Lock()
        self._thread = threading.Thread(target=self._run, name="worker-heartbeat", daemon=True)

    def start(self) -> "Heartbeat":
        jobs._q(
            """INSERT INTO worker_status (worker_id, pid, state, current_job_id, engines, config, started_at, heartbeat_at)
               VALUES (%s, %s, 'starting', NULL, %s, %s, NOW(), NOW())
               ON DUPLICATE KEY UPDATE pid = VALUES(pid), state = 'starting', current_job_id = NULL,
                 engines = VALUES(engines), config = VALUES(config), started_at = NOW(), heartbeat_at = NOW()""",
            (self.id, os.getpid(), self.engines_name, json.dumps(self.config)))
        self._thread.start()
        logger.info(f"worker_status {ascii(self.id)} published (heartbeat every {HEARTBEAT_S:.0f} s)")
        return self

    def set(self, state: str, job_id: int | None = None) -> None:
        """Change state now (idle / processing) and beat at once, so the dashboard doesn't wait a full tick."""
        with self._lock:
            self.state, self.job_id = state, job_id
        self.beat()

    def beat(self) -> bool:
        with self._lock:
            state, job_id = self.state, self.job_id
        try:
            jobs._q("UPDATE worker_status SET state = %s, current_job_id = %s, pid = %s, heartbeat_at = NOW() "
                    "WHERE worker_id = %s", (state, job_id, os.getpid(), self.id))
            return True
        except Exception as e:   # a blip to the server PC must not stop the worker; the next tick retries
            logger.warning(f"heartbeat failed: {type(e).__name__}: {e}")
            return False

    def _run(self) -> None:
        while not self._stop.wait(HEARTBEAT_S):
            self.beat()

    def stop(self) -> None:
        self._stop.set()
        with self._lock:
            self.state, self.job_id = "stopped", None
        self.beat()
