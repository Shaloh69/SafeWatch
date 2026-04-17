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

// ── Logger ────────────────────────────────────────────────────────────────
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(winston.format.timestamp(), winston.format.simple()),
  transports: [new winston.transports.Console()],
});

// ── App ───────────────────────────────────────────────────────────────────
const app    = express();
const server = http.createServer(app);
const io     = new Server(server, { cors: { origin: '*' } });

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Attach io to every request so routes can emit events
app.use((req, _res, next) => { req.io = io; next(); });

// ── Routes ────────────────────────────────────────────────────────────────
app.use('/api/auth',       authRoutes);
app.use('/api/students',   studentsRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/schedules',  schedulesRoutes);
app.use('/api/cameras',    camerasRoutes);
app.use('/api/unknowns',   unknownsRoutes);
app.use('/api/teachers',   teachersRoutes);

app.get('/health', (_req, res) => res.json({ status: 'healthy', timestamp: Date.now() }));

// ── Socket.IO ─────────────────────────────────────────────────────────────
// Events emitted by routes:
//   unknown:detected   { unknown_detection_id, camera_id, clip_url, detected_at }
//   attendance:marked  { student_id, student_name, schedule_id, camera_id, ppe_status }
io.on('connection', (socket) => {
  logger.info(`Socket connected: ${socket.id}`);
  socket.on('disconnect', () => logger.info(`Socket disconnected: ${socket.id}`));
});

// ── Start ─────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => logger.info(`APIserver running on port ${PORT}`));
