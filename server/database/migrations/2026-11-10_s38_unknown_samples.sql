-- S3.8 / D-23: a pending Unknown keeps its best K sightings, not just the first. `samples` = JSON list (best first) of
-- {score, embedding[512], face_crop_url, person_crop_url}, written by the offline worker (app/worker/store.py):
-- a repeat sighting with a better face replaces the preview crop the teacher names from, and naming the Unknown
-- (APIserver POST /api/unknowns/:id/enroll) enrolls every sample's embedding, so the student is recognised the next
-- time they walk past from another angle. NULL = a row from before this column (enroll falls back to `embedding`).
-- Embeddings are biometric data: this column is never returned by the API (same rule as S-10).
-- Dev DB only until a yes for production (P2).

ALTER TABLE unknown_detections ADD COLUMN samples JSON NULL DEFAULT NULL AFTER embedding;

-- Undo:
-- ALTER TABLE unknown_detections DROP COLUMN samples;
