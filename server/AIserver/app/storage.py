"""
Supabase Storage — clips and thumbnails for SafeWatch.
Buckets:
  unknown-clips   — short clips / frames of unrecognised faces (flagged for teacher)
  attendance      — thumbnail frames of recognised students at entry
"""

import os
import uuid
import logging
from supabase import create_client, Client

logger = logging.getLogger(__name__)

BUCKET_UNKNOWNS    = "unknown-clips"
BUCKET_ATTENDANCE  = "attendance"

_client: Client | None = None


def get_client() -> Client:
    global _client
    if _client is None:
        url = os.environ["SUPABASE_URL"]
        key = os.environ["SUPABASE_SERVICE_KEY"]   # service role key (not anon)
        _client = create_client(url, key)
        logger.info("Supabase storage client initialised")
    return _client


def upload_unknown_clip(image_bytes: bytes, camera_id: int) -> str:
    """
    Upload an unknown face frame to Supabase.
    Returns the public URL.
    """
    client = get_client()
    filename = f"camera_{camera_id}/{uuid.uuid4().hex}.jpg"
    client.storage.from_(BUCKET_UNKNOWNS).upload(
        path=filename,
        file=image_bytes,
        file_options={"content-type": "image/jpeg"},
    )
    return client.storage.from_(BUCKET_UNKNOWNS).get_public_url(filename)


def upload_attendance_thumbnail(image_bytes: bytes, student_id: int, camera_id: int) -> str:
    """
    Upload a thumbnail frame when a student is logged as present.
    Returns the public URL.
    """
    client = get_client()
    filename = f"student_{student_id}/camera_{camera_id}/{uuid.uuid4().hex}.jpg"
    client.storage.from_(BUCKET_ATTENDANCE).upload(
        path=filename,
        file=image_bytes,
        file_options={"content-type": "image/jpeg"},
    )
    return client.storage.from_(BUCKET_ATTENDANCE).get_public_url(filename)
