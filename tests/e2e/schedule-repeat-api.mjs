// Repeating schedules + semesters (R-2, owner 2026-11-26), against the LIVE dev API. Fixture rows only, far in the
// future (2031) so they never clash with real fixture classes; everything made here is deleted at the end.
// Proves: semesters CRUD (admin only, overlap refused, end after start); a repeat creates EXACTLY the ticked weekdays up
// to the end date; 'until end of semester' stops on the semester's last day; a date that clashes with an existing class
// on the same camera is skipped and named (the rest still created); no semester -> 400; a teacher cannot create.
// Usage: node tests/e2e/schedule-repeat-api.mjs     (env: API)
const API = process.env.API || 'http://localhost:3001';
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
const login = async (role) => (await (await fetch(`${API}/api/auth/${role}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${role}@safewatch.local`, password: 'password123' }) })).json()).token;
const call = async (method, p, token, body) => {
  const r = await fetch(`${API}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.json(); } catch { /* empty */ }
  return { s: r.status, json };
};
const admin = await login('admin');
const teacher = await login('teacher');
const me = (await call('GET', '/api/teachers', admin)).json.find((t) => t.email === 'teacher@safewatch.local');
const cam = (await call('POST', '/api/cameras', admin, { name: '[FX] Repeat test cam', location: 'e2e' })).json?.id;
const sems = [], scheds = [];
const base = { teacher_id: me.id, subject_id: null, class_name: '[FX] Repeat class', start_time: '07:30', end_time: '09:00', camera_ids: [cam] };

try {
  // ---- semesters
  check('teacher cannot add a semester -> 403', (await call('POST', '/api/semesters', teacher, { name: 'x', start_date: '2031-08-04', end_date: '2031-12-19' })).s === 403);
  const s1 = await call('POST', '/api/semesters', admin, { name: '[FX] 1st Semester 2031-2032', start_date: '2031-08-04', end_date: '2031-12-19' });
  sems.push(s1.json?.id);
  check('admin adds a semester -> 201', s1.s === 201, `${s1.s}`);
  check('an overlapping semester -> 409', (await call('POST', '/api/semesters', admin, { name: '[FX] overlap', start_date: '2031-12-01', end_date: '2032-01-31' })).s === 409);
  check('end before start -> 400', (await call('POST', '/api/semesters', admin, { name: '[FX] bad', start_date: '2032-05-01', end_date: '2032-01-31' })).s === 400);
  const list = await call('GET', '/api/semesters', teacher);
  check('teacher can read semesters (the form needs them), dates as YYYY-MM-DD', list.s === 200 && list.json.some((x) => x.id === sems[0] && x.start_date === '2031-08-04' && x.end_date === '2031-12-19'));

  // ---- a clash planted first: Wed 2031-12-10 on the same camera, overlapping time
  const c = await call('POST', '/api/schedules', admin, { ...base, class_name: '[FX] Existing class', session_date: '2031-12-10', start_time: '08:00', end_time: '10:00' });
  scheds.push(c.json?.id);

  // ---- MWF from Mon 2031-12-01 until Fri 2031-12-12 -> 6 dates, Wed 12-10 clashes -> 5 created + 1 skipped
  const r = await call('POST', '/api/schedules', admin, { ...base, session_date: '2031-12-01', repeat: { days: [1, 3, 5], until: '2031-12-12' } });
  for (const x of r.json?.created ?? []) scheds.push(x.id);
  const got = (r.json?.created ?? []).map((x) => x.date);
  check('MWF repeat -> 201 with exactly the ticked dates, the clash skipped', r.s === 201 && JSON.stringify(got) === JSON.stringify(['2031-12-01', '2031-12-03', '2031-12-05', '2031-12-08', '2031-12-12']), `${r.s} ${got.join(',')}`);
  check('the clashing date is named in skipped', r.json?.skipped?.length === 1 && r.json.skipped[0].date === '2031-12-10' && /Existing class/.test(r.json.skipped[0].reason), JSON.stringify(r.json?.skipped));
  const all = (await call('GET', '/api/schedules', admin)).json.filter((x) => x.class_name === '[FX] Repeat class');
  check('the classes really exist, one row per date, same time and camera', all.length === 5 && all.every((x) => x.start_time.startsWith('07:30') && JSON.stringify(typeof x.camera_ids === 'string' ? JSON.parse(x.camera_ids) : x.camera_ids) === JSON.stringify([cam])));

  // ---- TThS until the end of the semester, from Tue 2031-12-09: Dec 9, 11, 13, 16, 18 (19 is Fri: excluded)
  const t = await call('POST', '/api/schedules', admin, { ...base, class_name: '[FX] Repeat sem', start_time: '13:00', end_time: '14:00', session_date: '2031-12-09', repeat: { days: [2, 4, 6], until_semester: true } });
  for (const x of t.json?.created ?? []) scheds.push(x.id);
  check('TThS until end of semester stops on the semester\'s last day', t.s === 201 && t.json.until === '2031-12-19' && JSON.stringify(t.json.created.map((x) => x.date)) === JSON.stringify(['2031-12-09', '2031-12-11', '2031-12-13', '2031-12-16', '2031-12-18']), `${t.s} ${JSON.stringify(t.json?.created?.map((x) => x.date))}`);

  check('until end of semester with no semester covering the date -> 400', (await call('POST', '/api/schedules', admin, { ...base, session_date: '2033-03-01', repeat: { days: [1], until_semester: true } })).s === 400);
  check('no ticked day -> 400', (await call('POST', '/api/schedules', admin, { ...base, session_date: '2031-12-01', repeat: { days: [], until: '2031-12-12' } })).s === 400);
  check('a teacher cannot create classes -> 403', (await call('POST', '/api/schedules', teacher, { ...base, session_date: '2031-12-01', repeat: { days: [1], until: '2031-12-12' } })).s === 403);
  const single = await call('POST', '/api/schedules', admin, { ...base, class_name: '[FX] Single', session_date: '2031-11-03', start_time: '15:00', end_time: '16:00' });
  scheds.push(single.json?.id);
  check('without repeat, one class as before (id, no created list)', single.s === 201 && single.json.id && !single.json.created);
} finally {
  for (const id of scheds.filter(Boolean)) await call('DELETE', `/api/schedules/${id}`, admin);
  for (const id of sems.filter(Boolean)) await call('DELETE', `/api/semesters/${id}`, admin);
  if (cam) await call('DELETE', `/api/cameras/${cam}`, admin);
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exitCode = failed ? 1 : 0;
