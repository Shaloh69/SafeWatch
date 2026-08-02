import numpy as np
import cv2
from typing import Optional
import logging

logger = logging.getLogger(__name__)

SIMILARITY_THRESHOLD = 0.4   # cosine distance — lower = more similar


class FaceRecognizer:
    """
    Offline face recognition using InsightFace (buffalo_l model).
    Detects faces in a frame, extracts 512-dim embeddings,
    and compares against a list of known embeddings.
    """

    def __init__(self, model_name: str = "buffalo_l", device: str = "cpu"):
        try:
            from insightface.app import FaceAnalysis
            providers = ["CUDAExecutionProvider"] if device == "cuda" else ["CPUExecutionProvider"]
            self.app = FaceAnalysis(name=model_name, providers=providers)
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

        best_match = None
        best_dist = float("inf")

        for entry in known_embeddings:
            dist = self.cosine_distance(embedding, entry["embedding"])
            if dist < best_dist:
                best_dist = dist
                best_match = entry

        if best_dist <= SIMILARITY_THRESHOLD:
            return {"student_id": best_match["student_id"], "distance": round(best_dist, 4)}

        return None
