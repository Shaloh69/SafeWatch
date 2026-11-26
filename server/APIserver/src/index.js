require('dotenv').config();
const express    = require('express');
const cors       = require('cors');
const http       = require('http');
const { Server } = require('socket.io');
const winston    = require('winston');

const authRoutes       = require('./routes/auth');
const studentsRoutes   = require('./routes/students');
const attendanceRoutes = require('./routes/attendance');
const schedulesRoutes  = require('./routes/schedules');
const camerasRoutes    = require('./routes/cameras');
const unknownsRoutes   = require('./routes/unknowns');
const teachersRoutes   = require('./routes/teachers');
const internalRoutes   = require('./routes/internal');
const alertsRoutes     = require('./routes/alerts');
const recordingScheduler = require('./services/recordingScheduler');
const { errorHandler } = require('./middleware/errorHandler');

// ── Logger ────────────────────────────────────────────────────────────────
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(winston.format.timestamp(), winston.format.simple()),
  transports: [new winston.transports.Console()],
});

// ── App ───────────────────────────────────────────────────────────────────
const app    = express();
const server = http.createServer(app);
// S-8: a browser may read API responses only on the dashboards' origins. Production serves the dashboards and the API
// from ONE origin (the proxy; the changing Quick Tunnel URL needs nothing), so CORS never applies there; the dev
// dashboards on gk are cross-origin. CORS_ORIGINS (comma list) overrides the dev default.
const CORS_ORIGINS = (process.env.CORS_ORIGINS
  || 'http://127.0.0.1:32000,http://127.0.0.1:32002,http://localhost:3000,http://localhost:3002,http://localhost:3100,http://localhost:3102')
  .split(',').map((o) => o.trim()).filter(Boolean);
const io     = new Server(server, { cors: { origin: CORS_ORIGINS } });

app.use(cors({ origin: CORS_ORIGINS }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Attach io to every request so routes can emit events
// (S-1: no req.io any more: a raw io.emit reached every socket. Routes use services/realtime.js emit(event, payload, scope).)

// ── Routes ────────────────────────────────────────────────────────────────
app.use('/api/auth',       authRoutes);
app.use('/api/students',   studentsRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/schedules',  schedulesRoutes);
app.use('/api/cameras',    camerasRoutes);
app.use('/api/unknowns',   unknownsRoutes);
app.use('/api/teachers',   teachersRoutes);
app.use('/api/internal',   internalRoutes);
app.use('/api/alerts',     alertsRoutes);
app.use('/api/subjects',   require('./routes/subjects'));
app.use('/api/semesters',  require('./routes/semesters'));   // R-2 (2026-11-26)
app.use('/api/requests',   require('./routes/requests'));
app.use('/api/events',     require('./routes/events'));
app.use('/api/media',      require('./routes/media'));   // S2 R-25: signed worker crops (R-4)
app.use('/api/analytics',  require('./routes/analytics'));  // S6.4, S-3 scoped
app.use('/api/system',     require('./routes/system'));     // §3.10: worker heartbeat + effective detection values (admin)
app.use('/api/access-requests', require('./routes/accessRequests')); // S6.4: public POST, rate-limited
app.use('/api/live',       require('./routes/live'));        // owner 2026-11-17: live view (R-14 amended), HLS through the API
app.use('/api/recordings', require('./routes/recordings'));  // owner 2026-11-18: raw footage of a class (admin + own-class teacher)

app.get('/health', (_req, res) => res.json({ status: 'healthy', timestamp: Date.now() }));

// Must be registered after every route -- Express only routes a call to a
// 4-arg middleware here when a route calls next(err) (SAFEWATCH_AUDIT_AND_
// MAINTENANCE.md §1.1: centralizes what unexpected-error responses actually
// look like to the client, instead of each route hand-rolling its own).
app.use(errorHandler);

// ── Socket.IO ─────────────────────────────────────────────────────────────
// Events emitted:
//   unknown:enrolled   — routes/unknowns.js, when a teacher names an unknown face
//   unknown:detected   — routes/internal.js, relayed from AIserver: { unknown_detection_id, camera_id, clip_url, detected_at }
//   attendance:marked  — routes/internal.js, relayed from AIserver: { attendance_log_id, student_id, student_name, schedule_id, camera_id, ppe_status, violations }
//   (safety:unsupervised_alert is retired, R-9: the relay refuses it; the table stays as admin-only history)
//   attendance:marked is also emitted by routes/unknowns.js when naming backfills a class's attendance (R-12)
// S-1: authenticated handshake + per-role/per-teacher rooms; routes emit through services/realtime.js, never io.emit.
require('./services/realtime').attach(io);

// ── Start ─────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;
// HOST: production on the server PC sets 127.0.0.1 so only the front proxy reaches the API (it trusts
// CF-Connecting-IP there; Tailscale's own firewall rule admits every tailnet peer to any open port).
const HOST = process.env.HOST || undefined;
server.listen(PORT, HOST, () => logger.info(`APIserver running on ${HOST || '*'}:${PORT}`));

// Schedule-scoped camera recording (SAFEWATCH_CAMERA_AGENT.md §6.2) — only
// meaningful once media-server/ is actually running; harmless no-op
// (logged warnings only) otherwise.
recordingScheduler.start();
