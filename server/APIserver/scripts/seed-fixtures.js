/**
 * SafeWatch — FIXTURE data for screenshots and UI testing (P1: no real person).
 *
 * Every student here is fictional ("Test Student A".."L"), every crop is a grey
 * silhouette PNG served from the dashboards' /fixtures/ folder, and every
 * embedding is a zero vector. Safe to screenshot and commit.
 *
 * LOCAL DEV DB ONLY. Refuses to run unless DB_HOST is 127.0.0.1/localhost
 * (P2: never seed the Aiven database).
 *
 * Idempotent: deletes the previous fixture rows (marked by the
 * "fixture.safewatch.local" e-mail domain / "FX-" student numbers) and recreates
 * them relative to today's date, so "today's classes" always look current.
 *
 * Usage: node scripts/seed-fixtures.js   (run seed-dev-data.js first)
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '..', '.env') });
require('./refuse-production')('seed-fixtures.js');

const bcrypt = require('bcryptjs');
const { query } = require('../src/db');

if (!['127.0.0.1', 'localhost'].includes(process.env.DB_HOST)) {
  console.error(`Refusing to seed fixtures into non-local DB_HOST=${process.env.DB_HOST} (P2).`);
  process.exit(1);
}

const LETTERS = 'ABCDEFGHIJKL'.split('');
const ZERO_EMB = JSON.stringify(new Array(512).fill(0));
const crop = (n) => `/fixtures/face-${(n % 4) + 1}.png`;
const person = (n) => `/fixtures/person-${(n % 2) + 1}.png`;

// Local wall-clock strings, not Date objects: the pool runs with timezone '+00:00', so a Date
// would be stored as UTC while schedule TIMEs are local wall-clock (see D-2).
const pad = (n) => String(n).padStart(2, '0');
function hhmm(d) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function stamp(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hhmm(d)}`;
}

async function main() {
  // --- wipe previous fixtures (children first) ---
  await query(`DELETE FROM events WHERE event_key LIKE 'fx:%'`).catch(() => {}); // S3.0 table may not exist yet
  await query(`DELETE FROM admin_requests WHERE requested_by IN (SELECT id FROM teachers WHERE email LIKE '%safewatch.local')`).catch(() => {}); // R-20 table may not exist yet
  await query(`DELETE FROM attendance_logs WHERE student_id IN (SELECT id FROM students WHERE student_number LIKE 'FX-%')`);
  await query(`DELETE FROM unknown_detections WHERE clip_url LIKE '/fixtures/%'`);
  await query(`DELETE FROM unsupervised_alerts WHERE thumbnail_url LIKE '/fixtures/%'`);
  await query(`DELETE FROM schedules WHERE class_name LIKE '[FX] %'`);
  await query(`DELETE FROM students WHERE student_number LIKE 'FX-%'`);
  await query(`DELETE FROM subjects WHERE edp_code LIKE '9000%'`);
  await query(`DELETE FROM access_requests WHERE email LIKE '%@fixture.safewatch.local'`).catch(() => {}); // S6.4 table may not exist yet
  await query(`DELETE FROM teachers WHERE email LIKE '%@fixture.safewatch.local'`);

  // --- cameras (reuse by name) ---
  const camIds = [];
  for (const [name, location, status] of [
    ['CAM 1 - Workshop Entrance', 'Mechanical Shop, main door', 'online'],
    ['CAM 2 - Welding Bay', 'Mechanical Shop, rear', 'offline'],
  ]) {
    const [row] = await query(`SELECT id FROM cameras WHERE name = ?`, [name]);
    if (row) { camIds.push(row.id); continue; }
    const res = await query(
      `INSERT INTO cameras (name, location, stream_url, status) VALUES (?, ?, ?, ?)`,
      [name, location, `rtsp://127.0.0.1:8554/cam${camIds.length + 1}`, status]
    );
    camIds.push(res.insertId);
  }

  // --- subjects (R-22): fictional EDP codes in the 9000xx range ---
  const deptId = async (name) => (await query('SELECT id FROM departments WHERE name = ?', [name]))[0]?.id;
  const subjIds = [];
  for (const [dept, code, title, edp] of [
    ['Mechanical Engineering', 'MET 211', 'Machine Shop Practice 1', '900011'],
    ['Mechanical Engineering', 'MET 225', 'Welding Fundamentals', '900012'],
    ['Industrial Engineering', 'IE 230', 'Industrial Safety Lab', '900021'],
    ['Marine Engineering', 'MARE 241', 'Marine Engine Workshop', '900031'],
  ]) {
    const d = await deptId(dept);
    if (!d) throw new Error('departments missing: apply migrations/2026-11-09_r22_departments_subjects.sql');
    const r = await query('INSERT INTO subjects (department_id, code, title, edp_code) VALUES (?, ?, ?, ?)', [d, code, title, edp]);
    subjIds.push(r.insertId);
  }

  // --- teachers: the dev teacher + two fixture instructors ---
  const hash = await bcrypt.hash('password123', 10);
  const [devTeacher] = await query(`SELECT id FROM teachers WHERE email = 'teacher@safewatch.local'`);
  if (!devTeacher) throw new Error('Run seed-dev-data.js first (dev teacher missing).');
  const teacherIds = [devTeacher.id];
  for (const [name, email] of [
    ['Instructor Rivera (Test)', 'rivera@fixture.safewatch.local'],
    ['Instructor Santos (Test)', 'santos@fixture.safewatch.local'],
  ]) {
    const res = await query(`INSERT INTO teachers (name, email, password_hash) VALUES (?, ?, ?)`, [name, email, hash]);
    teacherIds.push(res.insertId);
  }

  // --- students: 10 named + 2 unnamed ("Unknown") ---
  // Named by the teacher whose class sees them: A–H the dev teacher, I–J Rivera (the history below draws Rivera's
  // classes from I–J), so "another teacher's student" exists for the S-12 roster checks.
  const studentIds = [];
  for (let i = 0; i < LETTERS.length; i++) {
    const named = i < 10;
    const res = await query(
      `INSERT INTO students (name, student_number, enrolled_by, first_seen_camera, thumbnail_url, is_enrolled)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [named ? `Test Student ${LETTERS[i]}` : 'Unknown', `FX-2026-${String(i + 1).padStart(4, '0')}`,
       named ? (i >= 8 ? teacherIds[1] : devTeacher.id) : null, camIds[0], crop(i), named ? 1 : 0]
    );
    studentIds.push(res.insertId);
  }

  // --- schedules today: finished, in progress, upcoming (dev teacher) + one for Rivera ---
  const now = new Date();
  const at = (minOffset) => new Date(now.getTime() + minOffset * 60000);
  const ts = (minOffset) => stamp(at(minOffset));
  // Today's classes are offsets from now; seeded late at night, "+90 min" would wrap to 01:xx TODAY
  // (a class that already ended). Clamp to today's edges so upcoming stays upcoming, past stays past.
  const clampToday = (d, isEnd) => (d.toDateString() === now.toDateString() ? hhmm(d)
    : d > now ? (isEnd ? '23:59:59' : '23:59:00') : (isEnd ? '00:01:00' : '00:00:00'));
  const sched = [
    ['[FX] Machine Shop Practice 1', teacherIds[0], at(-210), at(-120), subjIds[0]],
    ['[FX] Welding Fundamentals', teacherIds[0], at(-40), at(50), subjIds[1]],
    ['[FX] Industrial Safety Lab', teacherIds[0], at(90), at(180), subjIds[2]],
    ['[FX] Marine Engine Workshop', teacherIds[1], at(-30), at(60), subjIds[3]],
  ];
  const schedIds = [];
  for (const [name, tid, s, e, subj] of sched) {
    const res = await query(
      `INSERT INTO schedules (teacher_id, subject_id, class_name, session_date, start_time, end_time, camera_ids)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [tid, subj, name, stamp(now).slice(0, 10), clampToday(s, false), clampToday(e, true), JSON.stringify([camIds[0]])]
    );
    schedIds.push(res.insertId);
  }

  // --- class lists (R-1): today's dev-teacher classes = students A–H (so the current class has A + B absent and J,
  //     marked by hand below, "not on the list"); Rivera's = I–J. The 13-day history keeps no lists (the "no class
  //     list yet" state). Rows go with their schedules (FK cascade) when fixtures are cleared.
  for (const [si, from, to] of [[0, 0, 8], [1, 0, 8], [2, 0, 8], [3, 8, 10]]) {
    for (let i = from; i < to; i++) {
      await query('INSERT INTO schedule_students (schedule_id, student_id) VALUES (?, ?)', [schedIds[si], studentIds[i]]);
    }
  }

  // --- attendance: finished class (8 students), current class (6 so far) ---
  const statuses = [
    ['COMPLIANT', null], ['COMPLIANT', null], ['NON_COMPLIANT', ['eyeshield_missing']],
    ['COMPLIANT', null], ['UNKNOWN', null], ['NON_COMPLIANT', ['coverall_lower_missing', 'steeltoe_missing']],
    ['COMPLIANT', null], ['COMPLIANT', null],
  ];
  const walkbys = []; // for S3.0 fixture events
  const addAtt = async (sIdx, schedIdx, minOffset, [ppe, viol]) => {
    const r = await query(
      `INSERT INTO attendance_logs (student_id, schedule_id, camera_id, source, ppe_status, violations,
         thumbnail_url, face_crop_url, person_crop_url, detected_at)
       VALUES (?, ?, ?, 'camera', ?, ?, ?, ?, ?, ?)`,
      [studentIds[sIdx], schedIds[schedIdx], camIds[0], ppe, viol ? JSON.stringify(viol) : null,
       crop(sIdx), crop(sIdx), person(sIdx), ts(minOffset)]
    );
    walkbys.push({ att: r.insertId, student: studentIds[sIdx], sched: schedIds[schedIdx], ppe, viol, min: minOffset, sIdx });
  };
  for (let i = 0; i < 8; i++) await addAtt(i, 0, -205 + i * 2, statuses[i]);
  for (let i = 0; i < 6; i++) await addAtt(i + 2, 1, -38 + i * 3, statuses[(i + 3) % 8]);
  // Rivera's class (another teacher): lets S-3 ownership checks be tested
  for (let i = 0; i < 2; i++) await addAtt(i + 8, 3, -25 + i * 4, statuses[i]);
  // one manual mark
  await query(
    `INSERT INTO attendance_logs (student_id, schedule_id, source, marked_by, ppe_status, detected_at)
     VALUES (?, ?, 'manual', ?, 'UNKNOWN', ?)`,
    [studentIds[9], schedIds[1], devTeacher.id, ts(-10)]
  );

  // --- unknown detections: 3 pending (one with a possible match), 1 dismissed ---
  const unk = [
    [schedIds[1], 'pending', null, null, -25],
    [schedIds[1], 'pending', studentIds[4], 0.48, -18],
    [schedIds[3], 'pending', null, null, -12],
    [schedIds[0], 'dismissed', null, null, -190],
  ];
  for (let i = 0; i < unk.length; i++) {
    const [sid, status, pm, pmd, off] = unk[i];
    const r = await query(
      `INSERT INTO unknown_detections (camera_id, schedule_id, clip_url, embedding, status,
         possible_match_student_id, possible_match_distance, face_crop_url, person_crop_url, detected_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [camIds[0], sid, crop(i + 10), ZERO_EMB, status, pm, pmd, crop(i + 10), person(i), ts(off)]
    );
    walkbys.push({ unk: r.insertId, sched: sid, ppe: 'COMPLIANT', viol: null, min: off, sIdx: i + 10 });
  }

  // --- events (S3.0): one per camera walk-by, pointing at the SYNTHETIC clips made by
  //     server/AIserver/scripts/make_fixture_clips.py (block figures, no people). The real
  //     producer is the offline worker; these rows only exercise the API + Replays player. ---
  const clipFor = (w) => w.unk ? 'walkby-unknown'
    : w.ppe === 'UNKNOWN' ? 'walkby-person-only'
    : w.ppe === 'NON_COMPLIANT' ? ((w.viol || []).includes('eyeshield_missing') ? 'walkby-no-eyeshield' : 'walkby-no-lower-boots')
    : 'walkby-compliant';
  let nEv = 0;
  try {
    for (const w of walkbys) {
      const c = clipFor(w);
      await query(
        `INSERT INTO events (event_key, camera_id, schedule_id, student_id, unknown_detection_id, attendance_log_id,
           ppe_status, violations, started_at, ended_at, clip_path, clip_offset_ms, boxes_path, face_crop_url, person_crop_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1000, ?, ?, ?)`,
        [w.unk ? `fx:u${w.unk}` : `fx:a${w.att}`, camIds[0], w.sched, w.student ?? null, w.unk ?? null, w.att ?? null,
         w.unk ? 'COMPLIANT' : w.ppe, w.viol ? JSON.stringify(w.viol) : null,
         ts(w.min), stamp(new Date(at(w.min).getTime() + 3000)),
         `fixtures/${c}.mp4`, `fixtures/${c}.json`, crop(w.sIdx), person(w.sIdx)]
      );
      nEv++;
    }
  } catch (e) {
    if (e.code !== 'ER_NO_SUCH_TABLE') throw e;
    console.warn('events table missing: apply migrations/2026-11-09_s30_events.sql (skipped fixture events)');
  }

  // --- S6.4 Analytics: 13 past days of the same classes (synthetic, deterministic) so the time series
  //     have something to show. Weekday pattern, Sundays off; dev-teacher classes draw from students A–H,
  //     Rivera's from I–J only (keeps "seen only in another teacher's class" true for S-3 tests).
  //     Violations get rarer towards today (a visible trend); history Unknowns are dismissed, never pending. ---
  let rnd = 0x5afe;
  const rand = () => { rnd = (rnd + 0x6d2b79f5) | 0; let t = Math.imul(rnd ^ (rnd >>> 15), 1 | rnd); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ITEMS = ['eyeshield_missing', 'steeltoe_missing', 'coverall_lower_missing', 'coverall_upper_missing'];
  const pickViol = () => { const r = rand(); const first = r < 0.45 ? 0 : r < 0.75 ? 1 : r < 0.9 ? 2 : 3; return rand() < 0.2 ? [ITEMS[first], ITEMS[(first + 1) % 4]] : [ITEMS[first]]; };
  const PATTERN = { // weekday → [schedule index from today's list (class + teacher + subject), start, end, attend rate]
    1: [[0, '07:30', '09:00', 0.88], [3, '13:00', '15:00', 0.8]], 3: [[0, '07:30', '09:00', 0.85], [3, '13:00', '15:00', 0.75]],
    5: [[0, '07:30', '09:00', 0.8], [3, '13:00', '15:00', 0.85]], 2: [[1, '08:00', '10:00', 0.9], [2, '13:00', '15:00', 0.7]],
    4: [[1, '08:00', '10:00', 0.86], [2, '13:00', '15:00', 0.72]], 6: [[1, '08:00', '10:00', 0.8], [2, '13:00', '15:00', 0.65]],
  };
  let hSched = 0, hAtt = 0, hUnk = 0, hEv = 0;
  for (let back = 13; back >= 1; back--) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    for (const [si, start, end, attend] of PATTERN[day.getDay()] ?? []) {
      const [name, tid, , , subj] = sched[si];
      const res = await query(
        `INSERT INTO schedules (teacher_id, subject_id, class_name, session_date, start_time, end_time, camera_ids)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [tid, subj, name, stamp(day).slice(0, 10), `${start}:00`, `${end}:00`, JSON.stringify([camIds[0]])]);
      const sid = res.insertId; hSched++;
      const [sh, sm] = start.split(':').map(Number);
      const t0 = new Date(day.getFullYear(), day.getMonth(), day.getDate(), sh, sm);
      const roster = tid === teacherIds[0] ? [0, 1, 2, 3, 4, 5, 6, 7] : [8, 9];
      const pViol = 0.1 + back * 0.025;
      const writeEvent = async (key, at, extra) => {
        const c = extra.unk ? 'walkby-unknown' : extra.ppe === 'UNKNOWN' ? 'walkby-person-only'
          : extra.ppe === 'NON_COMPLIANT' ? (extra.viol.includes('eyeshield_missing') ? 'walkby-no-eyeshield' : 'walkby-no-lower-boots') : 'walkby-compliant';
        await query(
          `INSERT INTO events (event_key, camera_id, schedule_id, student_id, unknown_detection_id, attendance_log_id,
             ppe_status, violations, started_at, ended_at, clip_path, clip_offset_ms, boxes_path, face_crop_url, person_crop_url)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1000, ?, ?, ?)`,
          [key, camIds[0], sid, extra.student ?? null, extra.unk ?? null, extra.att ?? null, extra.ppe,
           extra.viol ? JSON.stringify(extra.viol) : null, stamp(at), stamp(new Date(at.getTime() + 3000)),
           `fixtures/${c}.mp4`, `fixtures/${c}.json`, crop(extra.sIdx), person(extra.sIdx)]).catch((e) => { if (e.code !== 'ER_NO_SUCH_TABLE') throw e; hEv--; });
        hEv++;
      };
      for (const s of roster) {
        if (rand() >= attend) continue;
        const r = rand();
        const [ppe, viol] = r < pViol ? ['NON_COMPLIANT', pickViol()] : r < pViol + 0.08 ? ['UNKNOWN', null] : ['COMPLIANT', null];
        const at = new Date(t0.getTime() + Math.round((rand() * 35 - 20) * 60000)); // walks in 20 min before .. 15 min after start
        const a = await query(
          `INSERT INTO attendance_logs (student_id, schedule_id, camera_id, source, ppe_status, violations,
             thumbnail_url, face_crop_url, person_crop_url, detected_at)
           VALUES (?, ?, ?, 'camera', ?, ?, ?, ?, ?, ?)`,
          [studentIds[s], sid, camIds[0], ppe, viol ? JSON.stringify(viol) : null, crop(s), crop(s), person(s), stamp(at)]);
        hAtt++;
        await writeEvent(`fx:h${a.insertId}`, at, { att: a.insertId, student: studentIds[s], ppe, viol, sIdx: s });
      }
      if (rand() < 0.45) { // a stranger walked through and was dismissed later
        const at = new Date(t0.getTime() + Math.round(rand() * 30 * 60000));
        const ppe = rand() < 0.35 ? 'NON_COMPLIANT' : 'COMPLIANT';
        const viol = ppe === 'NON_COMPLIANT' ? pickViol() : null;
        const u = await query(
          `INSERT INTO unknown_detections (camera_id, schedule_id, clip_url, embedding, status, face_crop_url, person_crop_url, detected_at, reviewed_at)
           VALUES (?, ?, ?, ?, 'dismissed', ?, ?, ?, ?)`,
          [camIds[0], sid, crop(11), ZERO_EMB, crop(11), person(1), stamp(at), stamp(at)]);
        hUnk++;
        await writeEvent(`fx:hu${u.insertId}`, at, { unk: u.insertId, ppe, viol, sIdx: 11 });
      }
    }
  }

  // --- S6.4 Camera health: one past class recorded on the offline CAM 2 that produced no walk-bys
  //     (a "silent" class window: the camera was down, so nobody was seen). ---
  {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 3);
    await query(
      `INSERT INTO schedules (teacher_id, subject_id, class_name, session_date, start_time, end_time, camera_ids)
       VALUES (?, ?, ?, ?, '15:30:00', '17:00:00', ?)`,
      [teacherIds[0], subjIds[1], sched[1][0], stamp(day).slice(0, 10), JSON.stringify([camIds[1]])]);
    hSched++;
  }

  // --- alerts (legacy unsupervised table, still read by GET /api/alerts) ---
  for (const [sIdx, ppe, viol, off] of [
    [5, 'NON_COMPLIANT', ['eyeshield_missing'], -15],
    [null, 'UNKNOWN', null, -60],
    [7, 'NON_COMPLIANT', ['steeltoe_missing'], -150],
  ]) {
    await query(
      `INSERT INTO unsupervised_alerts (camera_id, student_id, ppe_status, violations, thumbnail_url, detected_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [camIds[0], sIdx === null ? null : studentIds[sIdx], ppe, viol ? JSON.stringify(viol) : null, crop(sIdx ?? 3), ts(off)]
    );
  }

  // --- S6.4: one pending Request-access sign-up (fictional person) for the admin approvals queue ---
  let accessReqs = 0;
  try {
    const dept = await deptId('Industrial Engineering');
    await query(`INSERT INTO access_requests (name, email, department_id, password_hash, created_at)
                 VALUES (?, ?, ?, ?, UTC_TIMESTAMP() - INTERVAL 25 MINUTE)`,
      ['Test Instructor K', 'applicant.k@fixture.safewatch.local', dept ?? null, hash]);
    accessReqs = 1;
  } catch { /* access_requests migration not applied */ }

  console.log(`Fixtures: ${camIds.length} cameras, ${teacherIds.length} teachers, ${studentIds.length} students, ${accessReqs} access request, ` +
    `${schedIds.length} schedules today, 17 attendance rows, ${unk.length} unknowns, 3 alerts, ${nEv} events; ` +
    `history (13 days): ${hSched} schedules, ${hAtt} attendance rows, ${hUnk} dismissed unknowns, ${hEv} events.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Fixture seeding failed:', err.message);
  process.exit(1);
});
