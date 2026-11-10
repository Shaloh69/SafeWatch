import os

import numpy as np
import cv2
from typing import Optional
import logging

logger = logging.getLogger(__name__)

SIMILARITY_THRESHOLD = 0.4   # cosine distance — lower = more similar

# SAFEWATCH_MODEL_TRAINING.md C1a: "Add a confidence tier between 'known'
# and 'unknown.' For a tracklet whose best-available frames are still
# borderline... don't force a binary decision -- surface it as 'possible
# match, needs confirmation.'" A distance beyond SIMILARITY_THRESHOLD but
# within this looser band is a possible match; anything beyond THIS is
# treated as a genuine unknown. Picked as a starting multiple of
# SIMILARITY_THRESHOLD, not calibrated against real data yet -- same
# "calibrate against real verification pairs" principle as
# SIMILARITY_THRESHOLD itself (scripts/calibrate_threshold.py), which this
# should eventually be checked against too once enough real enrollment data
# exists to make that meaningful.
POSSIBLE_MATCH_THRESHOLD = 0.55


class FaceRecognizer:
    """
    Offline face recognition using InsightFace (buffalo_l model).
    Detects faces in a frame, extracts 512-dim embeddings,
    and compares against a list of known embeddings.
    """

    def __init__(self, model_name: str = "buffalo_l", device: str = "cpu", allowed_modules: list[str] | None = None):
        # allowed_modules: the offline worker loads only detection + 3D landmarks (pose) + recognition
        # (buffalo_l also ships 2D landmarks and gender/age, which nothing here reads): less RAM and CPU.
        try:
            from insightface.app import FaceAnalysis
            providers = ["CUDAExecutionProvider"] if device == "cuda" else ["CPUExecutionProvider"]
            # INSIGHTFACE_ROOT: where models/<model_name> lives (default ~/.insightface); a guest PC keeps it off C:
            root = os.getenv("INSIGHTFACE_ROOT", "~/.insightface")
            self.app = FaceAnalysis(name=model_name, root=root, providers=providers, allowed_modules=allowed_modules)
            self.app.prepare(ctx_id=0 if device == "cuda" else -1, det_size=(640, 640))
            logger.info(f"InsightFace loaded ({model_name}) on {device}")
        except Exception as e:
            logger.error(f"Failed to load InsightFace: {e}")
            raise RuntimeError(f"InsightFace init failed: {e}")

    def extract_faces(self, image_bytes: bytes) -> list[dict]:
        """
        Detect all faces in the image and return their embeddings + bboxes.

        Returns list of:
          { "embedding": [float x 512], "bbox": {x,y,w,h}, "confidence": float }
        """
        nparr = np.frombuffer(image_bytes, np.uint8)
        image = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("Could not decode image")
        return self.extract_faces_array(image)

    def extract_faces_array(self, image: np.ndarray) -> list[dict]:
        """Same as extract_faces() on an already-decoded BGR frame."""
        # InsightFace expects BGR (same as OpenCV)
        faces = self.app.get(image)

        results = []
        for face in faces:
            x1, y1, x2, y2 = face.bbox.astype(int)
            # buffalo_l already estimates head pose directly (no separate
            # model/derivation needed) -- [pitch, yaw, roll] in degrees.
            # Used by app.tracking's tracklet frame-scoring (C1a: "how close
            # to frontal the estimated head pose is").
            pose = face.get("pose")
            results.append({
                "embedding": face.normed_embedding.tolist(),   # 512-dim, already L2-normalised
                "bbox": {
                    "x": int(x1),
                    "y": int(y1),
                    "width": int(x2 - x1),
                    "height": int(y2 - y1),
                },
                "confidence": float(face.det_score),
                "pose": {
                    "pitch": float(pose[0]),
                    "yaw": float(pose[1]),
                    "roll": float(pose[2]),
                } if pose is not None else None,
            })

        return results

    @staticmethod
    def cosine_distance(a: list[float], b: list[float]) -> float:
        """Lower = more similar. Range [0, 2]. Match threshold ≈ 0.4."""
        va = np.array(a, dtype=np.float32)
        vb = np.array(b, dtype=np.float32)
        return float(1.0 - np.dot(va, vb) / (np.linalg.norm(va) * np.linalg.norm(vb) + 1e-8))

    @staticmethod
    def _best_match(embedding: list[float], known_embeddings: list[dict]) -> tuple[Optional[dict], float]:
        best_match = None
        best_dist = float("inf")
        for entry in known_embeddings:
            dist = FaceRecognizer.cosine_distance(embedding, entry["embedding"])
            if dist < best_dist:
                best_dist = dist
                best_match = entry
        return best_match, best_dist

    def identify(
        self,
        embedding: list[float],
        known_embeddings: list[dict],   # [{"student_id": int, "embedding": list[float]}, ...]
    ) -> Optional[dict]:
        """
        Compare embedding against all known embeddings.
        Returns the best match or None if no match is close enough.

        Returns: { "student_id": int, "distance": float } or None
        """
        if not known_embeddings:
            return None

        best_match, best_dist = self._best_match(embedding, known_embeddings)
        if best_dist <= SIMILARITY_THRESHOLD:
            return {"student_id": best_match["student_id"], "distance": round(best_dist, 4)}

        return None

    def find_possible_match(
        self,
        embedding: list[float],
        known_embeddings: list[dict],
    ) -> Optional[dict]:
        """
        C1a's confidence tier: called only when identify() has already
        returned None (not confident enough) -- checks whether the best
        candidate falls within the looser POSSIBLE_MATCH_THRESHOLD band.
        Deliberately separate from identify() rather than a third return
        state on the same method: a possible match must never be silently
        treated as confirmed by a caller that doesn't know to check for it
        (attendance logging, the actual identify() call sites, are
        unaffected by this method existing at all).

        Returns: { "student_id": int, "distance": float } or None
        """
        if not known_embeddings:
            return None

        best_match, best_dist = self._best_match(embedding, known_embeddings)
        if SIMILARITY_THRESHOLD < best_dist <= POSSIBLE_MATCH_THRESHOLD:
            return {"student_id": best_match["student_id"], "distance": round(best_dist, 4)}

        return None
