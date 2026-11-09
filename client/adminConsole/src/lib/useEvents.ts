'use client';
// Replays data (S3.0 events API), live APIserver only (TRACK-RULES §2c). TWIN FILE: identical in both apps.
import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import api from '@/lib/api';
import { errMsg } from '@/lib/useDatabaseData';

export interface ReplayEvent {
  id: number; camera_id: number; camera_name: string; schedule_id: number | null;
  student_id: number | null; unknown_detection_id: number | null; unknown_status: string | null; attendance_log_id: number | null;
  label: string; kind: 'student' | 'unknown';
  ppe_status: 'COMPLIANT' | 'NON_COMPLIANT' | 'UNKNOWN'; violations: string[] | null;
  started_at: string; ended_at: string; clip_offset_ms: number;
  face_crop_url: string | null; person_crop_url: string | null;
}
/** Box JSON contract v1 (server/AIserver/scripts/make_fixture_clips.py). box = normalised x, y, w, h. */
export interface Box { track: number; subject?: boolean; cls: string; conf: number; box: [number, number, number, number] }
export interface Annotations {
  version: number; fps: number; width: number; height: number; duration_ms: number; clip_offset_ms: number;
  synthetic?: boolean; frames: { t_ms: number; boxes: Box[] }[];
}
export interface EventDetail extends ReplayEvent { annotations: Annotations | null; clip_url: string; clip_url_expires_in: number }
/** processing (S3.0 backlog): this class's recording segments in processing_jobs. pending = queued/processing/retrying,
 *  failed = gave up, estimate_s null = speed not measured yet. Absent = no jobs (old fixtures / before the worker). */
export interface Processing { pending: number; failed: number; done: number; estimate_s: number | null }
export interface EventSummary { schedule_id: number; events: number; violations: number; unknowns: number; processing?: Processing }
type LoadState = 'idle' | 'loading' | 'ready' | 'error';

/** Replay counts per class, plus a per-class event list and the selected event's detail.
 *  Re-fetches on `unknown:enrolled`, so a clip relabels as soon as a teacher names the Unknown (R-15). */
export default function useEvents(scheduleId: number | null, eventId: number | null) {
  const [summary, setSummary] = useState<Map<number, EventSummary>>(new Map());
  const [events, setEvents] = useState<ReplayEvent[]>([]);
  const [listState, setListState] = useState<LoadState>('idle');
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [detailState, setDetailState] = useState<LoadState>('idle');
  const [error, setError] = useState('');
  const ids = useRef({ scheduleId, eventId });
  ids.current = { scheduleId, eventId };

  const loadSummary = useCallback(async () => {
    try {
      const { data } = await api.get<EventSummary[]>('/api/events/summary');
      setSummary(new Map(data.map((s) => [s.schedule_id, s])));
    } catch { /* the class list falls back to "awaiting processing" */ }
  }, []);

  const loadList = useCallback(async (quiet = false) => {
    const sid = ids.current.scheduleId;
    if (!sid) { setEvents([]); setListState('idle'); return; }
    if (!quiet) { setListState('loading'); setEvents([]); }
    try {
      const { data } = await api.get<ReplayEvent[]>(`/api/events?schedule_id=${sid}`);
      if (ids.current.scheduleId === sid) { setEvents(data); setListState('ready'); setError(''); }
    } catch (e) { setError(errMsg(e)); setListState('error'); }
  }, []);

  const loadDetail = useCallback(async (quiet = false) => {
    const eid = ids.current.eventId;
    if (!eid) { setDetail(null); setDetailState('idle'); return; }
    if (!quiet) setDetailState('loading');
    try {
      const { data } = await api.get<EventDetail>(`/api/events/${eid}`);
      if (ids.current.eventId === eid) { setDetail(data); setDetailState('ready'); }
    } catch (e) { setError(errMsg(e)); setDetailState('error'); }
  }, []);

  useEffect(() => { loadSummary(); }, [loadSummary]);
  useEffect(() => { loadList(); }, [scheduleId, loadList]);
  useEffect(() => { loadDetail(); }, [eventId, loadDetail]);

  useEffect(() => {
    const socket = io(process.env.NEXT_PUBLIC_API_URL, { transports: ['websocket'] });
    const relabel = () => { loadSummary(); loadList(true); loadDetail(true); };
    socket.on('unknown:enrolled', relabel);
    socket.on('events:processed', () => { loadSummary(); loadList(true); });
    return () => { socket.disconnect(); };
  }, [loadSummary, loadList, loadDetail]);

  return {
    summary, events, listState, detail, detailState, error,
    reload: () => { loadSummary(); loadList(); loadDetail(); },
    /** The signed clip URL expires after 5 min; the player calls this when the video errors. */
    refreshClip: () => loadDetail(true),
  };
}
