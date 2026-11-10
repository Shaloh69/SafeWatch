'use client';
import { useEffect } from 'react';
import { io } from 'socket.io-client';
import { toast } from 'sonner';

// Wires the Socket.IO events fix 1 (SAFEWATCH_FUNCTIONALITY_REVAMP.md §1) and
// fix 2.8 made real into visible toasts — deferred from the Sonner swap
// commit specifically until a persistent connection had somewhere to live
// (the dashboard shell, SAFEWATCH_DESIGN_AND_HOSTING.md §3.3): "this is the
// payoff for fixing that bug, and it's the single most visible improvement
// a teacher will notice." One connection per shell mount, not per page.
export default function useRealtimeToasts() {
  useEffect(() => {
    const socket = io(process.env.NEXT_PUBLIC_API_URL, { transports: ['websocket'] });

    socket.on('unknown:detected', () => {
      toast.info('New unrecognized face detected', {
        description: 'Review it in Unknowns.',
      });
    });

    socket.on('attendance:marked', (payload: { student_name?: string; ppe_status?: string; backfilled?: boolean }) => {
      // R-12: naming an Unknown backfills PAST walk-bys as attendance; the person naming already knows, and a sticky
      // red toast for an old walk-by would read as a new violation. The dashboards still reload on the event.
      if (payload.backfilled) return;
      const name = payload.student_name ?? 'A student';
      if (payload.ppe_status === 'NON_COMPLIANT') {
        // PPE compliance warnings need explicit dismissal, not auto-dismiss
        // (SAFEWATCH_DESIGN_AND_HOSTING.md §3.3) -- a flagged violation
        // shouldn't vanish before someone reads it.
        toast.error(`${name}: NON-COMPLIANT`, { duration: Infinity });
      } else {
        toast.success(`Attendance marked: ${name}`);
      }
    });

    // (R-9: 'safety:unsupervised_alert' is retired; the API refuses to relay it.)

    return () => { socket.disconnect(); };
  }, []);
}
