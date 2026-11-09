'use client';
import { useState } from 'react';
import CropImage from '@/components/CropImage';

/**
 * SAFEWATCH_MODEL_TRAINING.md C1b / SAFEWATCH_DESIGN_AND_HOSTING.md §3.7 —
 * one shared thumbnail component, not three one-off implementations.
 * Used in: the attendance sheet (face-crop only, small, inline), the
 * unknown-face review queue (face crop + person crop side by side), and
 * the "possible match" confidence tier (same two-crop treatment, since it
 * reuses the unknowns review UI).
 */
interface DetectionThumbnailProps {
  faceCropUrl?: string | null;
  personCropUrl?: string | null;
  alt: string;
  /** 'inline' — a single small face crop for a table row.
   *  'side-by-side' — both crops together, for a review card/modal. */
  variant?: 'inline' | 'side-by-side';
}

function Crop({ url, alt, sizeClass }: { url?: string | null; alt: string; sizeClass: string }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  // Graceful placeholder, not a broken-image icon — a crop can legitimately
  // be missing (a manual attendance mark has no camera frame at all; a
  // tracklet with no matching person box has no person crop) or fail to
  // load, and neither should look like an error.
  if (!url || failed) {
    return (
      <div className={`${sizeClass} flex items-center justify-center bg-surface-raised text-foreground-muted rounded text-[10px] shrink-0`}>
        no image
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Enlarge ${alt}`}
        className={`relative ${sizeClass} rounded overflow-hidden bg-surface-raised shrink-0 hover:opacity-80 focus:outline-none focus:ring-2 focus:ring-accent`}
      >
        <CropImage src={url} alt={alt} fill className="object-cover" onError={() => setFailed(true)} />
      </button>
      {open && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50"
          onClick={() => setOpen(false)}
        >
          <div className="relative w-[min(90vw,600px)] h-[min(90vh,600px)]">
            <CropImage src={url} alt={alt} fill className="object-contain" />
          </div>
        </div>
      )}
    </>
  );
}

export default function DetectionThumbnail({
  faceCropUrl,
  personCropUrl,
  alt,
  variant = 'side-by-side',
}: DetectionThumbnailProps) {
  if (variant === 'inline') {
    return <Crop url={faceCropUrl} alt={`${alt} — face`} sizeClass="w-10 h-10" />;
  }
  return (
    <div className="flex gap-2">
      <Crop url={faceCropUrl} alt={`${alt} — face`} sizeClass="w-24 h-24" />
      <Crop url={personCropUrl} alt={`${alt} — full context`} sizeClass="w-24 h-24" />
    </div>
  );
}
