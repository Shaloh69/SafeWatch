'use client';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { toast } from 'sonner';
import api from '@/lib/api';

interface AttendancePayload { student_name?: string; ppe_status?: string }

// Same real-time wiring as Admin Console's useRealtimeToasts (see that file's
// fuller comment), plus a live pending-unknowns count — the "more prominent
// live-alert surface (unknown-face queue...)" the Teacher Portal specifically
// needs (SAFEWATCH_DESIGN_AND_HOSTING.md §1): this is the app "open in the
// background during a class session, glanced at rather than stared at," so
// the queue count is surfaced in the persistent nav itself, not just on the
// dashboard page.
export default function useRealtimeAlerts() {
  const [pendingUnknowns, setPendingUnknowns] = useState(0);

  useEffect(() => {
    api.get<{ id: number }[]>('/api/unknowns?status=pending')
      .then(r => setPendingUnknowns(r.data.length))
      .catch(() => {});

    const socket = io(process.env.NEXT_PUBLIC_API_URL, { transports: ['websocket'] });

    socket.on('unknown:detected', () => {
      setPendingUnknowns(n => n + 1);
      toast.info('New unrecognized face detected', { description: 'Review it in Unknowns.' });
    });

    socket.on('unknown:enrolled', () => {
      setPendingUnknowns(n => Math.max(0, n - 1));
    });

    socket.on('attendance:marked', (payload: AttendancePayload & { backfilled?: boolean }) => {
      // R-12: naming an Unknown backfills PAST walk-bys as attendance; the person naming already knows, and a sticky
      // red toast for an old walk-by would read as a new violation. The dashboards still reload on the event.
      if (payload.backfilled) return;
      const name = payload.student_name ?? 'A student';
      if (payload.ppe_status === 'NON_COMPLIANT') {
        // PPE compliance warnings need explicit dismissal, not auto-dismiss
        // (SAFEWATCH_DESIGN_AND_HOSTING.md §3.3).
        toast.error(`${name}: NON-COMPLIANT`, { duration: Infinity });
      } else {
        toast.success(`Attendance marked: ${name}`);
      }
    });

    // (R-9: 'safety:unsupervised_alert' is retired; the API refuses to relay it.)

    return () => { socket.disconnect(); };
  }, []);

  return pendingUnknowns;
}
