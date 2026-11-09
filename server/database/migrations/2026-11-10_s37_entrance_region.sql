-- S3.7 / D-18: per-camera entrance region. A polygon in NORMALISED frame coordinates (0..1, x right, y down),
-- JSON text [[x,y],[x,y],[x,y],...] (>= 3 points), marking the floor inside the room. The offline worker
-- (app/worker/region.py) counts a person track as a walk-by only if its foot point (bottom-centre of the person
-- box) is inside it; people seen through the open door, outside the room, are not walk-bys (real footage 0084).
-- NULL = no region: every track counts (the behaviour before). Set by an admin (PUT /api/cameras/:id/region).
-- Dev DB only until a yes for production (P2).

ALTER TABLE cameras ADD COLUMN entrance_region TEXT NULL DEFAULT NULL AFTER status;

-- Undo:
-- ALTER TABLE cameras DROP COLUMN entrance_region;
