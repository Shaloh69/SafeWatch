from fastapi import FastAPI, File, UploadFile, Form, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.concurrency import run_in_threadpool
import uvicorn
import asyncio
import os
import time
import logging
from typing import Optional
import httpx
from dotenv import load_dotenv

import cv2
import numpy as np

from app.models.ppe_detector import PPEDetector
from app.models.face_recognizer import FaceRecognizer, SIMILARITY_THRESHOLD
from app import db, storage, quality
from app.tracklet import TrackletManager
from app.presence import PersonPresenceTracker
from app.crops import match_person_box, crop_image

ENROLLMENT_ANGLES = ["front", "down", "left", "right", "no_glasses"]

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)

app = FastAPI(
    title="SafeWatch AI Service",
    description="YOLO26m PPE detection + InsightFace attendance recognition",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Shared-secret auth ────────────────────────────────────────────────────────
# AIserver is reachable over the public internet via the Cloudflare Tunnel and
# handles frame uploads + biometric embeddings for minors, but every route was
# unauthenticated. Every caller (APIserver, camera-ingestion agents) sends the
# same shared secret as a header; only /health is exempt (used for plain
# uptime checks). One shared secret for now — a single key can't distinguish
# which camera actually sent a frame, but that's fine until there's a real
# fleet of per-camera Pi agents (SAFEWATCH_CAMERA_AGENT.md), not something to
# over-build on day one.
@app.middleware("http")
async def require_internal_key(request: Request, call_next):
    if request.url.path == "/health":
        return await call_next(request)

    expected = os.getenv("INTERNAL_API_KEY")
    if not expected:
        logger.error("INTERNAL_API_KEY is not set — refusing all non-/health requests")
        return JSONResponse(status_code=503, content={"error": "Server auth not configured"})

    if request.headers.get("x-internal-key") != expected:
        return JSONResponse(status_code=401, content={"error": "Invalid or missing internal key"})

    return await call_next(request)


_ppe_detector: Optional[PPEDetector] = None
_face_recognizer: Optional[FaceRecognizer] = None

# In-memory cache of all face embeddings — refreshed on enrollment
_embeddings_cache: list[dict] = []

# SAFEWATCH_MODEL_TRAINING.md C1a: one SORT tracker + tracklet buffer per
# camera, process-lifetime (same pattern as _embeddings_cache) -- a
# walking student's detections across consecutive frames get grouped into
# one tracklet, with ONE recognition decision made from the best-scoring
# frame once their tracklet ends, instead of judging every frame alone.
_tracklet_manager = TrackletManager()

# SAFEWATCH_DETECTION_RELIABILITY.md Fix 1, the same tracker mechanism
# applied one level earlier than identity: tracks the PPE detector's own
# "person" box so an unsupervised-violation alert with no face to attach an
# identity to still requires the person to have persisted for multiple
# consecutive frames before it's treated as real, not a single frame.
_person_tracker = PersonPresenceTracker()

# A known face re-detected within this many seconds of their last attendance_logs
# row (same student+schedule) is treated as the same sighting, not a new one — a
# continuously-posting camera would otherwise flood attendance_logs with one row
# per frame. Past this gap, it's logged as a genuine 're-entry'.
RE_ENTRY_GAP_SECONDS = 300

# Same idea, scoped to unsupervised_alerts (fix 2.8) — an off-schedule
# non-compliant sighting re-detected within this window is the same ongoing
# incident, not a fresh alert.
UNSUPERVISED_ALERT_GAP_SECONDS = 300


# ── Lazy loaders ────────────────────────────────────────────────────────────

def get_ppe_detector() -> PPEDetector:
    global _ppe_detector
    if _ppe_detector is None:
        _ppe_detector = PPEDetector(
            model_path=os.getenv("MODEL_PATH", "./models/ppe.pt"),
            device=os.getenv("DEVICE", "cpu"),
            confidence=float(os.getenv("CONFIDENCE_THRESHOLD", "0.5")),
        )
    return _ppe_detector


def get_face_recognizer() -> FaceRecognizer:
    global _face_recognizer
    if _face_recognizer is None:
        _face_recognizer = FaceRecognizer(device=os.getenv("DEVICE", "cpu"))
    return _face_recognizer


def refresh_embeddings_cache():
    global _embeddings_cache
    _embeddings_cache = db.fetch_all_embeddings()
    logger.info(f"Embeddings cache refreshed — {len(_embeddings_cache)} entries")


# ── Real-time event bridge ───────────────────────────────────────────────────
# AIserver has no Socket.IO of its own — APIserver owns it entirely
# (Documentation.md §4.2). After a DB write here, this pushes the corresponding
# event to APIserver's POST /api/internal/events, which does the actual
# req.io.emit(...). Short retry-with-backoff rather than fire-and-forget: the
# DB row is already committed either way, so a dropped push only costs the
# *live* update (a dashboard querying the REST API directly still sees it) —
# but that live update is the entire point of this bridge, so a restart of
# APIserver shouldn't be able to silently eat it.
NOTIFY_RETRY_DELAYS = (0.5, 1.0, 2.0)
# Connect timeout capped well below the overall timeout: on a dual-stack
# "localhost" (or a host with a slow/no route), a plain connection-refused can
# otherwise take 2s+ to surface (observed while testing this), which would
# make each retry attempt as slow as the backoff itself.
NOTIFY_TIMEOUT = httpx.Timeout(2.5, connect=1.0)


async def notify_apiserver(event: str, payload: dict) -> None:
    api_url = os.getenv("API_SERVER_URL")
    internal_key = os.getenv("INTERNAL_API_KEY")
    if not api_url or not internal_key:
        return

    async with httpx.AsyncClient(timeout=NOTIFY_TIMEOUT) as client:
        for attempt, delay in enumerate((0.0,) + NOTIFY_RETRY_DELAYS):
            if delay:
                await asyncio.sleep(delay)
            try:
                resp = await client.post(
                    f"{api_url}/api/internal/events",
                    json={"event": event, "payload": payload},
                    headers={"x-internal-key": internal_key},
                )
                resp.raise_for_status()
                return
            except Exception as e:
                logger.warning(f"notify_apiserver: attempt {attempt + 1} failed for {event}: {e}")

    logger.error(f"notify_apiserver: giving up on {event} after {len(NOTIFY_RETRY_DELAYS) + 1} attempts")


def find_matching_pending_unknown(embedding: list[float], pending: list[dict]) -> Optional[int]:
    """
    Same cosine-distance comparison used for known-face identification, but
    against the pending unknown_detections queue — so a face that's already
    been flagged and is simply still in view doesn't get a second (or
    twentieth) row and clip upload before a teacher has even reviewed the first.
    Returns the matching unknown_detections.id, or None if this is a new face.
    """
    best_id = None
    best_dist = float("inf")
    for entry in pending:
        dist = FaceRecognizer.cosine_distance(embedding, entry["embedding"])
        if dist < best_dist:
            best_dist = dist
            best_id = entry["id"]
    return best_id if best_dist <= SIMILARITY_THRESHOLD else None


# ── Startup ──────────────────────────────────────────────────────────────────

@app.on_event("startup")
async def startup():
    # S4.2: load a deployed PPE model now, so a model on another taxonomy stops the service at
    # startup (ModelTaxonomyMismatch, both class lists logged) instead of mislabelling boxes later.
    # No model file yet = PPE stays unavailable, as before (lazy load fails on first use).
    model_path = os.getenv("MODEL_PATH", "./models/ppe.pt")
    if os.path.exists(model_path):
        await run_in_threadpool(get_ppe_detector)
    else:
        logger.warning(f"No PPE model at {model_path}: PPE detection unavailable until one is deployed")
    if os.getenv("DB_HOST"):
        await run_in_threadpool(refresh_embeddings_cache)


# ── Basic endpoints ──────────────────────────────────────────────────────────

@app.get("/")
async def root():
    return {"service": "SafeWatch AI Service", "status": "running", "version": "2.0.0"}


@app.get("/health")
async def health():
    return {"status": "healthy", "timestamp": time.time()}


@app.get("/api/stats")
async def get_stats():
    return {
        "ppe_model":  {"loaded": _ppe_detector is not None, "path": os.getenv("MODEL_PATH", "./models/ppe.pt")},
        "face_model": {"loaded": _face_recognizer is not None, "known_students": len(_embeddings_cache)},
        "device": os.getenv("DEVICE", "cpu"),
        "confidence_threshold": float(os.getenv("CONFIDENCE_THRESHOLD", "0.5")),
    }


# ── PPE-only detection (original endpoint — unchanged) ───────────────────────

@app.post("/api/detect")
async def detect_ppe(
    image: UploadFile = File(...),
    camera_id: str = Form(default="unknown"),
    confidence_threshold: Optional[float] = Form(default=None),
):
    """PPE compliance check only — no face recognition."""
    try:
        start = time.time()
        image_bytes = await image.read()
        result = await run_in_threadpool(get_ppe_detector().detect, image_bytes, confidence_threshold)
        return JSONResponse({
            "success": True,
            "camera_id": camera_id,
            **result,
            "processing_time_ms": round((time.time() - start) * 1000, 2),
            "timestamp": time.time(),
        })
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        # Full detail logged server-side; the client only gets a generic
        # message (SAFEWATCH_AUDIT_AND_MAINTENANCE.md §1.1 -- same reasoning
        # as APIserver's centralized error handler: don't leak internal
        # exception text to callers).
        logger.error(f"PPE detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


# ── Full frame processing — PPE + Face + Attendance ─────────────────────────

@app.post("/api/frame/process")
async def process_frame(
    image: UploadFile = File(...),
    camera_id: int = Form(...),
    schedule_id: Optional[int] = Form(default=None),
    confidence_threshold: Optional[float] = Form(default=None),
):
    """
    Full pipeline for a camera frame:
      1. PPE detection (YOLO26m) — runs on this frame directly, always.
      2. Face detection (InsightFace) — every detected face feeds a
         per-camera SORT tracker (app.tracklet, C1a); identification is
         NOT run per-frame here. Every "person" box PPE detected also feeds a
         second, independent SORT tracker (app.presence) so a person with no
         face ever visible still needs multi-frame confirmation before
         anything fires off them (SAFEWATCH_DETECTION_RELIABILITY.md Fix 1).
      3. For each tracklet that just finished this call (someone's visit
         just concluded): identify once from that tracklet's best-scoring
         frame, then log attendance / flag an unsupervised violation using
         that tracklet's PPE status -- aggregated across every frame it held
         (Fix 1: a violation must hold across multiple frames before it's
         logged, not fire off whichever single frame won on quality).
           - Known  → attendance logged (if a schedule covers this camera)
           - Unknown → clip uploaded, unknown_detection saved, teacher flagged
      4. For each faceless person just CONFIRMED by the presence tracker
         (Fix 1, step 2 above): flag an unsupervised violation with no
         identity attached, same as before but no longer reacting to a
         single frame.

    Note this means the response's known_faces/unknown_faces reflect
    whichever tracklets resolved on THIS call, not every face currently
    visible in this frame — most calls, no one's tracklet has just ended,
    so both lists are often empty even while people are on screen.
    """
    try:
        start = time.time()
        image_bytes = await image.read()

        # 1 — PPE
        ppe_result = await run_in_threadpool(
            get_ppe_detector().detect, image_bytes, confidence_threshold
        )

        # 2 — Faces. SAFEWATCH_MODEL_TRAINING.md C1a: detections feed a
        # per-camera SORT tracker (app.tracklet.TrackletManager) instead of
        # being identified immediately -- a walking student's detections
        # across consecutive frames group into one tracklet, and a SINGLE
        # identification decision gets made from that tracklet's best-
        # scoring frame once their visit ends (they leave frame, or
        # tracking loses them), not once per raw frame.
        face_recognizer = get_face_recognizer()
        faces = await run_in_threadpool(face_recognizer.extract_faces, image_bytes)

        nparr = np.frombuffer(image_bytes, np.uint8)
        image_array = cv2.imdecode(nparr, cv2.IMREAD_COLOR)

        # PPE detection's own "person" boxes, independent of face detection
        # -- used both to gate presence below (Fix 1) and, per face, to find
        # which person box belongs to it for the C1b person crop.
        person_boxes = [d["bbox"] for d in ppe_result["detections"] if d["class"] == "person"]

        finalized_tracklets = _tracklet_manager.update(
            camera_id,
            [
                {
                    "bbox": face["bbox"],
                    "embedding": face["embedding"],
                    "confidence": face["confidence"],
                    "pose": face["pose"],
                    "image_bgr": image_array,
                    "image_bytes": image_bytes,
                    "ppe_status": ppe_result["compliance_status"],
                    "violations": ppe_result["violations"],
                    # SAFEWATCH_MODEL_TRAINING.md C1b: which person box (if
                    # any) this specific face belongs to, for the eventual
                    # person crop.
                    "person_bbox": match_person_box(face["bbox"], person_boxes),
                }
                for face in faces
            ],
            now=time.time(),
        )

        # SAFEWATCH_DETECTION_RELIABILITY.md Fix 1: person-presence gate,
        # independent of face detection (app.presence) -- fed every frame so
        # a track survives a person briefly glancing toward the camera; only
        # acted on below once a track is CONFIRMED (held for
        # PRESENCE_MIN_FRAMES consecutive frames).
        confirmed_presences = _person_tracker.update(
            camera_id,
            person_boxes,
            ppe_result["compliance_status"],
            ppe_result["violations"],
            bool(faces),
            image_bytes,
            time.time(),
        )

        known = []
        unknowns = []

        # 3 — For each tracklet that just finished this call (a visit just
        # concluded), identify once and log attendance / flag an
        # unsupervised violation using THAT tracklet's best-quality frame
        # (embedding, PPE status, and image all come from the same frame --
        # not the current call's frame, which may not even contain this
        # person anymore by the time their tracklet resolves).
        active_schedule = None
        if os.getenv("DB_HOST"):
            active_schedule = await run_in_threadpool(db.get_active_schedule, camera_id, schedule_id)

        for tracklet in finalized_tracklets:
            match = face_recognizer.identify(tracklet.best_embedding, _embeddings_cache)
            student_id = match["student_id"] if match else None

            # SAFEWATCH_MODEL_TRAINING.md C1b: both crop types, generated
            # once here (from the SAME best-scoring frame identity was
            # resolved from) and reused by whichever branch below actually
            # needs them -- not duplicated per branch. person_crop is None
            # when no PPE "person" box matched this tracklet's face.
            face_crop_bytes = await run_in_threadpool(
                crop_image, tracklet.best_image_bytes, tracklet.best_face_bbox
            )
            person_crop_bytes = None
            if tracklet.best_person_bbox:
                person_crop_bytes = await run_in_threadpool(
                    crop_image, tracklet.best_image_bytes, tracklet.best_person_bbox, 0.1
                )

            if match:
                known.append({"student_id": student_id, "distance": match["distance"]})
            else:
                existing_unknown_id = None
                if os.getenv("DB_HOST"):
                    pending = await run_in_threadpool(db.get_pending_unknown_embeddings)
                    existing_unknown_id = find_matching_pending_unknown(tracklet.best_embedding, pending)

                if existing_unknown_id is not None:
                    # Same not-yet-named face already queued for review — don't
                    # re-upload a clip or add a duplicate row for the same visit.
                    unknown_id = existing_unknown_id
                    clip_url = None
                else:
                    # clip_url kept as an alias of the face crop for existing
                    # readers; person_crop_url is the new C1b column.
                    clip_url = await run_in_threadpool(
                        storage.upload_unknown_clip, face_crop_bytes, camera_id
                    )
                    person_crop_url = None
                    if person_crop_bytes:
                        person_crop_url = await run_in_threadpool(
                            storage.upload_unknown_clip, person_crop_bytes, camera_id
                        )
                    if os.getenv("DB_HOST"):
                        # C1a confidence tier: identify() already said this
                        # isn't a confident match -- check the looser band
                        # so the review queue can suggest a name instead of
                        # a blank "who is this?" for a borderline case.
                        possible = face_recognizer.find_possible_match(
                            tracklet.best_embedding, _embeddings_cache
                        )
                        unknown_id = await run_in_threadpool(
                            db.create_unknown_detection,
                            camera_id, schedule_id, clip_url, tracklet.best_embedding,
                            possible["student_id"] if possible else None,
                            possible["distance"] if possible else None,
                            clip_url, person_crop_url,
                        )
                        await notify_apiserver("unknown:detected", {
                            "unknown_detection_id": unknown_id,
                            "camera_id": camera_id,
                            "clip_url": clip_url,
                            "person_crop_url": person_crop_url,
                            "possible_match_student_id": possible["student_id"] if possible else None,
                            "detected_at": time.time(),
                        })
                    else:
                        unknown_id = None

                unknowns.append({
                    "unknown_detection_id": unknown_id,
                    "clip_url": clip_url,
                    "face_confidence": tracklet.best_quality_score,
                })

            if not os.getenv("DB_HOST"):
                continue

            if active_schedule and student_id is not None:
                gap_seconds = await run_in_threadpool(
                    db.get_last_attendance_gap_seconds, student_id, active_schedule["id"],
                )
                if gap_seconds is not None and gap_seconds < RE_ENTRY_GAP_SECONDS:
                    continue  # same sighting as their last logged row — not a new one

                # thumb_url kept as an alias of the face crop for existing
                # readers; person_crop_url is the new C1b column. Extends
                # the same crop-instead-of-thumbnail treatment to KNOWN
                # matches too, not just unknowns (C1b: "every attendance
                # record has a consistent 'last seen' thumbnail").
                thumb_url = await run_in_threadpool(
                    storage.upload_attendance_thumbnail,
                    face_crop_bytes, student_id, camera_id,
                )
                person_crop_url = None
                if person_crop_bytes:
                    person_crop_url = await run_in_threadpool(
                        storage.upload_attendance_thumbnail,
                        person_crop_bytes, student_id, camera_id,
                    )
                attendance_id = await run_in_threadpool(
                    db.log_attendance,
                    student_id,
                    active_schedule["id"],
                    camera_id,
                    "re-entry" if gap_seconds is not None else "entry",
                    tracklet.best_ppe_status,
                    tracklet.best_violations,
                    thumb_url,
                    thumb_url, person_crop_url,
                )
                await notify_apiserver("attendance:marked", {
                    "attendance_log_id": attendance_id,
                    "student_id": student_id,
                    "schedule_id": active_schedule["id"],
                    "camera_id": camera_id,
                    "ppe_status": tracklet.best_ppe_status,
                    "violations": tracklet.best_violations,
                })
            elif not active_schedule and tracklet.best_ppe_status == "NON_COMPLIANT":
                # Policy (SAFEWATCH_FUNCTIONALITY_REVAMP.md §2.8): someone
                # non-compliant with no supervising session running is a
                # *more* important safety signal than one during a scheduled
                # session, not a less important one — record and flag it
                # rather than silently dropping it because there's no
                # schedule to attach it to.
                gap_seconds = await run_in_threadpool(
                    db.get_last_unsupervised_alert_gap_seconds, camera_id, student_id,
                )
                if gap_seconds is not None and gap_seconds < UNSUPERVISED_ALERT_GAP_SECONDS:
                    continue  # same ongoing sighting, not a new alert

                thumb_url = await run_in_threadpool(
                    storage.upload_attendance_thumbnail,
                    tracklet.best_image_bytes, student_id or 0, camera_id,
                )
                alert_id = await run_in_threadpool(
                    db.create_unsupervised_alert,
                    camera_id,
                    student_id,
                    tracklet.best_ppe_status,
                    tracklet.best_violations,
                    thumb_url,
                )
                await notify_apiserver("safety:unsupervised_alert", {
                    "alert_id": alert_id,
                    "camera_id": camera_id,
                    "student_id": student_id,
                    "ppe_status": tracklet.best_ppe_status,
                    "violations": tracklet.best_violations,
                    "detected_at": time.time(),
                })

        # A NON_COMPLIANT person with no face ever detected across their
        # whole tracked presence (body visible, face never is) has no face
        # tracklet to attach an identity to -- but per Fix 1, it still needs
        # to have persisted for multiple consecutive frames (app.presence)
        # before this fires, not react to a single frame the way this used
        # to before the reliability pass.
        if os.getenv("DB_HOST") and not active_schedule:
            for presence in confirmed_presences:
                if not (presence.all_frames_faceless and presence.ppe_status == "NON_COMPLIANT"):
                    continue
                gap_seconds = await run_in_threadpool(
                    db.get_last_unsupervised_alert_gap_seconds, camera_id, None,
                )
                if gap_seconds is not None and gap_seconds < UNSUPERVISED_ALERT_GAP_SECONDS:
                    continue  # same ongoing incident, not a new alert

                thumb_url = await run_in_threadpool(
                    storage.upload_attendance_thumbnail, presence.image_bytes, 0, camera_id,
                )
                alert_id = await run_in_threadpool(
                    db.create_unsupervised_alert,
                    camera_id, None,
                    presence.ppe_status, presence.violations, thumb_url,
                )
                await notify_apiserver("safety:unsupervised_alert", {
                    "alert_id": alert_id,
                    "camera_id": camera_id,
                    "student_id": None,
                    "ppe_status": presence.ppe_status,
                    "violations": presence.violations,
                    "detected_at": time.time(),
                })

        processing_ms = round((time.time() - start) * 1000, 2)
        logger.info(
            f"[cam {camera_id}] frame processed — "
            f"{len(known)} known, {len(unknowns)} unknown, {processing_ms}ms"
        )

        return JSONResponse({
            "success": True,
            "camera_id": camera_id,
            "ppe": ppe_result,
            "known_faces": known,
            "unknown_faces": unknowns,
            "processing_time_ms": processing_ms,
            "timestamp": time.time(),
        })

    except Exception as e:
        logger.error(f"Frame processing error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


# ── Face enrollment ──────────────────────────────────────────────────────────

@app.post("/api/faces/enroll")
async def enroll_face(
    image: UploadFile = File(...),
    student_id: int = Form(...),
    angle: Optional[str] = Form(default=None),
):
    """
    Enroll a face for a student.
    Extracts embedding from the image and saves to DB.
    Refreshes the in-memory cache so all cameras immediately recognise the student.

    SAFEWATCH_MODEL_TRAINING.md C1/C1a: enrollment supports multiple photos
    per student (this endpoint already did, every call is a fresh INSERT --
    the actual gap was that no dashboard UI ever called it more than once
    per student). `angle` tags which of the recommended capture angles this
    photo covers, for the enrollment UI's progress display; enrollment via
    the unknown-face flow (routes/unknowns.js) doesn't know an angle and
    leaves it null, which is fine -- angle is a UX aid, not a matching input.
    """
    if angle is not None and angle not in ENROLLMENT_ANGLES:
        raise HTTPException(status_code=400, detail=f"angle must be one of {ENROLLMENT_ANGLES}")

    try:
        image_bytes = await image.read()
        face_recognizer = get_face_recognizer()
        faces = await run_in_threadpool(face_recognizer.extract_faces, image_bytes)

        if not faces:
            raise HTTPException(status_code=422, detail="No face detected in the image")

        # Use highest-confidence face
        face = max(faces, key=lambda f: f["confidence"])

        # C1: "reject blurry, poorly-lit, or heavily-occluded photos at
        # enrollment rather than accepting whatever comes through" -- checked
        # here, before anything is persisted, not left to degrade matching
        # quality silently later.
        nparr = np.frombuffer(image_bytes, np.uint8)
        image_array = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        acceptable, reason = await run_in_threadpool(
            quality.is_acceptable_quality, image_array, face["confidence"]
        )
        if not acceptable:
            raise HTTPException(status_code=422, detail=reason)

        source_url = None
        if os.getenv("SUPABASE_URL"):
            source_url = await run_in_threadpool(
                storage.upload_attendance_thumbnail, image_bytes, student_id, 0
            )

        embedding_id = None
        if os.getenv("DB_HOST"):
            embedding_id = await run_in_threadpool(
                db.save_embedding, student_id, face["embedding"], source_url, angle
            )
            await run_in_threadpool(refresh_embeddings_cache)

        return JSONResponse({
            "success": True,
            "student_id": student_id,
            "embedding_id": embedding_id,
            "face_confidence": face["confidence"],
            "cache_size": len(_embeddings_cache),
        })

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Enrollment error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")


@app.get("/api/faces/enrollment-status/{student_id}")
async def enrollment_status(student_id: int):
    """Which of the recommended capture angles (C1a) this student already
    has a photo for -- backs the enrollment UI's progress checklist."""
    if not os.getenv("DB_HOST"):
        raise HTTPException(status_code=503, detail="DB not configured")
    covered = await run_in_threadpool(db.get_enrollment_angles, student_id)
    return {
        "student_id": student_id,
        "angles_covered": covered,
        "angles_missing": [a for a in ENROLLMENT_ANGLES if a not in covered],
    }


@app.post("/api/faces/refresh-cache")
async def refresh_cache():
    """Force-reload all embeddings from DB into memory."""
    if not os.getenv("DB_HOST"):
        raise HTTPException(status_code=503, detail="DB not configured")
    await run_in_threadpool(refresh_embeddings_cache)
    return {"success": True, "cache_size": len(_embeddings_cache)}


if __name__ == "__main__":
    uvicorn.run(
        "app.main:app",
        host=os.getenv("HOST", "0.0.0.0"),
        port=int(os.getenv("PORT", "8000")),
        workers=int(os.getenv("WORKERS", "1")),
        reload=False,
    )
