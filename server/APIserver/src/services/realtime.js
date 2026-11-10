// S-1 (SYSTEM-ANALYSIS §3): Socket.IO accepted anyone and broadcast every event to every socket, so whoever had the
// public teacher URL could listen to students' names live. Now:
//  - the handshake must carry a valid JWT (`io(url, { auth: { token } })`), else connect_error 'unauthorized'
//  - admins join room 'admin'; a teacher joins 'teacher:<id>' and 'teachers'
//  - every emit names its scope: admins always get it; a teacher only for their own class (same rule as REST, S-3)
// Scopes: { scheduleId } -> that class's teacher · { teacherId } · { unknownId } -> the Unknown's class, or ALL teachers
// when it has none (GET /api/unknowns shows class-less Unknowns to every teacher too; those payloads carry no names) ·
// {} -> admins only.
const jwt = require('jsonwebtoken');
const { query } = require('../db');

let io = null;

function attach(server) {
  io = server;
  io.use((socket, next) => {
    try {
      socket.user = jwt.verify(String(socket.handshake.auth?.token || ''), process.env.JWT_SECRET);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });
  io.on('connection', (socket) => {
    const u = socket.user;
    if (u.role === 'admin') socket.join('admin');
    else if (u.role === 'teacher') socket.join([`teacher:${u.id}`, 'teachers']);
    socket.on('disconnect', () => {});
  });
}

async function roomsFor(scope = {}) {
  const rooms = ['admin'];
  if (scope.teacherId) rooms.push(`teacher:${scope.teacherId}`);
  let scheduleId = scope.scheduleId;
  if (!scheduleId && scope.unknownId) {
    const [u] = await query('SELECT schedule_id FROM unknown_detections WHERE id = ?', [scope.unknownId]);
    if (u && !u.schedule_id) rooms.push('teachers');
    scheduleId = u?.schedule_id;
  }
  if (scheduleId) {
    const [s] = await query('SELECT teacher_id FROM schedules WHERE id = ?', [scheduleId]);
    if (s?.teacher_id) rooms.push(`teacher:${s.teacher_id}`);
  }
  return [...new Set(rooms)];
}

/** Emit to admins + whoever the scope allows. Never throws: a failed lookup still reaches admins. */
async function emit(event, payload, scope = {}) {
  if (!io) return;
  let rooms = ['admin'];
  try { rooms = await roomsFor(scope); } catch { /* admins only */ }
  io.to(rooms).emit(event, payload);
}

module.exports = { attach, emit, roomsFor };
