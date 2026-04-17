from fastapi import FastAPI, File, UploadFile, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.concurrency import run_in_threadpool
import uvicorn
import os
import time
import logging
from typing import Optional
from dotenv import load_dotenv

from app.models.ppe_detector import PPEDetector
from app.models.face_recognizer import FaceRecognizer
from app import db, storage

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

_ppe_detector: Optional[PPEDetector] = None
_face_recognizer: Optional[FaceRecognizer] = None

# In-memory cache of all face embeddings — refreshed on enrollment
_embeddings_cache: list[dict] = []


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


# ── Startup ──────────────────────────────────────────────────────────────────

@app.on_event("startup")
async def startup():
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
        logger.error(f"PPE detection error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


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
      1. PPE detection (YOLO26m)
      2. Face detection + recognition (InsightFace)
      3. For each face:
           - Known  → return student_id + PPE status → caller logs attendance
           - Unknown → upload clip to Supabase → save unknown_detection → flag teacher
    """
    try:
        start = time.time()
        image_bytes = await image.read()

        # 1 — PPE
        ppe_result = await run_in_threadpool(
            get_ppe_detector().detect, image_bytes, confidence_threshold
        )

        # 2 — Faces
        face_recognizer = get_face_recognizer()
        faces = await run_in_threadpool(face_recognizer.extract_faces, image_bytes)

        known = []
        unknowns = []

        for face in faces:
            match = face_recognizer.identify(face["embedding"], _embeddings_cache)
            if match:
                known.append({
                    "student_id": match["student_id"],
                    "distance": match["distance"],
                    "bbox": face["bbox"],
                    "face_confidence": face["confidence"],
                })
            else:
                # Upload clip to Supabase
                clip_url = await run_in_threadpool(
                    storage.upload_unknown_clip, image_bytes, camera_id
                )
                # Persist unknown detection in DB
                if os.getenv("DB_HOST"):
                    unknown_id = await run_in_threadpool(
                        db.create_unknown_detection,
                        camera_id, schedule_id, clip_url, face["embedding"],
                    )
                else:
                    unknown_id = None

                unknowns.append({
                    "unknown_detection_id": unknown_id,
                    "clip_url": clip_url,
                    "bbox": face["bbox"],
                    "face_confidence": face["confidence"],
                })

        # 3 — Log attendance for known faces
        if os.getenv("DB_HOST") and schedule_id:
            active_schedule = await run_in_threadpool(db.get_active_schedule, camera_id)
            if active_schedule:
                for person in known:
                    thumb_url = await run_in_threadpool(
                        storage.upload_attendance_thumbnail,
                        image_bytes, person["student_id"], camera_id,
                    )
                    await run_in_threadpool(
                        db.log_attendance,
                        person["student_id"],
                        active_schedule["id"],
                        camera_id,
                        "entry",
                        ppe_result["compliance_status"],
                        ppe_result["violations"],
                        thumb_url,
                    )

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
        raise HTTPException(status_code=500, detail=str(e))


# ── Face enrollment ──────────────────────────────────────────────────────────

@app.post("/api/faces/enroll")
async def enroll_face(
    image: UploadFile = File(...),
    student_id: int = Form(...),
):
    """
    Enroll a face for a student.
    Extracts embedding from the image and saves to DB.
    Refreshes the in-memory cache so all cameras immediately recognise the student.
    """
    try:
        image_bytes = await image.read()
        face_recognizer = get_face_recognizer()
        faces = await run_in_threadpool(face_recognizer.extract_faces, image_bytes)

        if not faces:
            raise HTTPException(status_code=422, detail="No face detected in the image")

        # Use highest-confidence face
        face = max(faces, key=lambda f: f["confidence"])

        source_url = None
        if os.getenv("SUPABASE_URL"):
            source_url = await run_in_threadpool(
                storage.upload_attendance_thumbnail, image_bytes, student_id, 0
            )

        embedding_id = None
        if os.getenv("DB_HOST"):
            embedding_id = await run_in_threadpool(
                db.save_embedding, student_id, face["embedding"], source_url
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
        raise HTTPException(status_code=500, detail=str(e))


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
